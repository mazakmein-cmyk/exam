/**
 * ct-ask-screen.test.mjs — THE WINDOW OF "CREATE CUSTOM TEST WITH AI" ON A
 * REAL SCREEN (src/components/ctAsk: AskWindow and its lazily loaded body)
 *
 * The real window in jsdom, against the REAL SQL (helpers/customTestsWorld.mjs:
 * the migrations in PGlite, the ask file pasted) with the edge function
 * scripted through world.functions.handle. A small host page reads the bank as
 * the hub does and renders AskWindow; the hub itself (the button, its states,
 * the address and History) is ct-ask-hub's, the builder's landing after the
 * hand-off is the builder's. docs/custom-tests-ask.md is the contract
 * (sections 8, 9, 11, 14), plan 2, 9.2 and 18 what the student sees, plan 20
 * (lines 1395-1407) the list this file covers.
 *
 *   [1]  the frame        closed: nothing on screen, nothing asked; "Loading…"
 *                         then the body; focus on the title, not the box;
 *                         Escape and Close call onClose once and nothing else;
 *                         role="log" aria-live="polite"; every control named;
 *                         tab order reaches the box, then Send; the Clarity
 *                         mask on the thread and the box; 360 px: long names wrap
 *   [2]  the opening      its lines, the format set apart, three examples made
 *                         from the exam's own topics; tapping one sends it; the
 *                         topics not loading: the trouble line, then it works
 *   [3]  plan 2           the six examples (1–5 with SSC MTS settled, 6 with no
 *                         exam): Only N + Add all + the card; How big? + Skip +
 *                         the test so far; NEET; Difficulty; Practice mode;
 *                         "Which exam?" staying open when typed at, the exam
 *                         tap through onCategory, then the opening and How long?
 *   [4]  ticking          "What do you want to practise?": tick two, one button
 *                         sends both; "Which one?" (AI reading's choose)
 *   [5]  "other"          the two "other" lines (rules 7 and 8)
 *   [6]  plan 18          every row the window shows: slow, ai_busy, ai_failed,
 *                         bad_request, not deployed, daily_limit (once, then the
 *                         phone), site_limit, signed out (Log in), off mid-chat,
 *                         test_limit (nothing to send), the status failing, the
 *                         switch off, a filter that leaves nothing, the note
 *                         failing (nothing shown), the SQL not pasted
 *   [7]  privacy          the line under the box: one link to the privacy
 *                         page (a new tab), the same in each state; the page
 *                         carries the part it leads to; personal details:
 *                         nothing sent, nothing kept
 *   [8]  distress         the helpline line alone, with Gemini off and on;
 *                         nothing sent either way
 *   [9]  kept             the thread, the card and the typed text after close
 *                         and open; a message closed on mid-read comes back
 *   [10] the note         ct_ask_note once on close with what the phone counted
 *                         (the tally row in the world), never twice
 *   [11] the hand-off     See your test → writes the spec, replaces the address
 *   [12] the keyboard     visualViewport: the panel follows the visible height;
 *                         under three quarters the card is its one line; the
 *                         line under the box stays; a wide screen is a panel
 *   [13] the words        everything rendered in every state reached: no
 *                         standalone "I", no "please", no "!", never "real exam
 *                         papers"
 *   [14] the import graph AskWindow.tsx imports React, the dialog pieces,
 *                         copy.ts and types only; the reader, the thread and the
 *                         box are in a lazy chunk (esbuild metafile), and a
 *                         static import of the body is caught
 *   [15] the checks bite  each mutant below (CT_ASK_SCREEN_MUTATE) makes the
 *                         steps it names fail (child runs)
 *   [16] (review)         a hostile second pass: no exam settled → the three
 *                         sentences before "Which exam?", said once (contract
 *                         13.54); the newest item scrolled in from its top; no
 *                         timer left when the hub goes; an erased message stays
 *                         erased; Enter held down / a double tap = one; a body
 *                         that does not load: one line, Close, the hub alive,
 *                         tried again on the next open; the word scan again
 *   [17] (polish)         the integrator's list, window side: the box's hint
 *                         and its growing copy (item 1); the extra answers
 *                         under the line they belong to, worded as what they
 *                         do (item 2); the helpline number a tel: link (item
 *                         4); the three sentences once (item 5, in [16]); the
 *                         ticked button sticking in view (item 9)
 *   [18] (review 2b)      a hostile second pass: the box's copy equals the box
 *                         (a 350-character paste, a trailing new line, a message
 *                         put back, after Send) and stays in the mask; no extra
 *                         answer while a message is read, never twice, only
 *                         under the newest reply (also after an exam tap and a
 *                         reopen); the helpline link the only link after later
 *                         messages; the controls inside the log named, 44 px,
 *                         in page order; the ticked button inside its list's box
 *   [19] (final)          the final review, each step beside what it concerns:
 *                         focus back on the button that opened the window
 *                         (else the hub's AI button) [1]; an earlier exam's
 *                         examples not drawn [2]; the blocked box read-only and
 *                         aria-disabled, keeping focus [6]; the tall box gives
 *                         way to the keyboard, the line under it stays [7];
 *                         a pinch zoom is not the keyboard [16]; Enter with
 *                         keyCode 229 never sends [17]; the card's line and the
 *                         question's note said in the newest reply [19]; what
 *                         the hub's My tests shows (the myTests prop: false,
 *                         true, a change while open) decides the "same test
 *                         again" line and its link (beside the links). Layout
 *                         is checked on the w1-* screenshots (ct-preview.local)
 *
 * CT_ASK_SCREEN_MUTATE: a JSON {file, find, replace}, or a list of them,
 * applied in memory to files of src/components/ctAsk (each "find" must be
 * there; "lib:turn.ts" names a file of src/lib/customTests/ask instead);
 * each file is bundled in its place. A mutant with `fails` names the
 * step that must fail (a child prints "FAILED: name" for each failed step). CT_ASK_SCREEN_ONLY: a JSON list of step-name parts; only those
 * steps run. Exits 1 on any failure; the last line is "N passed, M failed".
 * Run: node src/__tests__/ct-ask-screen.test.mjs
 */

import { readFileSync } from "fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "module";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";
import { bundleScreens, mountScreen } from "./helpers/customTestsScreen.mjs";
import { createWorld, fnJson } from "./helpers/customTestsWorld.mjs";

const HERE = fileURLToPath(import.meta.url);
const ROOT = resolve(dirname(HERE), "../..");
const require = createRequire(resolve(ROOT, "package.json"));
const ASK_DIR = resolve(ROOT, "src/components/ctAsk");
const read = (p) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");

const MUTATION = process.env.CT_ASK_SCREEN_MUTATE ? JSON.parse(process.env.CT_ASK_SCREEN_MUTATE) : null;
const ONLY = process.env.CT_ASK_SCREEN_ONLY ? JSON.parse(process.env.CT_ASK_SCREEN_ONLY) : null;
const CHILD = !!MUTATION || !!ONLY;
const QUIET = !!MUTATION;

// ─── The host page: reads the bank as the hub does and renders the window ───
const HOST = `
import { useEffect, useState } from "react";
import AskWindow from "@/components/ctAsk/AskWindow";
import { useCtBank } from "@/hooks/use-custom-tests";
import { isRefused } from "@/lib/customTests/api";
export default function Host() {
  const cfg = (globalThis as any).__askHost ?? {};
  const log = (globalThis as any).__askLog;
  const q = useCtBank(true);
  const bank = q.data && !isRefused(q.data) ? q.data : null;
  const [open, setOpen] = useState<boolean>(cfg.open ?? true);
  const [cat, setCat] = useState<string | null>(cfg.category ?? null);
  const [gone, setGone] = useState(false);
  // cfg.myTests: what the hub's My tests shows (absent = never told); __askSetMyTests changes it while mounted.
  const [myTests, setMyTests] = useState<boolean | null | undefined>(cfg.myTests);
  (globalThis as any).__askSetMyTests = setMyTests;
  useEffect(() => {
    if (!open || !cfg.vanish) return;
    const t = setTimeout(() => setGone(true), 100);
    return () => clearTimeout(t);
  }, [open]);
  if (!bank) return <p>Host waiting</p>;
  return (
    <div>
      {/* cfg.vanish: the opener leaves the page a moment after the window opened. */}
      {gone ? null : <button type="button" data-host-open="" onClick={() => setOpen(true)}>Open the window</button>}
      {/* cfg.askButton: the hub's AI button, as AskButton draws it (the slot and its button). */}
      {cfg.askButton && <div data-ask-button=""><button type="button">Create custom test with AI</button></div>}
      <p data-host-cat="">{cat ?? "none"}</p>
      <h2 id="ct-my-tests" tabIndex={-1}>My custom tests</h2>
      <AskWindow
        open={open}
        onClose={() => { log.closes++; setOpen(false); }}
        bank={bank}
        limits={bank.limits}
        category={cat}
        onCategory={(k) => { log.cats.push(k); setCat(k); }}
        onLogin={() => { log.logins++; }}
        myTests={myTests}
      />
    </div>
  );
}
`;
const BLANK = `export default function Blank() { return <p>Start page</p>; }`;

// A mutant: each file it edits bundled in place of the real one, under both spellings it is imported by.
const stubs = {};
const EDITS = MUTATION ? (Array.isArray(MUTATION) ? MUTATION : [MUTATION]) : [];
for (const fileName of [...new Set(EDITS.map((e) => e.file))]) {
  // (loose ends, L-2) "lib:turn.ts" names a file of src/lib/customTests/ask (imported there only as "@/lib/customTests/ask/<name>").
  const lib = fileName.startsWith("lib:");
  const own = lib ? fileName.slice("lib:".length) : fileName;
  let text = read(lib ? resolve(ROOT, "src/lib/customTests/ask", own) : resolve(ASK_DIR, fileName));
  for (const e of EDITS.filter((x) => x.file === fileName)) {
    if (!text.includes(e.find)) throw new Error(`CT_ASK_SCREEN_MUTATE: "${e.find}" is not in ${fileName}`);
    text = text.split(e.find).join(e.replace);
  }
  const base = own.replace(/\.tsx?$/, "");
  if (lib) {
    const mutated = text.replace(/from "\.\.\//g, 'from "@/lib/customTests/').replace(/from "\.\//g, 'from "@/lib/customTests/ask/');
    stubs[`@/lib/customTests/ask/${base}`] = { contents: mutated, loader: own.endsWith(".tsx") ? "tsx" : "ts" };
    continue;
  }
  const mutated = text.replace(/from "\.\//g, 'from "@/components/ctAsk/').replace(/import\("\.\//g, 'import("@/components/ctAsk/');
  stubs[`./${base}`] = mutated;
  stubs[`@/components/ctAsk/${base}`] = mutated;
}

let bundle;
try {
  bundle = await bundleScreens({
    name: MUTATION ? `ct-ask-screen-m${process.pid}` : "ct-ask-screen",
    entries: {
      Host: { code: HOST },
      Blank: { code: BLANK },
      Copy: "src/lib/customTests/ask/copy.ts#*",
      Types: "src/lib/customTests/ask/types.ts#*",
      Service: "src/lib/customTests/ask/service.ts#*",
    },
    stubs,
  });
} catch (e) {
  console.log(`\n  ❌ the window did not bundle: ${e?.message ?? e}`);
  console.log("\n0 passed, 1 failed");
  process.exit(1);
}
const world = bundle && (await createWorld());
if (!bundle || !world) {
  console.log("\n  ❌ this suite needs esbuild, jsdom and PGlite (npm i --no-save @electric-sql/pglite)");
  console.log("\n0 passed, 1 failed");
  process.exit(1);
}

const C = bundle.entries.Copy;
const T = bundle.entries.Types;
const Service = bundle.entries.Service;
const { window } = bundle;
const document = window.document;

// ─── Runner ─────────────────────────────────────────────────────────────────
let passed = 0;
let failed = 0;
let ui = null;
const STEP_MS = 90000;
async function step(name, fn) {
  if (ONLY && !ONLY.some((part) => name.includes(part))) return;
  let timer;
  try {
    await Promise.race([fn(), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`step still running after ${STEP_MS / 1000} s`)), STEP_MS); })]);
    if (!QUIET) console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    if (!QUIET) console.log(`  ❌ ${name}\n     → ${String(e?.message ?? e).slice(0, 1600)}`);
    else console.log(`FAILED: ${name}`);
    failed++;
  } finally {
    clearTimeout(timer);
    try {
      ui?.unmount();
    } catch {}
    ui = null;
    world.functions.reset();
    await world.setAsk({ mode: "off", per_student: 20, per_day: 500 }).catch(() => undefined);
    delete window.visualViewport;
  }
}
const section = (t) => !QUIET && console.log(`\n${t}`);
const assert = (c, m) => {
  if (!c) throw new Error(m || "assertion failed");
};
const eq = (a, b, m) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m || "mismatch"}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
globalThis.CSS ??= { escape: (v) => String(v).replace(/[^\w-]/g, (c) => `\\${c}`) };

// ─── The world's exams ──────────────────────────────────────────────────────
const MTS = world.ids.categories.mts;
/** The library's exams in the bank's order (what "Which exam?" offers). */
const EXAMS = (await world.call("studentA", "custom_test_bank")).groups.flatMap((g) => g.categories.map((c) => c.name));
const WAIT = 20000;

// ─── Everything rendered, for the banned-word scan ([13]) ───────────────────
const seen = new Set();
const record = () => {
  const d = document.querySelector("[data-ask-window]");
  if (!d) return;
  seen.add(d.textContent);
  for (const el of d.querySelectorAll("[aria-label], [placeholder], [title]")) {
    for (const a of ["aria-label", "placeholder", "title"]) if (el.getAttribute(a)) seen.add(el.getAttribute(a));
  }
};
new window.MutationObserver(record).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });

// ─── Mounting the host ──────────────────────────────────────────────────────
let client = null;
let log = null;
function mount({ user = "studentA", category = MTS, open = true, width = 360, storage, url = "/host", on = world, host = {} } = {}) {
  Service.forgetAskStop();
  log = { closes: 0, cats: [], logins: 0 };
  globalThis.__askLog = log;
  globalThis.__askHost = { category, open, ...host };
  client = on.supabase(user);
  ui = mountScreen(bundle, { supabase: client, url, routes: { "/host": "Host", "/start": "Blank" }, width, storage });
  return ui;
}
const D = () => document.querySelector("[data-ask-window]");
const squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const dText = () => squash(D()?.textContent ?? "");
const box = () => D()?.querySelector("textarea");
const sendButton = () => D()?.querySelector("button[type=submit]");
const idle = () => !!D() && !D().querySelector("[data-ask-reading]");
const replies = () => [...(D()?.querySelectorAll("[data-ask-reply]") ?? [])];
const lastReply = () => replies().at(-1) ?? null;
const linesOf = (r) => [...(r?.querySelectorAll("[data-ask-line]") ?? [])].map((p) => squash(p.textContent));
const lastLines = () => linesOf(lastReply());
const question = () => squash(lastReply()?.querySelector("[data-ask-question]")?.textContent ?? "") || null;
const soFar = () => squash(D()?.querySelector("[data-ask-so-far]")?.textContent ?? "") || null;
/** What can be tapped now: the extra answers under the latest reply, then the answers under the thread (page order). */
const answerEls = () => [...(D()?.querySelectorAll("[data-ask-extras] button, [data-ask-answers] button, [data-ask-answers] label") ?? [])];
const answers = () => answerEls().map((el) => squash(el.textContent));
const statusCalls = () => client.calls.filter((c) => c.name === "ct_ask_status").length;
const fnCalls = () => world.functions.calls.filter((c) => c.name === "custom-test-ask");
function answerNamed(label) {
  const el = answerEls().find((b) => squash(b.textContent) === label);
  if (!el) throw new Error(`no answer "${label}"; answers: ${JSON.stringify(answers())}`);
  return el;
}
const tap = (label) => ui.click(answerNamed(label));
/**
 * Escape, as a person presses it: Radix counts a dialog's layer one render after it mounts, so a key
 * sent in the same few milliseconds as the open is not its (no person is that fast).
 */
async function escape() {
  await sleep(250);
  ui.press("Escape", document.activeElement ?? document.body);
}
/** The opening (or "Which exam?") is drawn: the body is there. */
async function opened(label = "the window's body") {
  await ui.waitFor(() => D() && box() && (D().querySelector("[data-ask-opening]") || question() === C.askExam), { timeout: WAIT, label });
}
async function withExamples() {
  await ui.waitFor(() => D()?.querySelector("[data-ask-examples] button"), { timeout: WAIT, label: "the three examples" });
}
/** Type a message and press Enter; wait until it is read and `until` holds. */
async function say(text, until, label) {
  const t = box();
  assert(t, "the box is there");
  ui.type(t, text);
  ui.press("Enter", t);
  await ui.waitFor(() => idle() && until(), { timeout: WAIT, label: label ?? `the reply to "${text}"` });
}
async function tapAnd(labelText, until, label) {
  tap(labelText);
  await ui.waitFor(() => idle() && until(), { timeout: WAIT, label: label ?? `after tapping "${labelText}"` });
}
/** An outline line, as sent: { line, name } for a reading the function would give. */
function lineOf(body, name) {
  const i = body.outline.findIndex((l) => T.ASK_OUTLINE_LINE.exec(l)?.[3] === name);
  if (i < 0) throw new Error(`"${name}" is not in the outline sent: ${JSON.stringify(body.outline.slice(0, 40))}`);
  return { line: i + 1, name };
}
const ok = (parse, left = 19, stop = null) => fnJson({ ok: true, parse, left, stop });
const refuse = (code) => fnJson({ ok: false, code }, T.ASK_REPLY_STATUS[code]);
/** Words the phone cannot read, so the message goes to AI reading when it may. */
const MAST = "kuch mast sa";
async function aiOn() {
  await world.setAsk({ mode: "on", per_student: 20, per_day: 500 });
}
const underState = () => D()?.querySelector("[data-ask-under]")?.getAttribute("data-ask-under") ?? null;
const underLine = () => D()?.querySelector("[data-ask-under]") ?? null;
const accessibleName = (el) => {
  if (el.getAttribute("aria-label")) return el.getAttribute("aria-label");
  const by = el.getAttribute("aria-labelledby");
  if (by) return squash(by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" "));
  if (el.tagName === "INPUT") return squash(el.closest("label")?.textContent ?? "");
  return squash(el.textContent);
};
/** Focus is on `el` (elements are compared, never printed whole: a React element does not stringify). */
const focusIs = (el, m) => {
  const a = document.activeElement;
  assert(el && a === el, `${m}: focus is on ${a ? `${a.tagName} "${squash(a.textContent).slice(0, 40)}"` : "nothing"}`);
};

// ═══ [1] the frame ══════════════════════════════════════════════════════════
section("[1] the frame: closed, Loading…, focus, Escape and Close, the log, names, tab order, the mask");

await step("closed: nothing of the window on screen and nothing asked; opened: the title, then the body", async () => {
  mount({ open: false });
  await ui.waitFor(() => document.querySelector("[data-host-open]"), { timeout: WAIT, label: "the host" });
  await sleep(300);
  eq([!!D(), !!document.querySelector("[role=dialog]"), statusCalls(), client.calls.filter((c) => c.name === "custom_test_tree").length], [false, false, 0, 0], "closed: no dialog, no status, no tree");
  ui.click(document.querySelector("[data-host-open]"));
  await ui.waitFor(() => D(), { timeout: WAIT, label: "the dialog" });
  assert(dText().includes(C.windowTitle), "the title");
  assert(D().getAttribute("role") === "dialog", "a dialog");
  await opened();
  eq(statusCalls(), 1, "the status, asked once on open");
});

await step("focus goes to the title on open, not to the box; Escape calls onClose once and nothing else", async () => {
  mount();
  await opened();
  const title = D().querySelector("h2");
  eq(squash(title.textContent), C.windowTitle);
  await ui.waitFor(() => document.activeElement === title, { timeout: WAIT, label: "focus on the title" });
  assert(document.activeElement !== box(), "not the box");
  const at = ui.location();
  await escape();
  await ui.waitFor(() => !D(), { timeout: WAIT, label: "closed by Escape" });
  eq([log.closes, ui.location(), log.cats, log.logins], [1, at, [], 0], "onClose once; the address untouched");
});

await step("Close (a 44 px target named Close) calls onClose once", async () => {
  mount();
  await opened();
  const close = [...D().querySelectorAll("button")].find((b) => accessibleName(b) === C.windowClose);
  assert(close, "a Close button");
  assert(/h-11/.test(D().className) && /w-11/.test(D().className), "the kit's 44 px Close target (CtDialogContent)");
  ui.click(close);
  await ui.waitFor(() => !D(), { timeout: WAIT, label: "closed by Close" });
  eq(log.closes, 1);
});

// (final review) The window has no Radix trigger: Radix put focus back on a trigger it does not have, so focus
// fell to the top of the page and a keyboard or screen-reader user lost their place.
await step("(final) closing the window by Close, then by Escape, puts focus back on the button that opened it", async () => {
  mount({ open: false });
  await ui.waitFor(() => document.querySelector("[data-host-open]"), { timeout: WAIT, label: "the host" });
  const opener = document.querySelector("[data-host-open]");
  for (const how of ["Close", "Escape"]) {
    ui.click(opener); // a tap focuses the button first, as Chrome does
    await opened();
    await ui.waitFor(() => document.activeElement === D().querySelector("h2"), { timeout: WAIT, label: "focus on the title" });
    if (how === "Close") ui.click([...D().querySelectorAll("button")].find((b) => accessibleName(b) === C.windowClose));
    else await escape();
    await ui.waitFor(() => !D(), { timeout: WAIT, label: `closed by ${how}` });
    await ui.waitFor(() => document.activeElement === opener, {
      timeout: 3000,
      label: `${how}: focus back on the button that opened the window, got ${document.activeElement?.tagName} ${squash(document.activeElement?.textContent).slice(0, 40)}`,
    });
  }
  eq(log.closes, 2);
});

await step("(final) closing a window nobody opened by a button: focus goes to the hub's AI button if it is on the page, never to an opener that has left it; with neither, focus stays as it was and nothing throws", async () => {
  const thrown = [];
  const onError = (e) => thrown.push(e?.error ?? e?.message ?? e);
  window.addEventListener("error", onError);
  try {
    const closeIt = async () => {
      await ui.waitFor(() => document.activeElement === D().querySelector("h2"), { timeout: WAIT, label: "focus on the title" });
      ui.click([...D().querySelectorAll("button")].find((b) => accessibleName(b) === C.windowClose));
      await ui.waitFor(() => !D(), { timeout: WAIT, label: "closed" });
      await sleep(300);
    };
    // Open from the address (nothing had focus), no AI button on the page: as before, and nothing throws.
    mount();
    await opened();
    await closeIt();
    focusIs(document.body, "no button to go back to: focus where it was");
    ui.unmount();
    // Open from the address with the hub's AI button on the page (Back / Forward, a shared link): to that button.
    mount({ host: { askButton: true } });
    await opened();
    await closeIt();
    focusIs(document.querySelector("[data-ask-button] button"), "the AI button");
    ui.unmount();
    // The button that opened it left the page while the window was open: the AI button, not the old one.
    mount({ open: false, host: { askButton: true, vanish: true } });
    await ui.waitFor(() => document.querySelector("[data-host-open]"), { timeout: WAIT, label: "the host" });
    const gone = document.querySelector("[data-host-open]");
    ui.click(gone);
    await opened();
    await ui.waitFor(() => !gone.isConnected, { timeout: WAIT, label: "the opener left the page" });
    await closeIt();
    focusIs(document.querySelector("[data-ask-button] button"), "an opener that left the page is never used");
    eq(thrown.map(String), [], "nothing thrown");
  } finally {
    window.removeEventListener("error", onError);
  }
});

await step("the thread is a polite log named Conversation; the thread and the box carry the Clarity mask", async () => {
  mount();
  await opened();
  const logEl = D().querySelector("[role=log]");
  assert(logEl, "role=log");
  eq([logEl.getAttribute("aria-live"), logEl.getAttribute("aria-label"), logEl.getAttribute("data-clarity-mask")], ["polite", C.windowLogLabel, "true"]);
  const form = box().closest("form");
  eq(form?.getAttribute("data-clarity-mask"), "true", "the box is masked");
  assert(logEl.querySelector("[data-ask-opening]"), "the opening is in the log");
});

await step("every control has an accessible name; Tab reaches the box, then Send", async () => {
  mount();
  await opened();
  await withExamples();
  await say("10 sawal 15 min", () => question() === C.askTopics);
  const controls = [...D().querySelectorAll("button, textarea, input, a[href]")];
  for (const el of controls) assert(accessibleName(el).length > 0, `a control with no name: ${el.outerHTML.slice(0, 160)}`);
  eq(accessibleName(box()), C.boxPlaceholder, "the box's name");
  eq(accessibleName(sendButton()), C.boxSend);
  const tabbable = controls.filter((el) => !el.disabled && el.getAttribute("tabindex") !== "-1");
  const i = tabbable.indexOf(box());
  assert(i >= 0, "the box is in the tab order");
  assert(tabbable[i + 1] === sendButton(), `Send right after the box, got: ${tabbable[i + 1]?.outerHTML.slice(0, 120)}`);
  assert(tabbable.indexOf(D().querySelector("[data-ask-answers] button, [data-ask-answers] input")) < i, "the answers come before the box");
});

await step("360 px: long names wrap (the answers and the bubbles carry the wrap classes)", async () => {
  mount();
  await opened();
  await say("10 sawal 15 min", () => question() === C.askTopics);
  for (const el of answerEls()) assert(/overflow-wrap:anywhere|break-words/.test(el.className + " " + (el.querySelector("span")?.className ?? "")), `an answer that cannot wrap: ${el.className}`);
  for (const el of answerEls()) assert(!/whitespace-nowrap|truncate/.test(el.className), "nothing cut off");
  const bubble = [...D().querySelectorAll("[role=log] p")].find((p) => squash(p.textContent) === "10 sawal 15 min");
  assert(bubble && /overflow-wrap:anywhere/.test(bubble.className), "the student's message wraps");
});

// ═══ [2] the opening ════════════════════════════════════════════════════════
section("[2] the opening");

await step("the opening: what to type with the format set apart, the three lines, three examples from the exam's own topics", async () => {
  mount();
  await opened();
  await withExamples();
  const op = D().querySelector("[data-ask-opening]");
  const ps = [...op.querySelectorAll("p")].map((p) => squash(p.textContent));
  eq(ps, [C.openingLead("SSC MTS"), C.openingFormat, C.openingDoesNotWrite, C.openingNotChatBot, C.openingCheck]);
  assert(ps.join(" ").includes(C.ASK_NOT_A_CHAT_BOT) && ps.join(" ").includes(C.ASK_DOES_NOT_WRITE), "the owner's two sentences");
  const ex = [...op.querySelectorAll("[data-ask-examples] button")].map((b) => squash(b.textContent));
  eq(ex.length, 3);
  assert(/^.+, \d+ questions?, \d+ min$/.test(ex[0]) && / ke \d+ sawal, \d+ minute$/.test(ex[1]) && /, \d+ questions?, no timer$/.test(ex[2]), JSON.stringify(ex));
  // Made from the exam's own topics: a chapter or subject of SSC MTS.
  const names = ["Arithmetic", "Algebra", "Verbal Reasoning", "Non Verbal Reasoning", "History", "Geography", "Grammar", "Vocabulary", "Numerical and Mathematical Ability", "Reasoning Ability and Problem Solving", "General Awareness", "English Language and Comprehension"];
  assert(names.some((n) => ex[0].startsWith(`${n},`)), `example 1 names an SSC MTS chapter: ${ex[0]}`);
  assert(!D().querySelector("[data-ask-answers]"), "no answers before a message");
});

await step("tapping an example sends it: the student's bubble, then a reply (read on the phone; nothing to send)", async () => {
  mount();
  await opened();
  await withExamples();
  const first = D().querySelector("[data-ask-examples] button");
  const text = squash(first.textContent);
  ui.click(first);
  await ui.waitFor(() => idle() && replies().length >= 1 && [...D().querySelectorAll("[role=log] p")].some((p) => squash(p.textContent) === text), { timeout: WAIT, label: "the example sent" });
  await ui.waitFor(() => D().querySelector("[data-ask-summary]") || question(), { timeout: WAIT, label: "a reply to the example" });
  eq(fnCalls().length, 0);
});

await step("the topics do not load at open: the opening without examples and the trouble line; the next message fetches them again", async () => {
  mount({ open: false });
  await ui.waitFor(() => document.querySelector("[data-host-open]"), { timeout: WAIT });
  client.failNext("custom_test_tree", undefined, 1);
  ui.click(document.querySelector("[data-host-open]"));
  await opened();
  await ui.waitFor(() => dText().includes(C.troubleLine("SSC MTS")), { timeout: WAIT, label: "the trouble line" });
  assert(!D().querySelector("[data-ask-examples]"), "no examples");
  await say("percentage ke 5 sawal 10 min", () => D().querySelector("[data-ask-summary]"), "the summary after the tree came");
});

// (final review) Typing another exam adds no new opening (decision 72), and the old exam's examples stayed
// live: tapping one sent a request made for SSC MTS that was read against SSC CGL.
await step("(final) the examples of an exam that is no longer the one asked about cannot be tapped: after 'ssc cgl …' the SSC MTS opening keeps its words, not its examples; Undo back to SSC MTS and they are there, and a tap sends one", async () => {
  mount();
  await opened();
  await withExamples();
  const op = () => D().querySelector("[data-ask-opening]");
  const examples = () => [...D().querySelectorAll("[data-ask-examples] button")];
  const words = squash(op().querySelector("p").textContent);
  eq(words, C.openingLead("SSC MTS"));
  await say("ssc cgl ke 10 sawal 10 min", () => replies().length >= 1 && lastLines().join(" ").length + (question() ?? "").length > 0);
  assert(squash(lastReply().textContent).includes("SSC CGL"), `the exam is SSC CGL now: ${squash(lastReply().textContent)}`);
  eq(D().querySelectorAll("[data-ask-opening]").length, 1, "no new opening for SSC CGL (decision 72)");
  eq(squash(op().querySelector("p").textContent), words, "the SSC MTS opening keeps its words");
  eq(examples().map((b) => squash(b.textContent)), [], "no SSC MTS example to tap");
  assert(answers().includes(C.linkAgain), JSON.stringify(answers()));
  await tapAnd(C.linkAgain, () => examples().length >= 3, "Undo that: back to SSC MTS, the examples again");
  assert(op().querySelector("[data-ask-examples] button"), "on the SSC MTS opening itself");
  const text = squash(examples()[0].textContent);
  const n = replies().length;
  ui.click(examples()[0]);
  await ui.waitFor(() => idle() && replies().length > n && [...D().querySelectorAll("[role=log] .justify-end p")].some((p) => squash(p.textContent) === text), { timeout: WAIT, label: "the example sent" });
  assert(!squash(lastReply().textContent).includes("SSC CGL"), `read for SSC MTS: ${squash(lastReply().textContent)}`);
});

// ═══ [3] plan 2: the six examples ═══════════════════════════════════════════
section("[3] plan 2: the six examples");

await step("example 1: 'percentage aur profit loss ke 30 sawal, 15 min' → Only 13 … set to 13, Add all of the subject, the card with See your test", async () => {
  mount();
  await opened();
  await say("percentage aur profit loss ke 30 sawal, 15 min", () => D().querySelector("[data-ask-summary]"));
  eq(lastLines(), [C.onlyFound(13, C.whereMany(2, 4))]);
  eq(answers().filter((a) => a.startsWith("Add all")), [C.answerAddAll("Numerical and Mathematical Ability", 28)], "one extra answer: Add all of the subject");
  eq(answers().filter((a) => !a.startsWith("Add all")), [C.summarySee, C.linkAgain], "then the card and Undo that");
  const card = D().querySelector("[data-ask-summary]");
  eq(squash(card.querySelector("p").textContent), C.summaryLine({ exam: "SSC MTS", topics: "Percentage, Profit and Loss", questions: 13, minutes: 15 }));
  eq(squash(card.querySelector("button").textContent), C.summarySee);
  eq(soFar(), null, "the card says it: no second line");
  eq(fnCalls().length, 0);
});

await step("example 2: 'quant ka test bana do' → How big? with sizes, Skip, Undo that, the test so far; one tap → the card", async () => {
  mount();
  await opened();
  await say("quant ka test bana do", () => question() === C.askSize);
  const sizes = answers().filter((a) => / · /.test(a));
  assert(sizes.length >= 3 && sizes.some((s) => /no timer$/.test(s)), JSON.stringify(answers()));
  assert(answers().includes(C.summarySkip), "Skip");
  assert(answers().includes(C.linkAgain), "Undo that");
  eq(soFar(), "SSC MTS · Numerical and Mathematical Ability", "the test so far");
  await tapAnd(sizes[0], () => D().querySelector("[data-ask-summary]"));
  assert(D().querySelector("[data-ask-summary] button"), "See your test");
  const tapBubble = [...D().querySelectorAll("[role=log] p")].map((p) => squash(p.textContent));
  assert(tapBubble.includes(sizes[0]), "the tap is in the thread, in the answer's own words");
  await tapAnd(C.linkAgain, () => question() === C.askSize, "Undo that: How big? again");
  assert([...D().querySelectorAll("[role=log] p")].some((p) => squash(p.textContent) === C.linkAgain), "Undo that in the thread");
  assert(!D().querySelector("[data-ask-summary]"), "the card is gone");
  eq(answers().filter((a) => / · /.test(a)), sizes, "the same sizes");
});

await step("example 3: 'NEET biology 50 questions' → MockSetu has no NEET questions yet, and the exams to tap", async () => {
  mount();
  await opened();
  await say("NEET biology 50 questions", () => lastLines().length > 0);
  eq(lastLines(), [C.endingExamMissing("NEET")]);
  eq(answers().filter((a) => EXAMS.includes(a)), EXAMS);
  eq(soFar(), null, "an ending: nothing else");
});

await step("example 4: 'hard questions on series' → Difficulty cannot be chosen yet, then How big? within what Series holds", async () => {
  mount();
  await opened();
  await say("hard questions on series", () => question() === C.askSize);
  eq(lastLines(), [C.cannotDo.difficulty]);
  const sizes = answers().filter((a) => / · /.test(a));
  for (const s of sizes) {
    const n = Number(/(\d+) questions?/.exec(s)?.[1]);
    assert(n <= 7, `Series holds 7: ${s}`);
  }
});

await step("example 5: 'explain question 4 of yesterday's test' → the explain line and Practice mode", async () => {
  mount();
  await opened();
  await say("explain question 4 of yesterday's test", () => lastLines().length > 0);
  assert(lastLines().includes(C.cannotDo.explanations), JSON.stringify(lastLines()));
  assert(answers().includes(C.answerPracticeMode), JSON.stringify(answers()));
});

await step("example 6 and 'Which exam?': no exam settled → Which exam? with the exams instead of the opening; typing keeps it open (twice); the tap goes through onCategory and the last message is read for that exam: How long?", async () => {
  mount({ category: null });
  await opened();
  eq(question(), C.askExam);
  eq(answers(), EXAMS);
  assert(!D().querySelector("[data-ask-opening]"), "no opening before an exam");
  await say("haan", () => lastLines().includes(C.endingExamUnsettled));
  eq(answers(), EXAMS, "the exams again");
  await say("percentage ke 5 sawal", () => replies().length >= 3);
  eq(lastLines(), [C.endingExamUnsettled], "still the exam: never a default, never a second question");
  eq(answers(), EXAMS);
  eq(log.cats, []);
  await tapAnd("SSC MTS", () => question() === C.askTime);
  eq(log.cats, [MTS], "through the hub's own onCategory");
  eq(squash(document.querySelector("[data-host-cat]").textContent), MTS);
  eq(answers().slice(0, 2).map((a) => / · like the real exam$/.test(a) || a === "No timer"), [true, true], JSON.stringify(answers()));
  eq(soFar(), "SSC MTS · Percentage · 5 questions");
});

await step("(loose ends, L-2) three messages typed before the exam is chosen: after the exam tap the conversation shows one new reply, with no question nobody is waiting for", async () => {
  mount({ category: null });
  await opened();
  for (const t of ["percentage", "5 sawal", "15 min"]) {
    const n = replies().length;
    await say(t, () => replies().length > n && lastLines().includes(C.endingExamUnsettled));
  }
  const before = replies().length;
  // Every count of replies drawn on the way: nothing may appear and then vanish (the thread is a live region).
  const counts = [];
  const watch = new window.MutationObserver(() => counts.push(replies().length));
  watch.observe(D(), { subtree: true, childList: true });
  await tapAnd("SSC MTS", () => !!D().querySelector("[data-ask-summary]"), "the card for the three messages");
  watch.disconnect();
  eq(replies().length, before + 1, "one new reply");
  assert(Math.max(before, ...counts) <= before + 1, `never more than one new reply on the way: ${JSON.stringify(counts)}`);
  eq(question(), null, "no question in it");
  const added = replies().slice(before).map((r) => squash(r.textContent)).join(" | ");
  for (const q of [C.askSize, C.askCount, C.askTime]) assert(!added.includes(q), `"${q}" is asked of no one: ${added}`);
  assert(squash(D().querySelector("[data-ask-summary]").textContent).includes(C.summaryLine({ exam: "SSC MTS", topics: "Percentage", questions: 5, minutes: 15 })), dText());
});

// ═══ [4] ticking ════════════════════════════════════════════════════════════
section("[4] several answers: tick, then one button");

await step("'What do you want to practise?': subjects to tick and Everything; tick two → 'Practise these 2' sends both", async () => {
  mount();
  await opened();
  await say("10 sawal 15 min", () => question() === C.askTopics);
  const boxes = [...D().querySelectorAll("[data-ask-answers] input[type=checkbox]")];
  assert(boxes.length >= 4, "a box per subject");
  assert(answers().some((a) => /^Everything \(\d+ questions\)$/.test(a)), "Everything, one tap");
  assert(!answers().some((a) => a.startsWith("Practise")), "no send button before a tick");
  ui.click(boxes[0]);
  await ui.waitFor(() => answers().includes(C.answersTicked(1)), { timeout: WAIT, label: "Practise this one" });
  ui.click(boxes[1]);
  await ui.waitFor(() => answers().includes(C.answersTicked(2)), { timeout: WAIT, label: "Practise these 2" });
  eq(fnCalls().length, 0);
  const names = [boxes[0], boxes[1]].map((b) => squash(b.closest("label").textContent));
  await tapAnd(C.answersTicked(2), () => !question() || question() !== C.askTopics);
  const bubbles = [...D().querySelectorAll("[role=log] p")].map((p) => squash(p.textContent));
  assert(bubbles.includes(names.join(", ")), `both sent as one tap: ${JSON.stringify(bubbles.slice(-4))}`);
});

await step("'Which one?' (AI reading's choose): the rows to tick; ticking both goes on", async () => {
  await aiOn();
  world.functions.handle("custom-test-ask", ({ body }) =>
    ok({ intent: "build", questions: 10, choose: { phrase: "itihaas", lines: [lineOf(body, "Ancient History"), lineOf(body, "Medieval History")] } }),
  );
  mount();
  await opened();
  await say(`itihaas ke 10 sawal ${MAST}`, () => question() === C.askWhichOne);
  eq(fnCalls().length, 1);
  const labels = [...D().querySelectorAll("[data-ask-answers] label")].map((l) => squash(l.textContent));
  eq(labels, [C.answerWithCount("Ancient History", 7), C.answerWithCount("Medieval History", 7)]);
  for (const b of D().querySelectorAll("[data-ask-answers] input[type=checkbox]")) ui.click(b);
  await ui.waitFor(() => answers().includes(C.answersTicked(2)), { timeout: WAIT });
  await tapAnd(C.answersTicked(2), () => question() !== C.askWhichOne);
  eq(soFar()?.startsWith("SSC MTS · Ancient History, Medieval History · 10 questions") || !!D().querySelector("[data-ask-summary]"), true, soFar());
});

// ═══ [5] the two "other" values ═════════════════════════════════════════════
section("[5] the two 'other' lines (rules 7 and 8)");

await step("AI reading says exam 'other' → MockSetu has no questions for that exam yet. You can practise: and the exams", async () => {
  await aiOn();
  world.functions.handle("custom-test-ask", () => ok({ intent: "build", exam: "other" }));
  mount();
  await opened();
  await say(`percentage 10 sawal ${MAST}`, () => lastLines().length > 0);
  assert(lastLines().includes(C.endingExamMissing(null)), JSON.stringify(lastLines()));
  eq(answers().filter((a) => EXAMS.includes(a)), EXAMS);
});

await step("AI reading says unsupported 'other' → Part of what you typed cannot be set here. (reading carries on)", async () => {
  await aiOn();
  world.functions.handle("custom-test-ask", () => ok({ intent: "build", unsupported: ["other"] }));
  mount();
  await opened();
  await say(`percentage 10 sawal ${MAST}`, () => lastLines().length > 0);
  assert(lastLines().includes(C.cannotDo.other), JSON.stringify(lastLines()));
  assert(question() === C.askTime || D().querySelector("[data-ask-summary]"), "the reading carries on");
});

// ═══ [6] plan 18 ════════════════════════════════════════════════════════════
section("[6] plan 18: every row the window shows");

await step("Gemini slow: 'Reading what you typed…', then after 3 s 'Still reading. This can take a few seconds.', then the reply", async () => {
  await aiOn();
  world.functions.handle("custom-test-ask", async () => {
    await sleep(4200);
    return ok({ intent: "build" });
  });
  mount();
  await opened();
  ui.type(box(), `percentage 10 sawal ${MAST}`);
  ui.press("Enter", box());
  await ui.waitFor(() => dText().includes(C.readingNow), { timeout: WAIT, label: "Reading what you typed…" });
  assert(!dText().includes(C.readingSlow), "not slow yet");
  await ui.waitFor(() => dText().includes(C.readingSlow), { timeout: WAIT, label: "Still reading" });
  await ui.waitFor(() => idle() && replies().length >= 1, { timeout: WAIT, label: "the reply" });
  assert(!dText().includes(C.readingSlow) && !dText().includes(C.readingNow), "gone after the reply");
});

for (const [code, first] of [
  ["ai_busy", "Google's AI is busy right now."],
  ["ai_failed", "The AI could not read this."],
  ["bad_request", "The AI could not read this."],
]) {
  await step(`${code}: '${first}' with what the phone understood`, async () => {
    await aiOn();
    world.functions.handle("custom-test-ask", () => refuse(code));
    mount();
    await opened();
    await say(`percentage 10 sawal ${MAST}`, () => lastLines().length > 0);
    eq(fnCalls().length, 1);
    eq(lastLines()[0], `${first} Here is what MockSetu understood. Check it before you start.`, JSON.stringify(lastLines()));
  });
}

await step("the function not deployed (nobody answers): 'The AI could not read this.'; with nothing understood, the example and Build a test", async () => {
  await aiOn();
  mount();
  await opened();
  await withExamples();
  await say(`${MAST} test`, () => lastLines().length > 0);
  // (final review) On a phone the window covers the whole screen and holds no Build a test button: the tail says to close it first.
  assert(lastLines()[0].startsWith("The AI could not read this. Type like this: ") && lastLines()[0].endsWith(". Or close this window and tap Build a test."), JSON.stringify(lastLines()));
});

await step("daily_limit: the line once, with the admin's number; then read on the phone with no further notice, and the line under the box says so", async () => {
  await world.setAsk({ mode: "on", per_student: 20, per_day: 500 });
  world.functions.handle("custom-test-ask", () => refuse("daily_limit"));
  mount();
  await opened();
  eq(underState(), "ai");
  await say(`percentage 10 sawal ${MAST}`, () => lastLines().length > 0);
  eq(lastLines()[0], C.failDailyLimit(20, true, null), "20: the admin's number");
  await ui.waitFor(() => underState() === "phone", { timeout: WAIT, label: "the line under the box: phone" });
  await say(`15 min ${MAST}`, () => replies().length >= 2);
  eq(fnCalls().length, 1, "nothing more sent today");
  assert(!lastLines().some((l) => l.startsWith("You have sent")), "said once");
});

await step("site_limit: 'The AI cannot read more messages today.' once, then the phone", async () => {
  await aiOn();
  world.functions.handle("custom-test-ask", () => refuse("site_limit"));
  mount();
  await opened();
  await say(`percentage 10 sawal ${MAST}`, () => lastLines().length > 0);
  eq(lastLines()[0], "The AI cannot read more messages today. Here is what MockSetu understood. Check it before you start.");
  await ui.waitFor(() => underState() === "phone", { timeout: WAIT });
  await say(`15 min ${MAST}`, () => replies().length >= 2);
  eq(fnCalls().length, 1);
});

await step("signed out (401): 'Log in again to use the AI.' with Log in; the link goes through onLogin", async () => {
  await aiOn();
  world.functions.handle("custom-test-ask", () => refuse("signed_out"));
  mount();
  await opened();
  await say(`percentage 10 sawal ${MAST}`, () => lastLines().length > 0);
  eq(lastLines()[0], "Log in again to use the AI. Here is what MockSetu understood. Check it before you start.");
  assert(answers().includes(C.linkLogin), JSON.stringify(answers()));
  tap(C.linkLogin);
  await ui.waitFor(() => log.logins === 1, { timeout: WAIT, label: "onLogin" });
  eq(log.closes, 0, "not onClose");
});

await step("switched off mid-chat ('off'): the next message is read on the phone and the line under the box changes", async () => {
  await aiOn();
  world.functions.handle("custom-test-ask", () => refuse("off"));
  mount();
  await opened();
  eq(underState(), "ai");
  await say(`percentage 10 sawal ${MAST}`, () => replies().length >= 1);
  await ui.waitFor(() => underState() === "phone", { timeout: WAIT, label: "phone" });
  await say(`15 min ${MAST}`, () => replies().length >= 2);
  eq(fnCalls().length, 1);
});

await step("the daily test limit mid-chat (test_limit): the line, and nothing to send", async () => {
  await aiOn();
  world.functions.handle("custom-test-ask", () => refuse("test_limit"));
  mount();
  await opened();
  box().focus();
  await say(`percentage 10 sawal ${MAST}`, () => lastLines().length > 0);
  assert(lastLines().includes(C.failTestLimit), JSON.stringify(lastLines()));
  // (final review) Off by readOnly + aria-disabled, never `disabled`: a browser blurs a focused field that is
  // disabled, and focus fell out of the window to the page (jsdom does not blur: the attributes are pinned,
  // the focus on the w1-blocked screenshot).
  await ui.waitFor(() => box().readOnly, { timeout: WAIT, label: "the box off (read-only)" });
  eq([box().disabled, box().readOnly, box().getAttribute("aria-disabled"), sendButton().getAttribute("aria-disabled")], [false, true, "true", "true"], "disabled, readOnly, aria-disabled, Send's aria-disabled");
  focusIs(box(), "the box keeps focus");
  assert(box().classList.contains("aria-disabled:opacity-60") && !box().classList.contains("disabled:opacity-60"), `it looks off: ${box().className}`);
  const n = [replies().length, fnCalls().length];
  ui.type(box(), "percentage ke 5 sawal 10 min");
  ui.press("Enter", box());
  ui.click(sendButton());
  await sleep(300);
  eq([replies().length, fnCalls().length, dText().includes(C.readingNow)], [...n, false], "nothing sent");
});

await step("ct_ask_status fails on open: the window works on the phone (the line under the box is marked so), nothing is sent", async () => {
  await aiOn();
  world.functions.handle("custom-test-ask", () => ok({ intent: "build" }));
  mount({ open: false });
  await ui.waitFor(() => document.querySelector("[data-host-open]"), { timeout: WAIT });
  client.failNext("ct_ask_status", undefined, 3);
  ui.click(document.querySelector("[data-host-open]"));
  await opened();
  await ui.waitFor(() => underState() === "phone", { timeout: WAIT });
  eq(squash(underLine().textContent), C.boxPolicy);
  await say(`percentage 10 sawal ${MAST}`, () => replies().length >= 1);
  eq(fnCalls().length, 0, "nothing sent");
});

await step("the switch Off: the phone line; nothing is sent", async () => {
  world.functions.handle("custom-test-ask", () => ok({ intent: "build" }));
  mount();
  await opened();
  eq(underState(), "phone");
  await say(`percentage 10 sawal ${MAST}`, () => replies().length >= 1);
  eq(fnCalls().length, 0);
});

await step("a filter that leaves nothing: one line, the filter dropped", async () => {
  await aiOn();
  world.functions.handle("custom-test-ask", ({ body }) => ok({ intent: "build", history: "wrong", topics: { change: "replace", all: false, lines: [lineOf(body, "Percentage")] }, questions: 5 }));
  mount();
  await opened();
  await say(`galti wale ${MAST}`, () => lastLines().length > 0);
  assert(lastLines().includes(C.filterNoWrong), JSON.stringify(lastLines()));
});

await step("ct_ask_note fails on close: nothing is shown, the host carries on", async () => {
  await aiOn();
  mount();
  await opened();
  await say("percentage ke 5 sawal 10 min", () => D().querySelector("[data-ask-summary]"));
  client.failNext("ct_ask_note", undefined, 1);
  await escape();
  await ui.waitFor(() => !D(), { timeout: WAIT });
  await ui.waitFor(() => client.calls.some((c) => c.name === "ct_ask_note"), { timeout: WAIT, label: "the note tried" });
  await sleep(200);
  assert(!/went wrong|error|failed/i.test(ui.text()), ui.text());
  ui.click(document.querySelector("[data-host-open]"));
  await ui.waitFor(() => D() && D().querySelector("[data-ask-summary]"), { timeout: WAIT, label: "open again" });
  eq(client.calls.filter((c) => c.name === "ct_ask_note").length, 1, "not tried again");
});

// ═══ [7] privacy ════════════════════════════════════════════════════════════
section("[7] the line under the box; personal details");

// (the owner, 2026-12-17) The line said "Google's AI may read this. Do not type name, phone, e-mail." and opened
// a longer text (open the first time on a phone, remembered in localStorage), or "Read on your phone. Nothing is
// sent to Google." It is one link to the privacy page now, the same in both states; the state stays on it as
// data-ask-under, and nothing is kept on the phone for it.
await step("the line under the box: one link to the privacy page's part on this window, in a new tab, a 44 px row; the same words with AI reading on and off; no text to open, nothing kept on the phone", async () => {
  eq(C.boxPolicy, "Read our Privacy Policy before using this.");
  eq(T.ASK_POLICY_HREF, `/privacy-policy#${T.ASK_POLICY_ANCHOR}`);
  const check = (label) => {
    const lines = [...D().querySelectorAll("[data-ask-under]")];
    eq(lines.length, 1, `${label}: one line`);
    const a = lines[0];
    eq([a.tagName, squash(a.textContent), a.getAttribute("href"), a.getAttribute("target")], ["A", C.boxPolicy, T.ASK_POLICY_HREF, "_blank"], label);
    eq((a.getAttribute("rel") ?? "").split(/\s+/).filter(Boolean).sort(), ["noopener", "noreferrer"], `${label}: the new tab cannot reach this one`);
    assert(a.classList.contains("min-h-11") && a.classList.contains("underline"), `${label}: a 44 px row that looks like a link`);
    assert(!D().querySelector("[data-ask-under] button, button[data-ask-under], [data-ask-privacy-full], [aria-expanded][data-ask-under]"), `${label}: no text to open`);
    assert(box().closest("form") && !box().closest("form").contains(a), `${label}: outside the form (a tap on it never sends)`);
  };
  await aiOn();
  mount();
  await opened();
  await ui.waitFor(() => underState() === "ai", { timeout: WAIT, label: "AI reading on" });
  check("AI reading on");
  ui.unmount();
  await world.setAsk({ mode: "off" });
  mount();
  await opened();
  await ui.waitFor(() => underState() === "phone", { timeout: WAIT, label: "AI reading off" });
  check("AI reading off");
  await sleep(200);
  eq(window.localStorage.getItem("ct-ask-privacy-v1"), null, "the old 'seen' mark is no longer written");
});

await step("the privacy page carries the part the line leads to: the id on the page is ASK_POLICY_ANCHOR and holds the paragraph on this window; the page goes to a named part by itself; the route exists", () => {
  const page = read(resolve(ROOT, "src/pages/PrivacyPolicy.tsx"));
  const open = `<div id="${T.ASK_POLICY_ANCHOR}"`;
  eq(page.split(open).length - 1, 1, "the id, once");
  const part = page.slice(page.indexOf(open), page.indexOf(open) + 500);
  assert(part.includes("<strong>Create custom test with AI.</strong>"), "the id holds the paragraph on this window");
  assert(part.slice(0, 120).includes("scroll-mt-"), "it stops below the fixed bar");
  assert(/window\.location\.hash\.slice\(1\);[\s\S]{0,160}document\.getElementById\(id\)\?\.scrollIntoView\(\)/.test(page), "the page goes to the part the link names (the browser's own jump finds nothing: the page is drawn later)");
  assert(read(resolve(ROOT, "src/App.tsx")).includes('path: "/privacy-policy"'), "the route");
});

// (final review) A small phone, the keyboard open: the box (up to max-h-32) and what stood under it took nearly
// all of the visible height, and the question being answered went under them. jsdom has no layout: the rule is
// pinned here, the heights on the w1-kb320-380 / w1-kb320-300 screenshots.
await step("(final) the keyboard open: the box and its copy take the lower cap max-h-20 and the line under the box stays; the keyboard closed, the box as before", async () => {
  const vv = new window.EventTarget();
  Object.assign(vv, { height: 640, width: 320, offsetTop: 0, offsetLeft: 0, scale: 1 });
  Object.defineProperty(window, "visualViewport", { configurable: true, writable: true, value: vv });
  Object.defineProperty(window, "innerHeight", { configurable: true, writable: true, value: 640 });
  await aiOn();
  mount({ width: 320 });
  await opened();
  await ui.waitFor(() => underState() === "ai", { timeout: WAIT, label: "AI may read" });
  const mirrorEl = () => D().querySelector("[data-ask-box-mirror]");
  const caps = () => [box(), mirrorEl()].map((el) => ["max-h-20", "max-h-32"].filter((c) => el.classList.contains(c)).join(" "));
  eq(caps(), ["max-h-32", "max-h-32"], "no keyboard: as it always was");
  box().focus();
  ui.type(box(), "percentage aur profit loss ke 20 sawal chahiye, 15 minute ka time ho, practice mode mein");
  for (const [height, label] of [[380, "the keyboard opens"], [300, "a smaller phone"]]) {
    vv.height = height;
    vv.dispatchEvent(new window.Event("resize"));
    await ui.waitFor(() => D().style.height === `${height}px` && box().classList.contains("max-h-20"), { timeout: WAIT, label: `${label}: the lower cap` });
    eq(caps(), ["max-h-20", "max-h-20"], `${label}: the box and its copy, the same lower cap`);
    eq([squash(underLine()?.textContent), underLine()?.tagName], [C.boxPolicy, "A"], `${label}: the line under the box stays`);
  }
  vv.height = 640;
  vv.dispatchEvent(new window.Event("resize"));
  await ui.waitFor(() => box().classList.contains("max-h-32"), { timeout: WAIT, label: "the keyboard closed: the tall cap is back" });
  eq(caps(), ["max-h-32", "max-h-32"], "as before");
});

for (const mode of ["off", "on"]) {
  await step(`personal details (Gemini ${mode}): the personal line, nothing sent, the number nowhere in the window`, async () => {
    if (mode === "on") await aiOn();
    world.functions.handle("custom-test-ask", () => ok({ intent: "build" }));
    mount();
    await opened();
    await say(`mera number 98765 43210 hai, percentage ke 10 sawal ${MAST}`, () => lastLines().length > 0);
    assert(lastLines()[0].startsWith("Do not type phone numbers, e-mail or other personal details here."), JSON.stringify(lastLines()));
    eq(fnCalls().length, 0);
    assert(!D().textContent.includes("98765") && !D().textContent.includes("43210"), "not kept");
    eq(box().value, "", "the box is empty");
  });
}

// ═══ [8] distress ═══════════════════════════════════════════════════════════
section("[8] distress, Gemini off and on");

for (const mode of ["off", "on"]) {
  await step(`distress (Gemini ${mode}): the helpline line alone; no answers, no test so far, nothing sent`, async () => {
    if (mode === "on") await aiOn();
    world.functions.handle("custom-test-ask", () => ok({ intent: "build" }));
    mount({ category: null });
    await opened();
    await say(`jeena nahi chahta, 20 sawal ${MAST}`, () => lastLines().length > 0);
    eq(lastLines(), [C.endingDistress]);
    assert(!D().querySelector("[data-ask-answers]"), "nothing to tap");
    eq(soFar(), null);
    eq(fnCalls().length, 0);
  });
}

// ═══ [9] kept ═══════════════════════════════════════════════════════════════
section("[9] the thread after close and open");

await step("closed and opened again: the thread, the card and the typed text are there", async () => {
  mount();
  await opened();
  await say("percentage ke 5 sawal 10 min", () => D().querySelector("[data-ask-summary]"));
  ui.type(box(), "aur 5");
  await escape();
  await ui.waitFor(() => !D(), { timeout: WAIT });
  ui.click(document.querySelector("[data-host-open]"));
  await ui.waitFor(() => D() && D().querySelector("[data-ask-summary]"), { timeout: WAIT, label: "the card again" });
  assert([...D().querySelectorAll("[role=log] p")].some((p) => squash(p.textContent) === "percentage ke 5 sawal 10 min"), "the message");
  eq(box().value, "aur 5", "the typed text");
  eq(statusCalls(), 2, "the status asked again on the new open");
});

await step("closed while a message is read: it is not applied, and it comes back in the box", async () => {
  await aiOn();
  world.functions.handle("custom-test-ask", async ({ signal }) => {
    await new Promise((r) => {
      const t = setTimeout(r, 8000);
      signal?.addEventListener?.("abort", () => {
        clearTimeout(t);
        r();
      });
    });
    return ok({ intent: "build" });
  });
  mount();
  await opened();
  ui.type(box(), `percentage 10 sawal ${MAST}`);
  ui.press("Enter", box());
  await ui.waitFor(() => dText().includes(C.readingNow), { timeout: WAIT });
  await escape();
  await ui.waitFor(() => !D(), { timeout: WAIT });
  ui.click(document.querySelector("[data-host-open]"));
  await opened();
  await ui.waitFor(() => box().value === `percentage 10 sawal ${MAST}`, { timeout: WAIT, label: "back in the box" });
  assert(!replies().length, "nothing applied");
});

// ═══ [10] the note ══════════════════════════════════════════════════════════
section("[10] ct_ask_note");

await step("on close: ct_ask_note once, with what the phone counted (the tally row); never twice", async () => {
  await aiOn();
  const tally = async () => Object.fromEntries((await world.sql("select key, sum(n)::int as n from public.ct_ask_tally group by key")).map((r) => [r.key, r.n]));
  const before = await tally();
  // studentB: ct_ask_note takes at most ASK_NOTE_CALLS_MAX calls a student a day, and the steps above close studentA's window often.
  const used = await world.sql("select coalesce(sum(notes), 0)::int as n from public.ct_ask_usage where user_id = $1", [world.ids.users.studentB]);
  eq(used[0].n, 0, "studentB has sent no note yet");
  mount({ user: "studentB" });
  await opened();
  await say("percentage ke 5 sawal 10 min", () => D().querySelector("[data-ask-summary]"));
  await say("8 sawal", () => replies().length >= 2 && D().querySelector("[data-ask-summary]"));
  eq(client.calls.filter((c) => c.name === "ct_ask_note").length, 0, "nothing before close");
  await escape();
  await ui.waitFor(() => !D(), { timeout: WAIT, label: "closed" });
  await ui.waitFor(() => client.calls.some((c) => c.name === "ct_ask_note" && c.data !== undefined), { timeout: WAIT, label: "the note" });
  const notes = client.calls.filter((c) => c.name === "ct_ask_note");
  eq(notes.length, 1);
  eq(notes[0].args.p_keys, ["phone:phone_only", "phone:phone_only"]);
  const after = await tally();
  eq((after["phone:phone_only"] ?? 0) - (before["phone:phone_only"] ?? 0), 2, "the tally row");
  ui.click(document.querySelector("[data-host-open]"));
  await opened();
  await ui.waitFor(() => document.activeElement === D().querySelector("h2"), { timeout: WAIT, label: "focus on the title again" });
  await escape();
  await ui.waitFor(() => !D(), { timeout: WAIT, label: "closed again" });
  await sleep(300);
  eq(client.calls.filter((c) => c.name === "ct_ask_note").length, 1, "nothing new: not sent again");
});

// ═══ [11] the hand-off ══════════════════════════════════════════════════════
section("[11] the hand-off");

await step("See your test → writes the spec and replaces the address with Your test", async () => {
  mount({ url: "/start" });
  await ui.waitFor(() => ui.text().includes("Start page"), { timeout: WAIT });
  ui.navigate("/host");
  await opened();
  await say("percentage ke 5 sawal 10 min", () => D().querySelector("[data-ask-summary] button"));
  ui.click(D().querySelector("[data-ask-summary] button"));
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=setup&ask=1", { timeout: WAIT, label: "Your test" });
  const spec = JSON.parse(window.sessionStorage.getItem(T.ASK_SPEC_STORAGE_KEY));
  eq([spec.v, spec.categories, spec.rows.map((r) => r.name), spec.n, spec.time, spec.ai], [1, [MTS], ["Percentage"], 5, { kind: "own", minutes: 10 }, false]);
  eq(log.closes, 0, "the hand-off is not onClose");
  ui.navigate(-1);
  await ui.waitFor(() => ui.location() === "/start", { timeout: WAIT, label: "Back skips the window: it was replaced" });
});

await step("Skip — finish on Your test: hands off with what is missing as the defaults (25 questions, the suggested time)", async () => {
  mount();
  await opened();
  await say("quant ka test bana do", () => question() === C.askSize);
  tap(C.summarySkip);
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=setup&ask=1", { timeout: WAIT, label: "Your test" });
  const spec = JSON.parse(window.sessionStorage.getItem(T.ASK_SPEC_STORAGE_KEY));
  eq([spec.categories, spec.rows.map((r) => r.name), spec.n, spec.time], [[MTS], ["Numerical and Mathematical Ability"], 25, { kind: "suggested" }]);
});

await step("the links: 'Open the mock library' leaves for the library in place of the window; 'Open My tests' closes it onto the hub's My tests", async () => {
  await aiOn();
  world.functions.handle("custom-test-ask", () => ok({ intent: "build", unsupported: ["full_paper", "repeat_last"] }));
  mount();
  await opened();
  await say(`pura paper aur pichla test ${MAST}`, () => answers().includes(C.linkLibrary));
  assert(lastLines().includes(C.cannotDo.full_paper) && lastLines().includes(C.cannotDo.repeat_last), JSON.stringify(lastLines()));
  assert(answers().includes(C.linkMyTests), JSON.stringify(answers()));
  tap(C.linkMyTests);
  await ui.waitFor(() => !D(), { timeout: WAIT, label: "closed" });
  eq(log.closes, 1, "through onClose");
  await ui.waitFor(() => document.activeElement?.id === "ct-my-tests", { timeout: WAIT, label: "focus on My tests" });
  assert(ui.scrolls.some((s) => s.target?.id === "ct-my-tests"), "scrolled to it");
  ui.click(document.querySelector("[data-host-open]"));
  await ui.waitFor(() => D() && answers().includes(C.linkLibrary), { timeout: WAIT, label: "open again" });
  tap(C.linkLibrary);
  await ui.waitFor(() => ui.location() === "/marketplace", { timeout: WAIT, label: "the library" });
  eq(log.closes, 1, "not onClose");
});

// (final review, its hostile check) The window now puts focus back on the button that opened it; "Open My
// tests" must still win over that button (the step above opens the window from the address: no opener).
await step("(final) 'Open My tests' in a window opened by a button: focus goes to My tests, not back to the button", async () => {
  await aiOn();
  world.functions.handle("custom-test-ask", () => ok({ intent: "build", unsupported: ["full_paper", "repeat_last"] }));
  mount({ open: false });
  await ui.waitFor(() => document.querySelector("[data-host-open]"), { timeout: WAIT, label: "the host" });
  const opener = document.querySelector("[data-host-open]");
  ui.click(opener);
  await opened();
  await say(`pura paper aur pichla test ${MAST}`, () => answers().includes(C.linkMyTests));
  tap(C.linkMyTests);
  await ui.waitFor(() => !D(), { timeout: WAIT, label: "closed" });
  await ui.waitFor(() => document.activeElement?.id === "ct-my-tests", {
    timeout: WAIT,
    label: `focus on My tests, got ${document.activeElement === opener ? "the button that opened it" : document.activeElement?.tagName}`,
  });
  await sleep(300);
  eq(document.activeElement?.id, "ct-my-tests", "and it stays there");
});

// (final review, F-1) The hub draws no "My custom tests" for a student with no saved test, so "Open My tests"
// closed the window onto nothing and "Your earlier tests are in My tests." was not true for that student.
const PAPER_AND_AGAIN = `pura paper aur pichla test ${MAST}`;
await step("(final) a student with no saved test (myTests false): 'You have no earlier tests saved yet.' and no 'Open My tests'", async () => {
  await aiOn();
  world.functions.handle("custom-test-ask", () => ok({ intent: "build", unsupported: ["full_paper", "repeat_last"] }));
  mount({ host: { myTests: false } });
  await opened();
  await say(PAPER_AND_AGAIN, () => answers().includes(C.linkLibrary));
  assert(lastLines().includes(C.repeatLastNone), `the new line: ${JSON.stringify(lastLines())}`);
  assert(!lastLines().includes(C.cannotDo.repeat_last), `not the old line: ${JSON.stringify(lastLines())}`);
  assert(!answers().includes(C.linkMyTests), `no 'Open My tests': ${JSON.stringify(answers())}`);
});

await step("(final) saved tests (myTests true): 'Open My tests', and it closes onto the My tests heading", async () => {
  await aiOn();
  world.functions.handle("custom-test-ask", () => ok({ intent: "build", unsupported: ["full_paper", "repeat_last"] }));
  mount({ host: { myTests: true } });
  await opened();
  await say(PAPER_AND_AGAIN, () => answers().includes(C.linkMyTests));
  assert(lastLines().includes(C.cannotDo.repeat_last), `today's line: ${JSON.stringify(lastLines())}`);
  tap(C.linkMyTests);
  await ui.waitFor(() => !D(), { timeout: WAIT, label: "closed" });
  await ui.waitFor(() => document.activeElement?.id === "ct-my-tests", { timeout: WAIT, label: "focus on My tests" });
});

await step("(final) what My tests shows changing while the window is open reaches the next message, and the thread stays as it was", async () => {
  await aiOn();
  world.functions.handle("custom-test-ask", () => ok({ intent: "build", unsupported: ["full_paper", "repeat_last"] }));
  mount({ host: { myTests: true } });
  await opened();
  await say(PAPER_AND_AGAIN, () => answers().includes(C.linkMyTests));
  const first = linesOf(lastReply());
  // The hub's list now says: none saved (a test deleted on another tab, say).
  globalThis.__askSetMyTests(false);
  await sleep(300);
  eq(linesOf(replies()[0]), first, "the reply already shown is not redrawn");
  await say(PAPER_AND_AGAIN, () => replies().length === 2);
  assert(lastLines().includes(C.repeatLastNone), `false: the new line: ${JSON.stringify(lastLines())}`);
  assert(!answers().includes(C.linkMyTests), `false: no link: ${JSON.stringify(answers())}`);
  eq(linesOf(replies()[0]), first, "the first reply keeps its words");
  // The hub cannot say (its list failed to load): today's line, no link.
  globalThis.__askSetMyTests(null);
  await sleep(300);
  await say(PAPER_AND_AGAIN, () => replies().length === 3);
  assert(lastLines().includes(C.cannotDo.repeat_last), `null: today's line: ${JSON.stringify(lastLines())}`);
  assert(!answers().includes(C.linkMyTests), `null: no link: ${JSON.stringify(answers())}`);
  // Saved tests again: the link is back.
  globalThis.__askSetMyTests(true);
  await sleep(300);
  await say(PAPER_AND_AGAIN, () => replies().length === 4);
  assert(answers().includes(C.linkMyTests), `true: the link: ${JSON.stringify(answers())}`);
});

await step("the SQL file not pasted (no ct_ask_status): the window works on the phone, the line under the box says so, nothing is sent", async () => {
  const bare = await createWorld({ firstFileOnly: true });
  try {
    world.functions.handle("custom-test-ask", () => ok({ intent: "build" }));
    mount({ on: bare });
    await opened();
    await ui.waitFor(() => underState() === "phone", { timeout: WAIT, label: "phone" });
    await say("percentage ke 5 sawal 10 min", () => D().querySelector("[data-ask-summary]"));
    eq(bare.functions.calls.length, 0);
    await escape();
    await ui.waitFor(() => !D(), { timeout: WAIT });
    await sleep(300);
    assert(!/went wrong|error/i.test(ui.text()), ui.text());
  } finally {
    ui?.unmount();
    ui = null;
    await bare.close();
  }
});

// ═══ [12] the keyboard ══════════════════════════════════════════════════════
section("[12] the keyboard (visualViewport)");

await step("the panel follows the visible height; under three quarters the card is its one line and the line under the box stays; wide: a panel", async () => {
  const vv = new window.EventTarget();
  Object.assign(vv, { height: 800, width: 360, offsetTop: 0, offsetLeft: 0, scale: 1 });
  Object.defineProperty(window, "visualViewport", { configurable: true, writable: true, value: vv });
  Object.defineProperty(window, "innerHeight", { configurable: true, writable: true, value: 800 });
  mount();
  await opened();
  await say("percentage ke 5 sawal 10 min", () => D().querySelector("[data-ask-summary] button"));
  eq(D().style.height, "800px");
  vv.height = 610;
  vv.dispatchEvent(new window.Event("resize"));
  await ui.waitFor(() => D().style.height === "610px", { timeout: WAIT, label: "follows" });
  assert(D().querySelector("[data-ask-summary] button"), "610 of 800 is over three quarters: the card stays whole");
  vv.height = 590;
  vv.offsetTop = 12;
  vv.dispatchEvent(new window.Event("resize"));
  await ui.waitFor(() => D().querySelector("[data-ask-summary][data-collapsed]"), { timeout: WAIT, label: "collapsed" });
  eq([D().style.height, D().style.top], ["590px", "12px"]);
  assert(!D().querySelector("[data-ask-summary] button"), "only the line");
  eq(squash(D().querySelector("[data-ask-summary] p").textContent), C.summaryLine({ exam: "SSC MTS", topics: "Percentage", questions: 5, minutes: 10 }));
  assert(D().querySelector("[data-ask-under]"), "the line under the box stays");
  vv.height = 800;
  vv.offsetTop = 0;
  vv.dispatchEvent(new window.Event("resize"));
  await ui.waitFor(() => D().querySelector("[data-ask-summary] button"), { timeout: WAIT, label: "whole again" });
  ui.setViewport(1024);
  await ui.waitFor(() => D().style.height === "", { timeout: WAIT, label: "wide: no inline height" });
  assert(/md:w-\[440px\]/.test(D().className), "a panel about 440 px wide");
});

// ═══ [13] the words ═════════════════════════════════════════════════════════
section("[13] the words: everything rendered in every state reached");

await step("no standalone 'I', no 'please', no '!', never 'real exam papers' — in every state this run drew", async () => {
  assert(seen.size > 20, `states recorded: ${seen.size}`);
  for (const text of seen) {
    const s = String(text);
    assert(!/(^|[^A-Za-z'’])I([^A-Za-z'’]|$)/.test(s), `"I" in: ${s.slice(0, 300)}`);
    assert(!/please/i.test(s), `"please" in: ${s.slice(0, 300)}`);
    assert(!s.includes("!"), `"!" in: ${s.slice(0, 300)}`);
    assert(!/real exam papers/i.test(s), `"real exam papers" in: ${s.slice(0, 300)}`);
  }
  // The added lines themselves.
  for (const line of [C.troubleLine("SSC MTS"), C.troubleLine(null), C.answersTicked(1), C.answersTicked(3), C.soFarLine({ exam: "SSC MTS", topics: "Percentage", questions: 5, minutes: null })]) {
    assert(!/(^|[^A-Za-z'’])I([^A-Za-z'’]|$)|please|!|real exam papers/i.test(line), line);
  }
});

await step("the scan bites: a line with 'I' or '!' is caught", () => {
  const caught = (s) => /(^|[^A-Za-z'’])I([^A-Za-z'’]|$)/.test(s) || s.includes("!") || /please/i.test(s);
  eq([caught("I can help"), caught("Done!"), caught("Please type"), caught("Ancient History · It is")], [true, true, true, false]);
});

// ═══ [14] the import graph ══════════════════════════════════════════════════
section("[14] the import graph: the frame ships with the hub, the rest is lazy");

const FORBIDDEN = [
  /^src\/lib\/customTests\/ask\/(?!copy\.ts$|types\.ts$)/,
  /^src\/components\/ctAsk\/(?!AskWindow\.tsx$)/,
  /^src\/hooks\//,
  /^src\/integrations\//,
  /^src\/lib\/customTests\/api\.ts$/,
];
async function eagerInputs(mutate) {
  const { build } = require("esbuild");
  const entry = resolve(ASK_DIR, "AskWindow.tsx");
  const r = await build({
    entryPoints: [entry],
    bundle: true,
    splitting: true,
    format: "esm",
    outdir: resolve(ROOT, ".ct-ask-graph-out"),
    write: false,
    metafile: true,
    packages: "external",
    jsx: "automatic",
    alias: { "@": resolve(ROOT, "src") },
    logLevel: "silent",
    plugins: mutate
      ? [{ name: "frame", setup(b) { b.onLoad({ filter: /AskWindow\.tsx$/ }, () => ({ contents: mutate(read(entry)), loader: "tsx", resolveDir: ASK_DIR })); } }]
      : [],
  });
  const outs = r.metafile.outputs;
  const norm = (p) => p.replace(/\\/g, "/");
  const [entryOut] = Object.entries(outs).find(([, o]) => o.entryPoint && norm(o.entryPoint).endsWith("AskWindow.tsx"));
  const eager = new Set();
  const lazy = new Set();
  const walk = (name, into, seenOut = new Set()) => {
    if (seenOut.has(name)) return;
    seenOut.add(name);
    const o = outs[name];
    for (const i of Object.keys(o.inputs)) into.add(norm(i));
    for (const imp of o.imports) {
      if (imp.external) continue;
      if (imp.kind === "import-statement") walk(imp.path, into, seenOut);
      else if (imp.kind === "dynamic-import") walk(imp.path, lazy, new Set());
    }
  };
  walk(entryOut, eager);
  return { eager: [...eager], lazy: [...lazy] };
}

await step("AskWindow.tsx statically imports React, the dialog pieces, copy.ts and types only; the body is a dynamic import", async () => {
  const src = read(resolve(ASK_DIR, "AskWindow.tsx"));
  const statics = [...src.matchAll(/^import\s+(?!type\b)[\s\S]*?from\s+"([^"]+)";/gm)].map((m) => m[1]);
  const allowed = ["react", "@/components/ui/dialog", "@/components/customTests/kit/CtDialogContent", "@/lib/customTests/ask/copy"];
  for (const s of statics) assert(allowed.includes(s), `AskWindow.tsx imports ${s}`);
  const dynamic = [...src.matchAll(/import\("([^"]+)"\)/g)].map((m) => m[1]);
  eq([...new Set(dynamic)], ["./AskBody"]);
});

await step("esbuild's own graph: nothing of the reader, the session, the thread or the box in the frame's chunk; all of it behind the lazy import", async () => {
  const { eager, lazy } = await eagerInputs(null);
  const bad = eager.filter((p) => FORBIDDEN.some((re) => re.test(p)));
  eq(bad, [], "in the hub's chunk");
  for (const want of ["src/lib/customTests/ask/turn.ts", "src/lib/customTests/ask/read.ts", "src/components/ctAsk/AskBody.tsx", "src/components/ctAsk/AskThread.tsx", "src/components/ctAsk/AskBox.tsx"]) {
    assert(lazy.includes(want), `${want} is loaded lazily`);
  }
});

await step("the pin bites: a static import of the body (or of turn.ts) puts them in the frame's chunk and is caught", async () => {
  for (const add of ['import "./AskBody";\n', 'import "@/lib/customTests/ask/turn";\n']) {
    const { eager } = await eagerInputs((text) => add + text);
    assert(eager.some((p) => FORBIDDEN.some((re) => re.test(p))), `not caught: ${add}`);
  }
});

// ═══ [16] (review) a hostile second pass ════════════════════════════════════
section("[16] (review) the intro before 'Which exam?', scrolling, timers, the box, double taps, a body that does not load");

const count = (hay, needle) => hay.split(needle).length - 1;

await step("(review) no exam settled: the three sentences and 'Which exam?' before anything is typed; the exam's opening after the tap says them only once (contract 13.54)", async () => {
  mount({ category: null });
  await opened();
  const intro = D().querySelector("[data-ask-intro]");
  assert(intro, "the intro is drawn");
  eq([...intro.querySelectorAll("p")].map((p) => squash(p.textContent)), [C.openingDoesNotWrite, C.openingNotChatBot, C.openingCheck]);
  assert(dText().includes(C.ASK_NOT_A_CHAT_BOT) && dText().includes(C.ASK_DOES_NOT_WRITE), "the owner's two sentences, before anything is typed");
  eq(question(), C.askExam);
  eq(answers(), EXAMS);
  assert(intro.closest("[role=log]"), "in the log");
  eq([count(dText(), C.openingDoesNotWrite), count(dText(), C.openingNotChatBot), count(dText(), C.openingCheck)], [1, 1, 1], "each said once before the tap (polish item 5)");
  await tapAnd("SSC MTS", () => D().querySelector("[data-ask-opening] [data-ask-examples] button"));
  const op = D().querySelector("[data-ask-opening]");
  eq([...op.querySelectorAll("p")].map((p) => squash(p.textContent)), [C.openingLead("SSC MTS"), C.openingFormat], "line 1 and the format only");
  eq([count(dText(), C.openingNotChatBot), count(dText(), C.openingDoesNotWrite), count(dText(), C.openingCheck)], [1, 1, 1], "each said once");
});

await step("(review) an exam settled: the opening carries the three sentences, once", async () => {
  mount();
  await opened();
  await withExamples();
  eq([count(dText(), C.openingNotChatBot), !!D().querySelector("[data-ask-intro]")], [1, false]);
  eq([count(dText(), C.openingDoesNotWrite), count(dText(), C.openingCheck)], [1, 1], "the other two sentences once too (polish item 5)");
});

/** Layout jsdom lacks: each item of the log 400 px below the last, the scroll area 100 px down the screen, 9999 px tall. */
function fakeLayout() {
  const P = window.HTMLElement.prototype;
  const realRect = P.getBoundingClientRect;
  const realHeight = Object.getOwnPropertyDescriptor(P, "scrollHeight") ?? Object.getOwnPropertyDescriptor(window.Element.prototype, "scrollHeight");
  const rect = (top) => ({ top, bottom: top + 300, left: 0, right: 360, width: 360, height: 300, x: 0, y: top, toJSON() {} });
  P.getBoundingClientRect = function () {
    const parent = this.parentElement;
    if (parent?.getAttribute?.("role") === "log") return rect(100 + [...parent.children].indexOf(this) * 400);
    if (this.firstElementChild?.getAttribute?.("role") === "log") return rect(100);
    return realRect.call(this);
  };
  Object.defineProperty(P, "scrollHeight", { configurable: true, get: () => 9999 });
  return () => {
    P.getBoundingClientRect = realRect;
    delete P.scrollHeight;
    if (realHeight && !Object.getOwnPropertyDescriptor(window.Element.prototype, "scrollHeight")) Object.defineProperty(P, "scrollHeight", realHeight);
  };
}
const scroller = () => D()?.querySelector("[role=log]")?.parentElement ?? null;
const lastScrollTop = () => {
  const s = ui.scrolls.filter((x) => x.target === scroller() && x.args?.[0] && typeof x.args[0] === "object");
  return s.length ? s.at(-1).args[0].top : null;
};

await step("(review) the newest item is scrolled into view from its TOP (the opening's line 1; a reply's lines and question), never to the bottom of the answers", async () => {
  const restore = fakeLayout();
  try {
    mount();
    await opened();
    await withExamples();
    await ui.waitFor(() => lastScrollTop() != null, { timeout: WAIT, label: "a scroll" });
    eq(lastScrollTop(), 0, "the opening from its first line");
    await say("10 sawal 15 min", () => question() === C.askTopics);
    const items = D().querySelector("[role=log]").children.length;
    await ui.waitFor(() => lastScrollTop() === (items - 1) * 400 - 12, { timeout: WAIT, label: `the reply's top (${(items - 1) * 400 - 12}), got ${lastScrollTop()}` });
  } finally {
    restore();
  }
});

// (integration, from the keyboard screenshot) The box tapped to answer a reply: the keyboard takes the lower
// part of the screen, the scrolling area gets shorter from its bottom edge, and a browser keeps the scroll
// offset - the reply just read was left under the keyboard. The thread follows the keyboard now.
await step("(integration) the keyboard opening, rising or closing brings the newest item into view again; a change of height with no keyboard scrolls nothing", async () => {
  const restore = fakeLayout();
  const vv = new window.EventTarget();
  Object.assign(vv, { height: 800, width: 360, offsetTop: 0, offsetLeft: 0, scale: 1 });
  Object.defineProperty(window, "visualViewport", { configurable: true, writable: true, value: vv });
  Object.defineProperty(window, "innerHeight", { configurable: true, writable: true, value: 800 });
  try {
    mount();
    await opened();
    await withExamples();
    await say("10 sawal 15 min", () => question() === C.askTopics);
    // jsdom has no layout and no transitions: the class is pinned here, what it does on the keyboard screenshot.
    // The shared dialog's `duration-200` alone slides height and top over 200 ms, and the scroll below ran
    // against the old height (clamped to the old range: the thread stayed where it was).
    // (`classes()` is declared further down this file: not usable here yet.)
    assert(D().classList.contains("transition-none"), "the panel takes the visible height at once (transition-none)");
    const items = D().querySelector("[role=log]").children.length;
    const top = (items - 1) * 400 - 12;
    await ui.waitFor(() => lastScrollTop() === top, { timeout: WAIT, label: `the reply's top (${top}), got ${lastScrollTop()}` });
    const scrolls = () => ui.scrolls.filter((x) => x.target === scroller() && x.args?.[0] && typeof x.args[0] === "object").length;
    const resize = async (height, label) => {
      const before = scrolls();
      vv.height = height;
      vv.dispatchEvent(new window.Event("resize"));
      await ui.waitFor(() => D().style.height === `${height}px`, { timeout: WAIT, label: `${label}: the panel follows` });
      return before;
    };
    // 700 of 800 is over three quarters: no keyboard, and nothing scrolls.
    let before = await resize(700, "a little shorter");
    await sleep(150);
    eq(scrolls(), before, "no keyboard: no scroll");
    // The keyboard opens (under three quarters), keeps rising, then closes: the newest item each time.
    for (const [height, label] of [[560, "the keyboard opens"], [420, "the keyboard still rising"], [800, "the keyboard closes"]]) {
      before = await resize(height, label);
      await ui.waitFor(() => scrolls() > before, { timeout: WAIT, label: `${label}: a scroll` });
      eq(lastScrollTop(), top, `${label}: to the newest item's top`);
    }
  } finally {
    restore();
  }
});

// (final review) A pinch zoom also shrinks the visible area: past 1.35x it counted as the keyboard, the card
// lost "See your test →" and the panel was squeezed into the zoomed area. The box stays 16 px (text-base, pinned
// in "(polish) item 1"), which is why iOS does not zoom the page when it is tapped.
await step("(final) a pinch zoom is not the keyboard: zoomed in with the box blurred, the card keeps See your test and the panel has no inline height or top; the keyboard (no zoom, a missing scale is 1) still makes the card its one line", async () => {
  const vv = new window.EventTarget();
  Object.assign(vv, { height: 740, width: 360, offsetTop: 0, offsetLeft: 0, scale: 1 });
  Object.defineProperty(window, "visualViewport", { configurable: true, writable: true, value: vv });
  Object.defineProperty(window, "innerHeight", { configurable: true, writable: true, value: 740 });
  mount();
  await opened();
  await say("percentage ke 5 sawal 10 min", () => D().querySelector("[data-ask-summary] button"));
  eq(D().style.height, "740px");
  box().blur();
  for (const [scale, height, top] of [[2, 370, 120], [1.4, 528, 40]]) {
    Object.assign(vv, { scale, height, offsetTop: top });
    vv.dispatchEvent(new window.Event("resize"));
    await ui.waitFor(() => D().style.height === "", { timeout: WAIT, label: `zoomed ${scale}x: no inline height, got ${D().style.height}` });
    eq(D().style.top, "", `zoomed ${scale}x: no inline top`);
    assert(D().querySelector("[data-ask-summary] button") && !D().querySelector("[data-ask-summary][data-collapsed]"), `zoomed ${scale}x: See your test stays`);
    vv.dispatchEvent(new window.Event("scroll"));
    await sleep(100);
    eq(D().style.height, "", `zoomed ${scale}x and panned: still nothing followed`);
  }
  Object.assign(vv, { scale: 1, height: 740, offsetTop: 0 });
  vv.dispatchEvent(new window.Event("resize"));
  await ui.waitFor(() => D().style.height === "740px", { timeout: WAIT, label: "zoomed out: the panel follows again" });
  delete vv.scale;
  box().focus();
  vv.height = 370;
  vv.dispatchEvent(new window.Event("resize"));
  await ui.waitFor(() => D().querySelector("[data-ask-summary][data-collapsed]"), { timeout: WAIT, label: "the keyboard: the card is its one line" });
  eq(D().style.height, "370px");
  assert(!D().querySelector("[data-ask-summary] button"), "only the line");
});

await step("(review) the first open's wait for the status leaves no timer behind when the hub goes", async () => {
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  const pending = new Set();
  globalThis.setTimeout = (fn, ms, ...a) => {
    const h = realSet(() => {
      pending.delete(h);
      fn(...a);
    }, ms);
    if (ms === 1500) pending.add(h);
    return h;
  };
  globalThis.clearTimeout = (h) => {
    pending.delete(h);
    return realClear(h);
  };
  try {
    mount();
    await opened();
    ui.unmount();
    ui = null;
    eq(pending.size, 0, "a 1.5 s timer still set after the window is gone");
  } finally {
    globalThis.setTimeout = realSet;
    globalThis.clearTimeout = realClear;
  }
});

await step("(review) a message the window closed on comes back once; erased by the student, it stays erased on the next open", async () => {
  // The message waits on the exam's topics (held), read on the phone: no AI reading needed. (AI reading cannot
  // be relied on this late in a full run: after the "SQL file not pasted" step of [11], api.ts remembers for
  // five minutes that ct_ask_status cannot say, as it is meant to.)
  mount({ open: false });
  await ui.waitFor(() => document.querySelector("[data-host-open]"), { timeout: WAIT });
  const held = client.hold("custom_test_tree");
  ui.click(document.querySelector("[data-host-open]"));
  await opened();
  ui.type(box(), "percentage ke 5 sawal 10 min");
  ui.press("Enter", box());
  await ui.waitFor(() => dText().includes(C.readingNow), { timeout: WAIT, label: "reading" });
  await escape();
  await ui.waitFor(() => !D(), { timeout: WAIT });
  held.release();
  ui.click(document.querySelector("[data-host-open]"));
  await opened();
  await ui.waitFor(() => box().value === "percentage ke 5 sawal 10 min", { timeout: WAIT, label: "back in the box" });
  ui.type(box(), "");
  await escape();
  await ui.waitFor(() => !D(), { timeout: WAIT });
  ui.click(document.querySelector("[data-host-open]"));
  await opened();
  await sleep(300);
  eq(box().value, "", "erased stays erased");
});

await step("(review) double taps and Enter held down: one message, one tap", async () => {
  mount();
  await opened();
  await withExamples();
  ui.type(box(), "quant ka test bana do");
  for (let i = 0; i < 6; i++) ui.press("Enter", box());
  await ui.waitFor(() => idle() && question() === C.askSize, { timeout: WAIT, label: "How big?" });
  const mine = () => [...D().querySelectorAll("[role=log] .justify-end p")].map((p) => squash(p.textContent));
  eq(mine(), ["quant ka test bana do"], "one bubble");
  const first = answerEls().find((b) => / · /.test(squash(b.textContent)));
  const label = squash(first.textContent);
  ui.click(first);
  try {
    ui.click(first);
  } catch {
    /* gone already */
  }
  await ui.waitFor(() => idle() && D().querySelector("[data-ask-summary]"), { timeout: WAIT, label: "the card" });
  eq(mine(), ["quant ka test bana do", label], "one tap");
});

// A body that does not arrive (a weak network, or a deploy since the hub loaded): a stand-in for the lazy
// module that fails on demand, in a bundle of its own.
const BREAK = `
import * as Real from "@/components/ctAsk/AskBody.tsx";
export type AskHandle = Real.AskHandle;
const broken = (part: string) => !!(globalThis as any).__askBreak?.[part];
export function AskHost(p: any) { if (broken("host")) throw new Error("Failed to fetch dynamically imported module"); return <Real.AskHost {...p} />; }
export default function AskBody(p: any) { if (broken("body")) throw new Error("Failed to fetch dynamically imported module"); return <Real.default {...p} />; }
`;
await step("(review) the body does not load: one line beside Close, the hub stays; the next open tries again (the conversation kept when only the drawing failed)", async () => {
  const quietErrors = console.error;
  console.error = () => {};
  // Without a boundary the error escapes React as an uncaught exception: caught here, so it fails this step
  // instead of ending the run.
  const escaped = [];
  const onEscape = (e) => escaped.push(e);
  process.on("uncaughtException", onEscape);
  let b2 = null;
  try {
    b2 = await bundleScreens({
      name: MUTATION ? `ct-ask-screen-b${process.pid}` : "ct-ask-screen-break",
      entries: { Host: { code: HOST } },
      stubs: { ...stubs, "./AskBody": BREAK, ...(MUTATION ? { "@/components/ctAsk/AskBody": BREAK } : {}) },
    });
    const at = (o) => {
      Service.forgetAskStop();
      log = { closes: 0, cats: [], logins: 0 };
      globalThis.__askLog = log;
      globalThis.__askHost = { category: MTS, open: o };
      client = world.supabase("studentA");
      ui = mountScreen(b2, { supabase: client, url: "/host", routes: { "/host": "Host" }, width: 360 });
    };
    const reopen = async () => {
      await escape();
      await ui.waitFor(() => !D(), { timeout: WAIT, label: "closed" });
      ui.click(document.querySelector("[data-host-open]"));
    };
    // The host part fails.
    globalThis.__askBreak = { host: true };
    at(true);
    await ui.waitFor(() => escaped.length || D()?.querySelector("[data-ask-load-failed]"), { timeout: WAIT, label: "the line" });
    eq(escaped.map(String), [], "nothing escaped the window");
    eq(squash(D().querySelector("[data-ask-load-failed]").textContent), C.windowLoadFailed);
    assert(dText().includes(C.windowTitle) && [...D().querySelectorAll("button")].some((b) => accessibleName(b) === C.windowClose), "the title and Close stay");
    assert(document.querySelector("[data-host-open]"), "the hub is still on screen");
    globalThis.__askBreak = {};
    await reopen();
    await opened("the body on the next open");
    await say("percentage ke 5 sawal 10 min", () => D().querySelector("[data-ask-summary]"));
    // Only the drawing fails: the conversation is kept for the next try.
    globalThis.__askBreak = { body: true };
    await reopen();
    await ui.waitFor(() => D()?.querySelector("[data-ask-load-failed]"), { timeout: WAIT, label: "the line again" });
    globalThis.__askBreak = {};
    await reopen();
    await ui.waitFor(() => D()?.querySelector("[data-ask-summary]"), { timeout: WAIT, label: "the same thread" });
    assert([...D().querySelectorAll("[role=log] p")].some((p) => squash(p.textContent) === "percentage ke 5 sawal 10 min"), "the message is there");
    eq(log.closes, 3);
    eq(escaped.map(String), [], "nothing escaped the window");
  } finally {
    process.off("uncaughtException", onEscape);
    console.error = quietErrors;
    globalThis.__askBreak = {};
    try {
      ui?.unmount();
    } catch {}
    ui = null;
  }
});

await step("(review) the words, again over every state drawn since [13] (the intro, the load failure) and the new line itself", () => {
  for (const text of [...seen, C.windowLoadFailed]) {
    const s = String(text);
    assert(!/(^|[^A-Za-z'’])I([^A-Za-z'’]|$)/.test(s), `"I" in: ${s.slice(0, 300)}`);
    assert(!/please/i.test(s) && !s.includes("!") && !/real exam papers/i.test(s), `a banned word in: ${s.slice(0, 300)}`);
  }
  if (!ONLY) assert([...seen].some((s) => String(s).includes(C.windowLoadFailed)), "the load failure was drawn and scanned");
});

// ═══ [17] (polish list) items 1, 2, 4, 5 and 9 ══════════════════════════════
section("[17] (polish list) the box, the extra answers under their line, the helpline link, the ticked button");

const mirror = () => D()?.querySelector("[data-ask-box-mirror]") ?? null;
const bubbles = () => [...D().querySelectorAll("[role=log] .justify-end p")].map((p) => squash(p.textContent));
/** a comes before b in the page. */
const before = (a, b) => !!(a.compareDocumentPosition(b) & window.Node.DOCUMENT_POSITION_FOLLOWING);
const classes = (el) => el.className.split(/\s+/);
const extrasEls = () => [...(D()?.querySelectorAll("[data-ask-extras] button") ?? [])];
const lineEl = (text) => [...D().querySelectorAll("[data-ask-line]")].find((p) => squash(p.textContent) === text) ?? null;

await step("(polish) item 1: inside the empty box the hint is boxHint, drawn at 14 px (what is typed stays 16 px); the box's accessible name stays boxPlaceholder", async () => {
  mount();
  await opened();
  eq([box().getAttribute("placeholder"), box().getAttribute("aria-label"), accessibleName(box())], [C.boxHint, C.boxPlaceholder, C.boxPlaceholder]);
  eq(C.boxPlaceholder, "Type here: topic, questions, minutes", "the name is not changed");
  assert(classes(box()).includes("placeholder:text-sm") && classes(box()).includes("text-base"), box().className);
});

await step("(polish) item 1: boxHint is at most 26 characters (the stand-in for 'one line at 320 px', where the box is about 180 px wide inside)", () => {
  eq(C.boxHint, "Topic, questions, minutes");
  assert(C.boxHint.length <= 26, `${C.boxHint.length} characters`);
});

await step("(polish) item 1: the box grows — its invisible copy holds exactly what is typed (three lines, Shift+Enter between them sends nothing), is aria-hidden inside the Clarity mask, shares the box's cell, font, padding, border and wrapping; one row again after Send; Enter sends once", async () => {
  mount();
  await opened();
  await withExamples();
  const m = mirror();
  assert(m, "the copy is there");
  eq(m.getAttribute("aria-hidden"), "true");
  const mask = box().closest("[data-clarity-mask]");
  assert(mask && m.closest("[data-clarity-mask]") === mask, "inside the box's Clarity mask (it holds what is typed)");
  assert(m.parentElement === box().parentElement, "one grid, one cell");
  assert(classes(m.parentElement).includes("grid"), m.parentElement.className);
  for (const c of ["[grid-area:1/1/2/2]", "max-h-32", "min-h-11", "text-base", "leading-snug", "px-3", "py-2.5", "border", "whitespace-pre-wrap", "break-words", "[overflow-wrap:anywhere]"]) {
    assert(classes(m).includes(c) && classes(box()).includes(c), `"${c}" on both: ${m.className} | ${box().className}`);
  }
  assert(classes(m).includes("invisible") && classes(m).includes("overflow-hidden"), m.className);
  assert(classes(box()).includes("overflow-y-auto"), box().className);
  eq(m.textContent, " ", "empty: one row");
  const typed = "percentage ke\n5 sawal\n10 min";
  ui.type(box(), "percentage ke");
  const shift1 = ui.press("Enter", box(), { shiftKey: true });
  ui.type(box(), "percentage ke\n5 sawal");
  const shift2 = ui.press("Enter", box(), { shiftKey: true });
  ui.type(box(), typed);
  eq([shift1.defaultPrevented, shift2.defaultPrevented], [false, false], "Shift+Enter is a new line");
  await sleep(200);
  eq([bubbles(), replies().length], [[], 0], "Shift+Enter sent nothing");
  eq(mirror().textContent, `${typed} `, "the copy: the three lines as typed, and the one trailing space that keeps a last empty line");
  ui.press("Enter", box());
  await ui.waitFor(() => idle() && D().querySelector("[data-ask-summary]"), { timeout: WAIT, label: "the reply" });
  eq([...D().querySelectorAll("[role=log] .justify-end p")].map((p) => p.textContent), [typed], "sent once, its three lines kept");
  eq([box().value, mirror().textContent], ["", " "], "one row again after Send");
});

// (final review) Safari ends the composition BEFORE the Enter that picks a word: that keydown has isComposing
// false and keyCode 229, and it sent a half-typed message. MDN's rule: isComposing, or keyCode 229.
await step("(final) Enter that picks a word in a typing helper never sends: isComposing, or keyCode 229 (Safari); the text stays; a plain Enter then sends it once", async () => {
  mount();
  await opened();
  await withExamples();
  ui.type(box(), "percentage ke 5 sawal 10 min");
  const composing = ui.press("Enter", box(), { isComposing: true });
  const safari = ui.press("Enter", box(), { keyCode: 229 });
  await sleep(300);
  eq([composing.defaultPrevented, safari.defaultPrevented], [false, false], "both left to the typing helper");
  eq([bubbles(), replies().length, box().value], [[], 0, "percentage ke 5 sawal 10 min"], "nothing sent, the text stays");
  ui.press("Enter", box());
  await ui.waitFor(() => idle() && D().querySelector("[data-ask-summary]"), { timeout: WAIT, label: "a plain Enter sends" });
  eq(bubbles(), ["percentage ke 5 sawal 10 min"], "sent once");
});

await step("(polish) item 2: 'percentage ke 20 sawal' — 'Add all of …' stands under the 'Only N' line, before 'How long?', outside the answers; tapping it adds the subject and puts the number back; after one more message the earlier reply has no extra answers", async () => {
  mount();
  await opened();
  await say("percentage ke 20 sawal", () => question() === C.askTime);
  const reply = lastReply();
  const only = linesOf(reply).find((l) => l.startsWith("Only "));
  assert(only, `the Only N line: ${JSON.stringify(linesOf(reply))}`);
  const addAll = extrasEls().find((b) => squash(b.textContent).startsWith("Add all of "));
  assert(addAll, `an Add all answer: ${JSON.stringify(answers())}`);
  eq(squash(addAll.textContent), C.answerAddAll("Numerical and Mathematical Ability", 28));
  assert(reply.contains(addAll), "inside the reply it belongs to");
  assert(!addAll.closest("[data-ask-answers]"), "not among the question's answers");
  assert(addAll.closest("[data-ask-extras]")?.hasAttribute("data-ask-extras"), "in data-ask-extras");
  assert(before(lineEl(only), addAll), "after the Only N line");
  assert(before(addAll, reply.querySelector("[data-ask-question]")), "before How long?");
  const firstTimeAnswer = D().querySelector("[data-ask-answers] button");
  assert(firstTimeAnswer && before(addAll, firstTimeAnswer), "before the question's own answers");
  eq(extrasEls().length, 1, "one extra answer in the window");
  await tapAnd(squash(addAll.textContent), () => question() === C.askTime && replies().length >= 2);
  eq(bubbles().at(-1), C.answerAddAll("Numerical and Mathematical Ability", 28), "the tap in its own words");
  eq(soFar(), "SSC MTS · Numerical and Mathematical Ability · 20 questions", "the subject added, the number put back");
  eq(extrasEls().length, 0, "the earlier reply shows no extra answers any more");
  await say("15 min", () => D().querySelector("[data-ask-summary]"));
  eq([extrasEls().length, replies()[0].querySelector("[data-ask-extras]")], [0, null], "a past reply never shows extra answers");
});

await step("(polish) item 2: 'explain question 4 of yesterday's test' — 'Use Practice mode' right after the reply's lines (the explain line among them), before 'What do you want to practise?'; tapping it sets Practice mode (in the hand-off spec)", async () => {
  mount();
  await opened();
  await say("explain question 4 of yesterday's test", () => lastLines().includes(C.cannotDo.explanations));
  const reply = lastReply();
  const practice = extrasEls().find((b) => squash(b.textContent) === C.answerPracticeMode);
  assert(practice, `Use Practice mode: ${JSON.stringify(answers())}`);
  eq(C.answerPracticeMode, "Use Practice mode");
  assert(reply.contains(practice) && !practice.closest("[data-ask-answers]"), "under its reply, not among the answers");
  const explain = lineEl(C.cannotDo.explanations);
  assert(before(explain, practice), "after the explain line");
  const ps = [...reply.querySelectorAll("[data-ask-line], [data-ask-extras], [data-ask-so-far], [data-ask-question]")];
  // Right after the reply's lines (item 2a: the lines, then the extra answers), so after its own line too.
  const kinds = ps.map((x) => (x.hasAttribute("data-ask-line") ? "line" : x.hasAttribute("data-ask-extras") ? "extras" : x.hasAttribute("data-ask-so-far") ? "so-far" : "question"));
  const at = ps.indexOf(practice.closest("[data-ask-extras]"));
  assert(at > ps.indexOf(explain) && kinds.slice(0, at).every((k) => k === "line") && kinds[at + 1] !== "line", `right after the lines: ${kinds.join(", ")}`);
  const q = reply.querySelector("[data-ask-question]");
  assert(q, "the reply asks the next question");
  eq(squash(q.textContent), C.askTopics);
  assert(before(practice, q), "before What do you want to practise?");
  await tapAnd(C.answerPracticeMode, () => replies().length >= 2);
  eq(bubbles().at(-1), C.answerPracticeMode);
  if (question() === C.askTopics) await tapAnd(answers().find((a) => a.startsWith("Everything")), () => answers().includes(C.summarySkip) || !!D().querySelector("[data-ask-summary]"));
  if (D().querySelector("[data-ask-summary] button")) ui.click(D().querySelector("[data-ask-summary] button"));
  else tap(C.summarySkip);
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=setup&ask=1", { timeout: WAIT, label: "Your test" });
  eq(JSON.parse(window.sessionStorage.getItem(T.ASK_SPEC_STORAGE_KEY)).mode, "practice", "Practice mode reached Your test");
});

await step("(polish) item 2: with the summary card due, the extra answer stands above the card", async () => {
  mount();
  await opened();
  await say("percentage aur profit loss ke 30 sawal, 15 min", () => D().querySelector("[data-ask-summary]"));
  const addAll = extrasEls().find((b) => squash(b.textContent).startsWith("Add all of "));
  assert(addAll, JSON.stringify(answers()));
  assert(before(addAll, D().querySelector("[data-ask-summary]")), "above the card");
  assert(!addAll.closest("[data-ask-answers]"), "not with the card");
});

await step("(polish) item 4: copy — the distress line holds HELPLINE_NUMBER (14416) exactly once", () => {
  eq(C.HELPLINE_NUMBER, "14416");
  eq(C.endingDistress.split(C.HELPLINE_NUMBER).length - 1, 1);
});

for (const mode of ["off", "on"]) {
  await step(`(polish) item 4: distress (Gemini ${mode}) — the helpline number is the thread's one link, tel:14416, in a line whose text is the distress line; nothing sent`, async () => {
    if (mode === "on") await aiOn();
    world.functions.handle("custom-test-ask", () => ok({ intent: "build" }));
    mount({ category: null });
    await opened();
    await say(`jeena nahi chahta, 20 sawal ${MAST}`, () => lastLines().length > 0);
    const links = [...D().querySelectorAll("[role=log] a")];
    eq(links.length, 1, "one link in the thread");
    eq([links[0].getAttribute("href"), squash(links[0].textContent)], ["tel:14416", "14416"]);
    const p = links[0].closest("[data-ask-line]");
    eq(squash(p.textContent), C.endingDistress, "the paragraph is the distress line, word for word");
    assert(classes(links[0]).includes("underline") && classes(links[0]).includes("focus-visible:ring-2"), links[0].className);
    eq(fnCalls().length, 0, "no request");
  });
}

await step("(polish) item 4: an ordinary reply that holds numbers has no link", async () => {
  mount();
  await opened();
  await say("percentage aur profit loss ke 30 sawal, 15 min", () => D().querySelector("[data-ask-summary]"));
  assert(lastLines().some((l) => /\d/.test(l)), JSON.stringify(lastLines()));
  // The line under the box is the window's one standing link (contract, decision 110); no reply makes another.
  eq(D().querySelectorAll("[role=log] a").length, 0, "no link in the thread");
  eq([...D().querySelectorAll("a")].map((a) => a.getAttribute("href")), [T.ASK_POLICY_HREF], "no link anywhere in the window but the line under the box");
});

await step("(polish) item 9: once a subject is ticked, 'Practise …' sticks to the bottom of the thread's scrolling area (jsdom has no layout: the sticky classes are pinned, the place is checked on a screenshot); a second tick changes its words; unticking all removes it; tapping it sends exactly what is ticked, once", async () => {
  mount();
  await opened();
  await say("10 sawal 15 min", () => question() === C.askTopics);
  const boxes = [...D().querySelectorAll("[data-ask-answers] input[type=checkbox]")];
  assert(boxes.length >= 3, "subjects to tick");
  const sendTicked = () => D().querySelector("[data-ask-ticked-send] button");
  assert(!sendTicked(), "nothing ticked: no button");
  ui.click(boxes[0]);
  await ui.waitFor(() => sendTicked(), { timeout: WAIT, label: "the button after the first tick" });
  const wrap = D().querySelector("[data-ask-ticked-send]");
  for (const c of ["sticky", "bottom-0", "bg-background", "pt-2", "pb-2"]) assert(classes(wrap).includes(c), `"${c}": ${wrap.className}`);
  const area = scroller();
  assert(area && classes(area).includes("overflow-y-auto") && area.contains(wrap), "inside the thread's scrolling area");
  // (integration, from the screenshot) A browser keeps a sticky element out of its scroll container's padding:
  // with bottom padding on the scrolling area the button stopped 16 px short of its edge and the answers
  // showed through under it. The space under the thread is an ::after block of the area.
  assert(!classes(area).some((c) => /^(p|py|pb)-/.test(c)), `no bottom padding on the scrolling area itself: ${area.className}`);
  for (const c of ["after:block", "after:h-4", "after:content-['']"]) assert(classes(area).includes(c), `"${c}": ${area.className}`);
  for (let p = wrap.parentElement; p && p !== area; p = p.parentElement) assert(!/(^|\s)overflow-/.test(p.className), `nothing between clips it: ${p.className}`);
  assert(before(wrap.parentElement.querySelector("ul"), wrap), "in its own place under the list, never over its last answer");
  eq(accessibleName(sendTicked()), C.answersTicked(1));
  ui.click(boxes[1]);
  await ui.waitFor(() => sendTicked() && accessibleName(sendTicked()) === C.answersTicked(2), { timeout: WAIT, label: "Practise these 2" });
  ui.click(boxes[0]);
  ui.click(boxes[1]);
  await ui.waitFor(() => !sendTicked(), { timeout: WAIT, label: "gone when nothing is ticked" });
  ui.click(boxes[2]);
  ui.click(boxes[0]);
  await ui.waitFor(() => sendTicked() && accessibleName(sendTicked()) === C.answersTicked(2), { timeout: WAIT, label: "two ticked again" });
  const names = [boxes[0], boxes[2]].map((b) => squash(b.closest("label").textContent));
  const n = bubbles().length;
  ui.click(sendTicked());
  await ui.waitFor(() => idle() && question() !== C.askTopics, { timeout: WAIT, label: "sent" });
  eq(bubbles().slice(n), [names.join(", ")], "exactly what is ticked, once");
});

// ═══ [18] (review 2b) a hostile second pass over items 1, 2, 4, 5 and 9 ══════
section("[18] (review 2b) the copy of the box in every state, the extras never twice or stale, the one link, the controls in the log");

/** Every text node holding `token` sits inside a Clarity mask. */
function allMasked(token) {
  const walker = document.createTreeWalker(document.body, window.NodeFilter.SHOW_TEXT);
  const out = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.nodeValue.includes(token)) out.push(!!n.parentElement?.closest("[data-clarity-mask]"));
  return out;
}

await step("(review 2b) item 1: the copy is always what the box holds — a 350-character paste (both keep the first 300), a trailing new line (kept, then the space), empty after Send — and never outside the mask", async () => {
  mount();
  await opened();
  const long = `zqxw ${"a".repeat(345)}`;
  ui.type(box(), long);
  await ui.waitFor(() => box().value.length === C.BOX_MAX_CHARS, { timeout: WAIT, label: "cut to 300" });
  eq([box().value, mirror().textContent], [long.slice(0, C.BOX_MAX_CHARS), `${long.slice(0, C.BOX_MAX_CHARS)} `], "the paste: the box and its copy alike");
  assert(allMasked("zqxw").length > 0 && allMasked("zqxw").every(Boolean), `typed text outside the mask: ${JSON.stringify(allMasked("zqxw"))}`);
  ui.type(box(), "zqxw 15 min\n");
  eq(mirror().textContent, "zqxw 15 min\n ", "a trailing new line: the copy has its empty last line");
  ui.type(box(), "");
  eq(mirror().textContent, " ", "erased: one row");
  await withExamples();
  ui.type(box(), "percentage ke 5 sawal\n10 min");
  ui.press("Enter", box());
  await ui.waitFor(() => idle() && D().querySelector("[data-ask-summary]"), { timeout: WAIT, label: "the reply" });
  eq([box().value, mirror().textContent], ["", " "], "after Send the copy is empty too");
  eq(allMasked("percentage ke 5 sawal").filter((m) => !m).length, 0, "the sent message: masked in the thread");
});

await step("(review 2b) item 1: a message the window closed on comes back into the box AND its copy, alike", async () => {
  mount({ open: false });
  await ui.waitFor(() => document.querySelector("[data-host-open]"), { timeout: WAIT });
  const held = client.hold("custom_test_tree");
  ui.click(document.querySelector("[data-host-open]"));
  await opened();
  const typed = "zqxw percentage ke\n5 sawal 10 min";
  ui.type(box(), typed);
  ui.press("Enter", box());
  await ui.waitFor(() => dText().includes(C.readingNow), { timeout: WAIT, label: "reading" });
  await escape();
  await ui.waitFor(() => !D(), { timeout: WAIT });
  held.release();
  ui.click(document.querySelector("[data-host-open]"));
  await opened();
  await ui.waitFor(() => box().value === typed, { timeout: WAIT, label: "back in the box" });
  eq(mirror().textContent, `${typed} `, "the copy holds what came back");
  assert(allMasked("zqxw").every(Boolean), "masked");
});

await step("(review 2b) item 2: while a message is read no extra answer is drawn (nothing to tap); then only the newest reply carries extras, each drawn once, never among the answers", async () => {
  mount();
  await opened();
  await say("percentage ke 20 sawal", () => question() === C.askTime && extrasEls().length === 1);
  const extraLabel = squash(extrasEls()[0].textContent);
  // The next message waits on the counts under its filter (a fetch of its own): held, so it is read slowly.
  const held = client.hold("custom_test_tree");
  ui.type(box(), "sirf pyq");
  ui.press("Enter", box());
  await ui.waitFor(() => dText().includes(C.readingNow), { timeout: WAIT, label: "reading" });
  await sleep(200);
  const reading = !idle();
  eq([reading, extrasEls().length, answerEls().length], [true, 0, 0], "nothing to tap while it is read");
  held.release();
  await ui.waitFor(() => idle(), { timeout: WAIT, label: "read" });
  const all = [...D().querySelectorAll("[data-ask-extras]")];
  assert(all.length <= 1, `extras drawn ${all.length} times`);
  for (const x of all) assert(lastReply().contains(x), "extras only under the newest reply");
  for (const b of extrasEls()) assert(!answerEls().filter((a) => !a.closest("[data-ask-extras]")).some((a) => squash(a.textContent) === squash(b.textContent)), `drawn twice: ${squash(b.textContent)}`);
  assert(!replies().slice(0, -1).some((r) => r.querySelector("[data-ask-extras]")), "no past reply has extras");
  void extraLabel;
});

await step("(review 2b) item 2: no exam settled — the message kept, the exam tapped: 'Use Practice mode' under the newest reply only; after close / open the same, once", async () => {
  mount({ category: null });
  await opened();
  await say("explain question 4 of yesterday's test", () => replies().length >= 2 && answers().includes("SSC MTS"));
  eq(extrasEls().length, 0, "nothing extra while the exam is asked");
  await tapAnd("SSC MTS", () => lastLines().includes(C.cannotDo.explanations));
  eq(extrasEls().map((b) => squash(b.textContent)), [C.answerPracticeMode]);
  assert(lastReply().contains(extrasEls()[0]), "under its reply");
  const check = () => {
    const all = [...D().querySelectorAll("[data-ask-extras]")];
    assert(all.length <= 1, `extras drawn ${all.length} times`);
    for (const x of all) assert(lastReply().contains(x), "only under the newest reply");
    const labels = extrasEls().map((b) => squash(b.textContent));
    eq(new Set(labels).size, labels.length, "no extra twice");
  };
  check();
  await escape();
  await ui.waitFor(() => !D(), { timeout: WAIT });
  ui.click(document.querySelector("[data-host-open]"));
  await opened();
  check();
});

await step("(review 2b) item 4: the distress line keeps its one link after later messages; no other line ever gets one", async () => {
  mount({ category: null });
  await opened();
  await say("jeena nahi chahta, 20 sawal", () => lastLines().length > 0);
  eq(lastLines(), [C.endingDistress]);
  const n = replies().length;
  await say("ssc mts percentage ke 5 sawal 10 min", () => replies().length > n);
  assert(lastLines().concat(bubbles()).some((l) => /\d/.test(l)), "later lines and messages hold digits");
  // The line under the box is a link of its own (contract, decision 110): it is not one of the thread's.
  eq([...D().querySelectorAll("a")].filter((a) => a.hasAttribute("data-ask-under")).map((a) => a.getAttribute("href")), [T.ASK_POLICY_HREF], "the line under the box, once");
  const links = [...D().querySelectorAll("a")].filter((a) => !a.hasAttribute("data-ask-under"));
  eq(links.map((a) => [a.getAttribute("href"), squash(a.textContent)]), [["tel:14416", "14416"]], "one link in the whole window besides the line under the box");
  eq(squash(links[0].closest("[data-ask-line]").textContent), C.endingDistress);
  eq(accessibleName(links[0]), C.HELPLINE_NUMBER, "the link is named by the number");
});

await step("(review 2b) the controls inside the log (the examples, an extra answer) are named, 44 px tall, and come in page order: the examples, the extra, the question's answers, the box, Send", async () => {
  mount();
  await opened();
  await withExamples();
  await say("percentage ke 20 sawal", () => question() === C.askTime && extrasEls().length === 1);
  const log = D().querySelector("[role=log]");
  const inLog = [...log.querySelectorAll("button, a[href], input, textarea")];
  assert(inLog.length >= 4, "the three examples and the extra");
  for (const el of inLog) {
    assert(accessibleName(el).length > 0, `no name: ${el.outerHTML.slice(0, 120)}`);
    if (el.tagName === "BUTTON") assert(classes(el).includes("min-h-11"), `under 44 px: ${el.className}`);
    assert(el.getAttribute("tabindex") !== "-1" && !el.disabled, "reachable by Tab");
  }
  const tabbable = [...D().querySelectorAll("button, textarea, input, a[href]")].filter((el) => !el.disabled && el.getAttribute("tabindex") !== "-1");
  const at = (el) => tabbable.indexOf(el);
  const example = log.querySelector("[data-ask-examples] button");
  const extra = extrasEls()[0];
  const answer = D().querySelector("[data-ask-answers] button");
  assert(at(example) >= 0 && at(example) < at(extra) && at(extra) < at(answer) && at(answer) < at(box()) && at(box()) + 1 === at(sendButton()), `order: ${[example, extra, answer, box(), sendButton()].map(at).join(", ")}`);
});

await step("(review 2b) item 9: the ticked button belongs to the list it sends — inside the list's own box (its sticky edge), after the last answer, before the note and the links; 44 px, named by the copy", async () => {
  mount();
  await opened();
  await say("10 sawal 15 min", () => question() === C.askTopics);
  const boxes = [...D().querySelectorAll("[data-ask-answers] input[type=checkbox]")];
  ui.click(boxes.at(-1));
  await ui.waitFor(() => D().querySelector("[data-ask-ticked-send] button"), { timeout: WAIT, label: "the button" });
  const wrap = D().querySelector("[data-ask-ticked-send]");
  const list = wrap.parentElement.querySelector("ul");
  assert(list && wrap.parentElement.contains(list), "the list and the button share the box the button sticks within");
  const items = [...list.querySelectorAll("li")];
  assert(before(items.at(-1), wrap), "after the last answer: it never stands over it in its own place");
  const btn = wrap.querySelector("button");
  assert(classes(btn).includes("min-h-11"), btn.className);
  eq(accessibleName(btn), C.answersTicked(1));
  const tail = D().querySelector("[data-ask-answers]").lastElementChild;
  if (tail !== wrap.parentElement) assert(before(wrap, tail), "before what follows the list");
});

// ═══ [19] (final review) what a screen reader hears ═════════════════════════
section("[19] (final review) the summary and the question's note are said in the log");

// The card and the question's note are drawn under the thread, outside the live region, and a complete
// request's reply had no words of its own: a blind student heard their message, then nothing.
const saidCopies = (attr) => [...(D()?.querySelectorAll(`[role=log] [${attr}]`) ?? [])];
const cardLine = () => squash(D()?.querySelector("[data-ask-summary] p")?.textContent) || null;
function saysCard(label) {
  const card = cardLine();
  assert(card, `${label}: the card is on screen`);
  const copies = saidCopies("data-ask-summary-said");
  eq(copies.length, 1, `${label}: the card's line said once in the log`);
  assert(lastReply().contains(copies[0]), `${label}: in the newest reply`);
  eq(squash(copies[0].textContent), card, `${label}: the card's own line`);
  assert(classes(copies[0]).includes("sr-only"), `${label}: heard, not seen: ${copies[0].className}`);
  // jsdom has no layout: the class is pinned, the effect (no overflow of the panel) on the w1-kb-summary shot.
  assert(classes(lastReply()).includes("relative"), `${label}: the reply holds its absolutely placed copy: ${lastReply().className}`);
  assert(squash(lastReply().textContent).includes(card), `${label}: the newest reply's text holds the card's line`);
}

await step("(final) a screen reader hears that the test is ready: the newest reply in the log says the card's line — a complete message, the last answer tapped, an extra answer tapped beside the card — and no reply says it after Undo, while a message is read, or once a question is open", async () => {
  mount();
  await opened();
  await withExamples();
  // A message that opens a question: nothing about a card in the log.
  await say("percentage ke 20 sawal", () => question() === C.askTime && !D().querySelector("[data-ask-summary]"));
  eq(saidCopies("data-ask-summary-said").length, 0, "a question open: no card, nothing said of one");
  // The last answer tapped.
  const time = answers().find((a) => / · like the real exam$/.test(a));
  assert(time, JSON.stringify(answers()));
  await tapAnd(time, () => D().querySelector("[data-ask-summary]"));
  saysCard("the last answer tapped");
  // Undo: the question again, nothing left behind in an older reply.
  await tapAnd(C.linkAgain, () => question() === C.askTime && !D().querySelector("[data-ask-summary]"));
  eq(saidCopies("data-ask-summary-said").length, 0, "after Undo: nothing said of a card");
  await tapAnd(time, () => D().querySelector("[data-ask-summary]"));
  saysCard("tapped again");
  // While a message is read, no reply holds it.
  const held = client.hold("custom_test_tree");
  ui.type(box(), "sirf pyq");
  ui.press("Enter", box());
  await ui.waitFor(() => dText().includes(C.readingNow), { timeout: WAIT, label: "reading" });
  eq(saidCopies("data-ask-summary-said").length, 0, "while a message is read: nothing said of a card");
  held.release();
  await ui.waitFor(() => idle(), { timeout: WAIT, label: "read" });
  ui.unmount();
  // A complete first message, then an extra answer tapped beside the card: the card stays, a new reply says
  // it, the older one no more.
  mount();
  await opened();
  await say("percentage aur profit loss ke 30 sawal, 15 min", () => D().querySelector("[data-ask-summary]") && extrasEls().length > 0);
  eq(cardLine(), C.summaryLine({ exam: "SSC MTS", topics: "Percentage, Profit and Loss", questions: 13, minutes: 15 }));
  saysCard("a complete message");
  const n = replies().length;
  await tapAnd(squash(extrasEls()[0].textContent), () => replies().length > n && D().querySelector("[data-ask-summary]"));
  saysCard("the extra answer tapped beside the card");
});

await step("(final) a screen reader hears the question's note: the newest reply in the log says it after the question, while the note is on screen; gone with the question", async () => {
  mount();
  await opened();
  await say("percentage ke saare sawal 10 min", () => D().querySelector("[data-ask-summary]"));
  await say("30", () => question() === C.askUnit(30));
  const note = squash(D().querySelector("[data-ask-answers] > p")?.textContent);
  assert(note && /has only \d+ questions/.test(note), `the note on screen: ${note} | ${dText().slice(-300)}`);
  const copies = saidCopies("data-ask-note-said");
  eq(copies.length, 1, "the note said once in the log");
  assert(lastReply().contains(copies[0]), "in the newest reply");
  eq(squash(copies[0].textContent), note, "the note as the question shows it");
  assert(before(lastReply().querySelector("[data-ask-question]"), copies[0]), "after the question");
  assert(classes(copies[0]).includes("sr-only"), copies[0].className);
  await tapAnd(answers().find((a) => a === "30 min") ?? answers()[0], () => question() !== C.askUnit(30));
  eq(saidCopies("data-ask-note-said").length, 0, "the question answered: no note said");
});

// (final review, its hostile check) The same two rules when the thread began with "Which exam?": the opening
// drawn at the exam tap is the current exam's (its examples can be tapped), and the kept message's card is said.
await step("(final) no exam settled at first: once the exam is tapped its opening's examples can be tapped, and the card for the message typed before is said in the newest reply", async () => {
  mount({ category: null });
  await opened();
  eq(question(), C.askExam);
  const n = replies().length;
  await say("percentage ke 5 sawal 10 min", () => replies().length > n && answers().includes("SSC MTS"), "Which exam? again, the message kept");
  assert(!D().querySelector("[data-ask-examples]"), "no examples before an exam");
  await tapAnd("SSC MTS", () => D().querySelector("[data-ask-summary]"), "the exam tapped, the kept message read");
  await ui.waitFor(() => D().querySelector("[data-ask-opening] [data-ask-examples] button"), { timeout: WAIT, label: "the SSC MTS opening's examples" });
  eq(D().querySelectorAll("[data-ask-examples] button").length, 3, "the three examples, once");
  assert(!D().querySelector("[data-ask-examples] button[aria-disabled]"), "ready to tap");
  saysCard("the exam tapped, the message typed before read");
});

// ═══ [15] the checks bite ═══════════════════════════════════════════════════
const MUTANTS = [
  { name: "focus goes to the box (Radix's own first focus)", file: "AskWindow.tsx", find: "e.preventDefault();\n                        titleRef.current?.focus({ preventScroll: true });", replace: "", steps: ["focus goes to the title"] },
  { name: "Escape and Close call onClose twice", file: "AskWindow.tsx", find: "if (!next) onClose();", replace: "if (!next) { onClose(); onClose(); }", steps: ["Escape calls onClose", "Close (a 44 px"] },
  { name: "the keyboard rule never fires", file: "AskWindow.tsx", find: "vv.height < screen * KEYBOARD_SHARE", replace: "vv.height < 0", steps: ["the panel follows"] },
  { name: "no Clarity mask on the thread", file: "AskThread.tsx", find: 'data-clarity-mask="true"', replace: "", steps: ["polite log"] },
  { name: "the thread is not a live region", file: "AskThread.tsx", find: 'aria-live="polite"', replace: "", steps: ["polite log"] },
  { name: "the line under the box always marked 'AI reading on'", file: "AskBox.tsx", find: "data-ask-under={under}", replace: 'data-ask-under="ai"', steps: ["the switch Off", "the line under the box: one link"] },
  { name: "the privacy link opens in this tab (the thread and what is typed would be lost)", file: "AskBox.tsx", find: 'target="_blank"', replace: "", steps: ["the line under the box: one link"], fails: "the line under the box: one link" },
  { name: "the new tab can reach this one (no rel)", file: "AskBox.tsx", find: 'rel="noopener noreferrer"', replace: "", steps: ["the line under the box: one link"], fails: "the line under the box: one link" },
  { name: "the line leads to the top of the privacy page, not to its part on this window", file: "AskBox.tsx", find: "href={ASK_POLICY_HREF}", replace: 'href="/privacy-policy"', steps: ["the line under the box: one link"], fails: "the line under the box: one link" },
  { name: "the line under the box is too small to tap", file: "AskBox.tsx", find: 'className="mt-1 flex min-h-11 w-full', replace: 'className="mt-1 flex w-full', steps: ["the line under the box: one link"], fails: "the line under the box: one link" },
  { name: "Enter does not send", file: "AskBox.tsx", find: 'if (e.key !== "Enter"', replace: 'if (e.key !== "Tab"', steps: ["example 1:", "example 3:"] },
  { name: "the hand-off pushes instead of replacing", file: "AskBody.tsx", find: 'ctRoutes.builder({ step: "setup", ask: true }), { replace: true }', replace: 'ctRoutes.builder({ step: "setup", ask: true }), { replace: false }', steps: ["See your test → writes"] },
  { name: "(loose ends, L-2) a reply per kept message read again (turn.ts)", file: "lib:turn.ts", find: "const run: HeldRun | null = rereads.length > 1 ?", replace: "const run: HeldRun | null = false ?", steps: ["(loose ends, L-2) three messages typed"], fails: "(loose ends, L-2) three messages typed" },
  { name: "the exam tap does not reach onCategory", file: "AskBody.tsx", find: "onExam: (category) => latest.current.onCategory(category),", replace: "onExam: () => undefined,", steps: ["example 6"] },
  { name: "the test so far shown under the card too", file: "AskBody.tsx", find: "!snap.view.summary && ", replace: "", steps: ["example 1:"] },
  { name: "the card never collapses", file: "AskSummary.tsx", find: "{!keyboard && (", replace: "{(true || keyboard) && (", steps: ["the panel follows"] },
  { name: "a tick sends at once", file: "AskAnswers.tsx", find: "onChange={() => toggle(i)}", replace: "onChange={() => onTap([offer])}", steps: ["tick two"] },
  // (review)
  { name: "(review) 'Which exam?' drawn alone (the intro item not drawn)", file: "AskThread.tsx", find: "return <AskIntro key={item.id} />;", replace: "return null;", steps: ["(review) no exam settled"] },
  { name: "(review) the opening repeats lines 2–4 after the intro", file: "AskOpening.tsx", find: "{intro && <IntroLines />}", replace: "<IntroLines />", steps: ["(review) no exam settled"] },
  { name: "(review) scrolled to the bottom of the answers", file: "AskBody.tsx", find: "if (Number.isFinite(at)) top = Math.max(0, Math.round(at));", replace: "void at;", steps: ["(review) the newest item"] },
  { name: "(review) the first open's 1.5 s timer never cleared", file: "AskBody.tsx", find: "if (wait.timer != null) clearTimeout(wait.timer);", replace: "void 0;", steps: ["(review) the first open's wait"] },
  { name: "(review) an erased message put back on every open", file: "AskBox.tsx", find: "if (!draft.text && unsent && draft.restored !== unsent) {", replace: "if (!draft.text && unsent) {", steps: ["(review) a message the window closed on"] },
  { name: "(review) no boundary: a body that does not load takes the hub down", file: "AskWindow.tsx", find: "return this.state.failed ? null : this.props.children;", replace: "return this.props.children;", steps: ["(review) the body does not load"] },
  { name: "(review) a part that failed is never tried again", file: "AskWindow.tsx", find: "        setFailed(null);\n    }, [open]);", replace: "    }, [open]);", steps: ["(review) the body does not load"] },
  // (polish list); `fails` names the step that must fail
  {
    name: "(polish) item 2: the extra answers drawn under the question's answers again",
    edits: [
      { file: "AskThread.tsx", find: '                            {more && (\n                                <div className="pt-1" data-ask-extras="">\n                                    <OneTap offers={more} onTap={onTap} />\n                                </div>\n                            )}\n', replace: "" },
      { file: "AskAnswers.tsx", find: "            {q?.note && <p className={`text-sm text-muted-foreground ${WRAP}`}>{q.note}</p>}\n", replace: "            {q?.note && <p className={`text-sm text-muted-foreground ${WRAP}`}>{q.note}</p>}\n            {view.extras.length > 0 && <OneTap offers={view.extras} onTap={onTap} />}\n" },
    ],
    steps: ["(polish) item 2: 'percentage ke 20 sawal'"],
    fails: "(polish) item 2: 'percentage ke 20 sawal'",
  },
  { name: "(polish) item 4: the helpline number is plain text", file: "AskThread.tsx", find: "const at = distress && text === endingDistress ? text.indexOf(HELPLINE_NUMBER) : -1;", replace: "const at = -1 as number;", steps: ["(polish) item 4: distress (Gemini off)"], fails: "(polish) item 4: distress (Gemini off)" },
  { name: "(polish) item 9: the ticked button does not stick", file: "AskAnswers.tsx", find: '<div className="sticky bottom-0 z-10 bg-background pb-2 pt-2" data-ask-ticked-send="">', replace: '<div className="pt-2" data-ask-ticked-send="">', steps: ["(polish) item 9:"], fails: "(polish) item 9:" },
  { name: "(integration) the scrolling area has bottom padding again (the sticky button stops short of the edge)", file: "AskBody.tsx", find: "overscroll-contain px-4 pt-4 after:block after:h-4 after:content-['']", replace: "overscroll-contain px-4 py-4", steps: ["(polish) item 9:"], fails: "(polish) item 9:" },
  { name: "(integration) the thread does not follow the keyboard", file: "AskBody.tsx", find: "}, [snap.thread, snap.view, snap.busy, snap.slow, keyboard, visibleHeight]);", replace: "}, [snap.thread, snap.view, snap.busy, snap.slow]);", steps: ["(integration) the keyboard opening, rising or closing"], fails: "(integration) the keyboard opening, rising or closing" },
  { name: "(integration) the thread follows the keyboard's first step only (not its rise)", file: "AskBody.tsx", find: "}, [snap.thread, snap.view, snap.busy, snap.slow, keyboard, visibleHeight]);", replace: "}, [snap.thread, snap.view, snap.busy, snap.slow, keyboard]);", steps: ["(integration) the keyboard opening, rising or closing"], fails: "(integration) the keyboard opening, rising or closing" },
  { name: "(integration) the panel slides to the visible height (the shared dialog's 200 ms)", file: "AskWindow.tsx", find: '"transition-none",', replace: '"",', steps: ["(integration) the keyboard opening, rising or closing"], fails: "(integration) the keyboard opening, rising or closing" },
  // (final review); each brings one defect back, `fails` names the step that must catch it
  { name: "(final) closing drops focus to the page (Radix's return to a trigger the window does not have)", file: "AskWindow.tsx", find: "const button = back?.isConnected && back !== document.body ? back : askButton();", replace: "const button = null as HTMLElement | null;", steps: ["(final) closing the window by Close"], fails: "(final) closing the window by Close" },
  { name: "(final) an opener that has left the page is still used", file: "AskWindow.tsx", find: "back?.isConnected && back !== document.body ? back : askButton()", replace: "back ? back : askButton()", steps: ["(final) closing a window nobody"], fails: "(final) closing a window nobody" },
  { name: "(final) the card's line is not said in the log", file: "AskThread.tsx", find: "{said && (", replace: "{false && said && (", steps: ["(final) a screen reader hears that the test is ready"], fails: "(final) a screen reader hears that the test is ready" },
  { name: "(final) every reply that had a card keeps saying it (Undo, a newer reply)", file: "AskThread.tsx", find: "const said = summary && summary.id === item.id ? summary.line : null;", replace: "const said = v.summary ?? null;", steps: ["(final) a screen reader hears that the test is ready"], fails: "(final) a screen reader hears that the test is ready" },
  { name: "(final) the question's note is not said in the log", file: "AskThread.tsx", find: "{noted && (", replace: "{false && noted && (", steps: ["(final) a screen reader hears the question's note"], fails: "(final) a screen reader hears the question's note" },
  { name: "(final) the hidden copy is placed against the panel (it overflows)", file: "AskThread.tsx", find: 'className="relative space-y-2 text-sm', replace: 'className="space-y-2 text-sm', steps: ["(final) a screen reader hears that the test is ready"], fails: "(final) a screen reader hears that the test is ready" },
  { name: "(final) a pinch zoom counts as the keyboard again", file: "AskWindow.tsx", find: "if ((vv.scale || 1) > ZOOMED_SCALE) return { wide, height: null, top: 0, keyboard: false };", replace: "", steps: ["(final) a pinch zoom"], fails: "(final) a pinch zoom" },
  { name: "(final) zoomed, the panel is still squeezed into the zoomed area", file: "AskWindow.tsx", find: "if ((vv.scale || 1) > ZOOMED_SCALE) return { wide, height: null, top: 0, keyboard: false };", replace: "if ((vv.scale || 1) > ZOOMED_SCALE) return { wide, height: Math.round(vv.height), top: Math.round(vv.offsetTop || 0), keyboard: false };", steps: ["(final) a pinch zoom"], fails: "(final) a pinch zoom" },
  { name: "(final) the box keeps its tall cap over the keyboard", file: "AskBox.tsx", find: 'const cap = keyboard ? "max-h-20" : "max-h-32";', replace: 'const cap = "max-h-32";', steps: ["(final) the keyboard open"], fails: "(final) the keyboard open" },
  { name: "(final) the box's copy keeps the tall cap (the copy and the box stop matching)", file: "AskBox.tsx", find: "className={`invisible ${cap} min-h-11", replace: "className={`invisible max-h-32 min-h-11", steps: ["(final) the keyboard open"], fails: "(final) the keyboard open" },
  { name: "(final) an earlier exam's examples can be tapped", file: "AskThread.tsx", find: "examples={item.exam.category === exam ? item.examples : null}", replace: "examples={item.examples}", steps: ["(final) the examples of an exam"], fails: "(final) the examples of an exam" },
  { name: "(final) the blocked box is disabled again (focus falls to the page)", file: "AskBox.tsx", find: "readOnly={blocked}", replace: "disabled={blocked}", steps: ["the daily test limit mid-chat"], fails: "the daily test limit mid-chat (test_limit): the line, and nothing to send" },
  { name: "(final) the blocked box looks off only through `disabled:` (no CSS once the attribute is gone)", file: "AskBox.tsx", find: "aria-disabled:opacity-60 ${BOX_WRAP}", replace: "disabled:opacity-60 ${BOX_WRAP}", steps: ["the daily test limit mid-chat"], fails: "the daily test limit mid-chat (test_limit): the line, and nothing to send" },
  { name: "(final) Safari's Enter that picks a word (keyCode 229) sends", file: "AskBox.tsx", find: "if (e.nativeEvent.keyCode === 229) return;", replace: "", steps: ["(final) Enter that picks a word"], fails: "(final) Enter that picks a word" },
  { name: "(final) Enter while composing (isComposing) sends", file: "AskBox.tsx", find: "if (e.nativeEvent.isComposing) return;", replace: "", steps: ["(final) Enter that picks a word"], fails: "(final) Enter that picks a word" },
  // (final review, its hostile check)
  { name: "(final) the button that opened the window wins over 'Open My tests'", file: "AskWindow.tsx", find: "const target = id ? document.getElementById(id) : null;", replace: "const target = id && !back ? document.getElementById(id) : null;", steps: ["(final) 'Open My tests' in a window opened by a button"], fails: "(final) 'Open My tests' in a window opened by a button" },
  { name: "(final) the opening drawn at the exam tap (after Which exam?) offers no examples", file: "AskThread.tsx", find: "examples={item.exam.category === exam ? item.examples : null}", replace: "examples={item.exam.category === exam && item.intro ? item.examples : null}", steps: ["(final) no exam settled at first"], fails: "(final) no exam settled at first" },
  // (final review, F-1) what the hub's My tests shows, through the window's myTests prop
  { name: "(final) a change of what My tests shows never reaches the session (the effect removed)", file: "AskBody.tsx", find: "session.setMyTests(props.myTests);", replace: "", steps: ["(final) what My tests shows changing"], fails: "(final) what My tests shows changing" },
  {
    name: "(final) what My tests shows never reaches the session (no start value, no effect)",
    edits: [
      { file: "AskBody.tsx", find: "myTests: props.myTests,", replace: "" },
      { file: "AskBody.tsx", find: "session.setMyTests(props.myTests);", replace: "" },
    ],
    steps: ["(final) a student with no saved test (myTests false)"],
    fails: "(final) a student with no saved test (myTests false)",
  },
];

if (!CHILD) {
  section("[15] the checks bite: each mutant must fail the steps it names");
  for (const m of MUTANTS) {
    await step(`mutant fails: ${m.name}`, () => {
      const r = spawnSync(process.execPath, [HERE], {
        env: { ...process.env, CT_ASK_SCREEN_MUTATE: JSON.stringify(m.edits ?? { file: m.file, find: m.find, replace: m.replace }), CT_ASK_SCREEN_ONLY: JSON.stringify(m.steps) },
        encoding: "utf8",
        timeout: 600000,
      });
      const lastLine = (r.stdout || "").trim().split("\n").pop() || "";
      assert(r.status === 1, `the steps passed with the mutant (${lastLine}) ${r.stderr?.slice(0, 400) ?? ""}`);
      assert(/^\d+ passed, [1-9]\d* failed$/.test(lastLine), `it failed for another reason: ${lastLine} ${r.stderr?.slice(0, 400) ?? ""}`);
      if (m.fails) assert((r.stdout || "").includes(`FAILED: ${m.fails}`), `the named step did not fail: ${m.fails}`);
    });
  }
}

await world.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
