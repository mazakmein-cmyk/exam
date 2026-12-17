/**
 * ct-ask-hub.test.mjs — "Create custom test with AI" on the hub: the button,
 * the window's address, the guest's round trip (docs/custom-tests-ask.md 9.1,
 * 9.2, 9.3; plan 9.1 and the tests of plan 20). The REAL hub
 * (src/pages/CustomTests.tsx) in jsdom on the REAL SQL world, the ask file
 * pasted; the window itself (@/components/ctAsk/AskWindow, another builder's)
 * is a small stand-in that shows its props (open, category, limits, whether
 * the entry is marked), counts its mounts and offers buttons for onClose,
 * onCategory and onLogin.
 *
 *   [1] who sees it   hidden with no "ask" part (the ask file not pasted), in
 *                     mode off, for a creator and before the settings are read;
 *                     shown in mode on for a student and for a guest, under
 *                     Build a test and above the ready-made tests, with its
 *                     line; testers only: a tester sees it when ct_ask_status
 *                     answers (not before), another student never, nobody
 *                     when the call fails, a guest never and without a call;
 *                     NO ct_ask_status call in mode on or off; drawn off at
 *                     the daily test limit (disabled, named by the amber line,
 *                     a tap goes nowhere); still shown on a page left open
 *                     after the admin switches Off, gone after the next
 *                     settings read; never the filled purple, beside a filled
 *                     and beside an outlined Build a test, same size as it;
 *                     with no button the block is byte for byte what the hub
 *                     drew before the slot existed
 *   [2] history       a tap pushes /custom-tests?ask=1 marked {ctAsk: true};
 *                     Back closes it on the hub and the window stays mounted
 *                     (one mount, open again shows the same window); a second
 *                     tap while open does nothing; Close on a marked entry
 *                     goes back one, on an unmarked one replaces; ?ask=1 by a
 *                     link: allowed → the plain hub, then ?ask=1 marked on top,
 *                     never open on the unmarked entry; not allowed (off, not a
 *                     tester, a creator, the test limit, a failed settings
 *                     read, a failed status call, a guest) → replaced with
 *                     /custom-tests; it waits for ct_ask_status before it
 *                     decides and never flashes open; a reload with the window
 *                     open opens it again (and not when no longer allowed)
 *   [3] the guest     a guest's tap: the note and /student-auth?returnTo=
 *                     /custom-tests (never ?ask=1); signed in and back on the
 *                     hub → the window opens as a tap would, the note gone;
 *                     Back closes it, Back again is the login page, the login
 *                     page's forward does not reopen it; a 14-minute note
 *                     opens, a 16-minute note does not (15 minutes); a note
 *                     with the visitor still signed out does nothing; every
 *                     visit removes the note, also in mode off; the window's
 *                     "login" link leaves the note and the plain return link
 *   [4] the window's props  limits are the hub's; category is the hub's exam
 *                     when said (null when not); the window's exam tap is the
 *                     hub's own choice (ct-hub-cat and the StartFast chip
 *                     follow); a creator and a guest get no window
 *   [5] requests      a student's and a guest's hub ask exactly what they ask
 *                     with no "ask" part, in mode on and off; testers mode adds
 *                     one call, ct_ask_status
 *   [6] the source    every word on the button from copy.ts; no tint class
 *                     that makes no CSS, no font-mono, a 44 px target
 *   [7] the checks bite  each mutation in MUTANTS (CT_MUTATE, as in
 *                     custom-tests-logic) runs the cases it names in a child
 *                     that must FAIL
 *   [8] (review)      a hostile second pass on races and history: Close twice
 *                     before the Back lands ends on the hub (one Back per
 *                     entry); Back and Forward repeated, and Close after a
 *                     Forward onto the same entry still goes back one; under
 *                     React.StrictMode a link and the note each push one
 *                     marked entry; signed out with the window open → closed
 *                     on the plain hub, no login, no note; the note then a
 *                     creator → nothing; a reload with the window open waits
 *                     for the settings, the bank and the list in turn; testers
 *                     mode asks no status for a creator or a guest; a failed
 *                     status re-read keeps a tester's button and window
 *   [9] (final)       the REAL window on the real hub (a second bundle, the
 *                     function scripted through world.functions.handle):
 *                     Close and Escape put focus back on the AI button that
 *                     opened the window, also when it was opened by the
 *                     address; "same test again" with saved tests offers
 *                     "Open My tests", which lands on the heading; with none,
 *                     "You have no earlier tests saved yet." and no link; with
 *                     the list unread, today's line and no link; the window's
 *                     "Log in" after a 401 ends this phone's session first
 *                     (scope local), then the note and the login page, once
 *                     for two taps, and still goes there when the sign-out
 *                     fails or never answers. The [6] step on larger text pins
 *                     the AI button's classes; its widths are on the w2-hub*
 *                     screenshots (ct-preview.local)
 *
 * CT_MUTATE: a JSON list of {"file": "src/pages/CustomTests.tsx", "find":
 * "...", "replace": "..."} applied in memory (CustomTests.tsx, HubStartBlock.tsx,
 * AskButton.tsx, or AskWindow.tsx for [9]); CT_ASK_HUB_ONLY: a regex of the case names to run.
 * Harness: helpers/customTestsWorld.mjs + helpers/customTestsScreen.mjs. Prints
 * SKIP and exits 0 without PGlite, jsdom or esbuild. Exits 1 on any failure;
 * the last line is "N passed, M failed".
 * Run: node src/__tests__/ct-ask-hub.test.mjs
 */

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bundleScreens, mountScreen } from "./helpers/customTestsScreen.mjs";
import { createWorld, fnJson } from "./helpers/customTestsWorld.mjs";

const SELF = fileURLToPath(import.meta.url);
const ROOT = resolve(dirname(SELF), "../..");
const CHILD = !!process.env.CT_ASK_HUB_CHILD;
const MUTATIONS = process.env.CT_MUTATE ? JSON.parse(process.env.CT_MUTATE) : [];
const ONLY = process.env.CT_ASK_HUB_ONLY ? new RegExp(process.env.CT_ASK_HUB_ONLY) : null;

/** CRLF on a Windows checkout: normalise before matching. */
const source = (file) => readFileSync(resolve(ROOT, file), "utf8").replace(/\r\n/g, "\n");

// ─── The files a mutation may touch, and how each reaches the bundle ────────
const HUB = "src/pages/CustomTests.tsx";
const BLOCK = "src/components/customTests/hub/HubStartBlock.tsx";
const BUTTON = "src/components/ctAsk/AskButton.tsx";
const WINDOW = "src/components/ctAsk/AskWindow.tsx";
const MUTABLE = {
  [HUB]: { entry: "Hub" },
  [BLOCK]: { stub: "@/components/customTests/hub/HubStartBlock" },
  [BUTTON]: { stub: "@/components/ctAsk/AskButton" },
  // (final review) The real window, in [9] only (the other cases have the stand-in).
  [WINDOW]: { real: "@/components/ctAsk/AskWindow" },
};
function mutated(file) {
  let text = source(file);
  for (const m of MUTATIONS.filter((x) => x.file === file)) {
    if (!text.includes(m.find)) throw new Error(`CT_MUTATE: "${m.find}" is not in ${file}`);
    text = text.split(m.find).join(m.replace);
  }
  return text;
}
for (const m of MUTATIONS) if (!MUTABLE[m.file]) throw new Error(`CT_MUTATE: ${m.file} cannot be mutated here`);

// ─── The window's stand-in ──────────────────────────────────────────────────
/**
 * Shows its props and counts its mounts; every render is logged with the
 * entry it saw, so a test can say "never open on an unmarked entry". Its
 * buttons are always there (open or not), so Close can be pressed on an entry
 * the hub has not decided yet.
 */
const ASK_WINDOW_STUB = `
import * as React from "react";
import { useLocation } from "react-router-dom";
export type AskWindowProps = Record<string, unknown>;
export default function AskWindow(p: any) {
  const loc = useLocation();
  const marked = (loc.state as any)?.ctAsk === true;
  const g = globalThis as any;
  (g.__askRenders ??= []).push({ open: p.open, search: loc.search, marked });
  React.useEffect(() => {
    g.__askMounts = (g.__askMounts ?? 0) + 1;
    return () => { g.__askUnmounts = (g.__askUnmounts ?? 0) + 1; };
  }, []);
  const cats = (p.bank?.groups ?? []).flatMap((gr: any) => gr.categories);
  return (
    <div data-ask-window={p.open ? "open" : "closed"} data-category={p.category ?? ""} data-limits={JSON.stringify(p.limits)} data-marked={marked ? "1" : "0"}>
      <button type="button" data-ask-stub="close" onClick={p.onClose}>Stub close</button>
      <button type="button" data-ask-stub="close2" onClick={() => { p.onClose(); p.onClose(); }}>Stub close twice</button>
      <button type="button" data-ask-stub="login" onClick={p.onLogin}>Stub login</button>
      {cats.map((c: any) => <button key={c.key} type="button" data-ask-stub="exam" data-key={c.key} onClick={() => p.onCategory(c.key)}>{"Stub exam " + c.name}</button>)}
    </div>
  );
}`;

/** A reload of an entry the hub pushed: the hub, then ?ask=1 marked on top, in a fresh page. */
const RELOAD = `
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
export default function Reload() {
  const navigate = useNavigate();
  useEffect(() => {
    navigate("/custom-tests", { replace: true });
    navigate("/custom-tests?ask=1", { state: { ctAsk: true } });
  }, [navigate]);
  return null;
}`;

/** (review) The hub under React.StrictMode: every effect runs, is cleaned up and runs again on mount. */
const STRICT_HUB = `
import { StrictMode } from "react";
import Hub from "@/pages/CustomTests";
export default function StrictHub() {
  return <StrictMode><Hub /></StrictMode>;
}`;

const stubs = { "@/components/ctAsk/AskWindow": ASK_WINDOW_STUB };
const entries = {
  Hub: HUB,
  StrictHub: { code: STRICT_HUB },
  Reload: { code: RELOAD },
  Copy: "src/lib/customTests/ask/copy.ts#*",
  AskTypes: "src/lib/customTests/ask/types.ts#*",
};
for (const [file, how] of Object.entries(MUTABLE)) {
  if (!MUTATIONS.some((m) => m.file === file)) continue;
  if (how.entry) entries[how.entry] = { code: mutated(file) };
  else if (how.stub) stubs[how.stub] = mutated(file);
}
// The StrictMode wrapper imports the page by its specifier: a mutation of the page reaches it too.
if (MUTATIONS.some((m) => m.file === HUB)) stubs["@/pages/CustomTests"] = mutated(HUB);

let bundle;
try {
  bundle = await bundleScreens({ name: CHILD ? `ct-ask-hub-child-${process.pid}` : "ct-ask-hub", entries, stubs });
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
  if (ONLY && !ONLY.test(name)) return;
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
    ui?.unmount();
    ui = null;
  }
}
const assert = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };
const eq = (a, b, m) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m || "mismatch"}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
};

const { ctRoutes } = bundle;
const C = bundle.entries.Copy;
const T = bundle.entries.AskTypes;
const MTS = world.ids.categories.mts;
const CGL = world.ids.categories.cgl;
const HUB_ROUTES = { "/custom-tests": "Hub", "/reload": "Reload" };
const NOTE = T.ASK_OPEN_NOTE_KEY;
const MIN = 60_000;
const SLOW = { timeout: 10000 };

// Constants the cases spell out, held against the library's own.
assert(C.buttonLabel === "Create custom test with AI", "copy.ts buttonLabel is the owner's words");
assert(T.ASK_OPEN_NOTE_MAX_MS === 15 * MIN, "the note lives 15 minutes");
assert(NOTE === "ct-ask-open" && T.ASK_URL_PARAM === "ask" && T.ASK_ROUTER_STATE_KEY === "ctAsk", "the note, the flag and the mark");

function resetStub() {
  globalThis.__askRenders = [];
  globalThis.__askMounts = 0;
  globalThis.__askUnmounts = 0;
}
function mountHub(user, opts = {}) {
  resetStub();
  const client = opts.client ?? world.supabase(user);
  ui = mountScreen(bundle, { supabase: client, url: opts.url ?? "/custom-tests", routes: opts.routes ?? HUB_ROUTES, width: opts.width ?? 360, storage: opts.storage });
  return { ui, client };
}
const ready = () => ui.waitFor(() => ui.text().includes("Start a new test"), { label: "the start block", timeout: 10000 });
const linkNamed = (name) => ui.getAllByRole("link").find((a) => (name instanceof RegExp ? name.test(a.textContent) : a.textContent.includes(name)));
/** The ready-made tests have landed (a student: the subject rows too), and a moment more for late calls. */
async function settled(student = true) {
  await ready();
  await ui.waitFor(() => linkNamed("Quick 10") || ui.queryByRole("button", { name: /Quick 10/ }), { label: "Quick 10", ...SLOW });
  if (student) await ui.waitFor(() => ui.text().includes("Numerical and Mathematical Ability"), { label: "the subject rows", ...SLOW });
  await ui.sleep(400);
}
const askButton = () => ui.queryByRole("button", { name: C.buttonLabel });
const before = (a, b) => !!(a.compareDocumentPosition(b) & 4); // b follows a
const win = () => ui.document.querySelector("[data-ask-window]");
const isOpen = () => win()?.getAttribute("data-ask-window") === "open";
const marked = () => win()?.getAttribute("data-marked") === "1";
const stubButton = (kind, key) => ui.document.querySelector(`[data-ask-stub="${kind}"]${key ? `[data-key="${key}"]` : ""}`);
const renders = () => globalThis.__askRenders ?? [];
const statusCalls = (client) => client.calls.filter((c) => c.name === "ct_ask_status");
const back = () => ui.navigate(-1);
const session = () => ui.window.sessionStorage;
const loginTo = (path) => `/student-auth?returnTo=${encodeURIComponent(path)}`;
/** A rendering of the window that was open on an entry the hub did not push. */
const flashed = () => renders().find((r) => r.open && !r.marked);
async function withAsk(patch, fn) {
  await world.setAsk(patch);
  try {
    await fn();
  } finally {
    await world.setAsk({ mode: "off" });
  }
}
async function withTesters(keys, fn) {
  for (const k of keys) await world.setAskTester(k, true);
  try {
    await withAsk({ mode: "testers" }, fn);
  } finally {
    for (const k of keys) await world.setAskTester(k, false);
  }
}
/** Today's test limit reached for studentA: one test built, a limit of 1. */
async function atTestLimit(fn) {
  const t = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 5, name: "Limit check" }) });
  assert(t.ok, `create: ${JSON.stringify(t)}`);
  await world.setSettings({ max_tests_per_day: 1 });
  try {
    await fn();
  } finally {
    await world.setSettings({ max_tests_per_day: 20 });
    await world.resetCustomTests();
  }
}
/** The world before the ask file was pasted (made on first use: it takes a while). */
let oldWorld = null;
async function firstFileWorld() {
  oldWorld ??= await createWorld({ firstFileOnly: true });
  return oldWorld;
}
/** Mount on a page that is not the hub, so the hub's visit comes second (sessionStorage is cleared on mount). */
async function mountElsewhere(user, opts = {}) {
  const out = mountHub(user, { ...opts, url: "/student-auth?returnTo=%2Fcustom-tests" });
  await ui.waitFor(() => ui.route()?.pattern === "/student-auth" && ui.location(), { label: "the first page" });
  return out;
}
const FILLED = "bg-[#6C3EF4]";
const classesOf = (el) => (el.getAttribute("class") ?? "").split(/\s+/);

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[1] who sees it");

await step("[1] hidden: no \"ask\" part (the ask file not pasted) — and no ct_ask_status call", async () => {
  const old = await firstFileWorld();
  resetStub();
  const client = old.supabase("studentA");
  ui = mountScreen(bundle, { supabase: client, url: "/custom-tests", routes: HUB_ROUTES, width: 360 });
  await settled();
  assert(!askButton(), "no button");
  assert(!ui.text().includes(C.buttonHint), "no line");
  eq(statusCalls(client).length, 0, "no status call");
});

await step("[1] hidden: mode off — and no ct_ask_status call", async () => {
  const { client } = mountHub("studentA");
  await settled();
  assert(!askButton(), "no button in mode off");
  eq(statusCalls(client).length, 0, "no status call in mode off");
});

await step("[1] shown: mode on, a student — under Build a test, above the ready-made tests, its line under it; no status call", async () => {
  await withAsk({ mode: "on" }, async () => {
    const { client } = mountHub("studentA");
    await settled();
    const ask = askButton();
    assert(ask, "the button");
    eq(ask.textContent.trim(), C.buttonLabel, "its words");
    assert(!ask.disabled, "on");
    const hint = ui.getByText(C.buttonHint);
    eq(hint.tagName, "P", "a line under it");
    assert((ask.getAttribute("aria-describedby") ?? "").split(" ").includes(hint.id), "the line describes the button");
    const build = linkNamed("Build a test");
    assert(before(build, ask) && before(ask, hint) && before(hint, linkNamed("Quick 10")), "Build a test → the button → its line → ready-made tests");
    eq(statusCalls(client).length, 0, "mode on asks no status");
  });
});

await step("[1] shown: mode on, a guest — the tap goes to log in (plain hub return), the note left", async () => {
  await withAsk({ mode: "on" }, async () => {
    const { client } = mountHub("guest");
    await settled(false);
    const ask = askButton();
    assert(ask, "a guest sees it");
    assert(linkNamed("Log in to build a test"), "beside the guest's own primary");
    const t0 = Date.now();
    ui.click(ask);
    await ui.waitFor(() => ui.route()?.pattern === "/student-auth", { label: "login" });
    eq(ui.location(), loginTo("/custom-tests"), "the return link is the plain hub");
    assert(!ui.location().includes("ask%3D1") && !ui.location().includes("ask=1"), "never ?ask=1 in the return link");
    const note = session().getItem(NOTE);
    assert(/^\d+$/.test(note ?? "") && Number(note) >= t0 && Number(note) <= Date.now(), `the note is the tap's time: ${note}`);
    eq(statusCalls(client).length, 0, "no status call for a guest");
  });
});

await step("[1] hidden: a creator (mode on) — the student-accounts screen, no button, no window", async () => {
  await withAsk({ mode: "on" }, async () => {
    const { client } = mountHub("creator");
    await ui.waitFor(() => ui.text().includes("Custom tests are for student accounts."), { label: "creator screen", ...SLOW });
    await ui.sleep(300);
    assert(!askButton(), "no button for a creator");
    assert(!win(), "no window for a creator");
    eq(statusCalls(client).length, 0, "no status call");
  });
});

await step("[1] hidden before the settings are read (mode on): the button comes with the read", async () => {
  await withAsk({ mode: "on" }, async () => {
    const client = world.supabase("studentA");
    const held = client.hold("from:app_settings");
    mountHub("studentA", { client });
    await ui.sleep(600);
    assert(!askButton(), "no button while the settings are unread");
    assert(!win(), "no window either");
    held.release();
    await settled();
    assert(askButton(), "the button once read");
  });
});

await step("[1] testers only: a tester sees it when ct_ask_status answers, not before — one call", async () => {
  await withTesters(["studentA"], async () => {
    const client = world.supabase("studentA");
    const held = client.hold("ct_ask_status");
    mountHub("studentA", { client });
    await settled();
    await ui.waitFor(() => statusCalls(client).length === 1, { label: "the status call" });
    assert(!askButton(), "not before the call answers");
    held.release();
    await ui.waitFor(() => askButton(), { label: "the button after the answer" });
    await ui.sleep(300);
    eq(statusCalls(client).length, 1, "asked once");
    eq(statusCalls(client)[0].data?.on_for_me, true, "the database said on_for_me");
  });
});

await step("[1] testers only: another student never sees it (the call answers on_for_me false)", async () => {
  await withTesters(["studentA"], async () => {
    const { client } = mountHub("studentB");
    await settled();
    await ui.waitFor(() => statusCalls(client).some((c) => c.data !== undefined), { label: "the call answered" });
    await ui.sleep(400);
    eq(statusCalls(client)[0].data?.on_for_me, false, "not on the list");
    assert(!askButton(), "no button");
  });
});

await step("[1] testers only: the call failing shows nothing, even to a tester", async () => {
  await withTesters(["studentA"], async () => {
    const client = world.supabase("studentA");
    client.failNext("ct_ask_status", undefined, 3);
    mountHub("studentA", { client });
    await settled();
    await ui.waitFor(() => statusCalls(client).length >= 1, { label: "the call" });
    await ui.sleep(400);
    assert(!askButton(), "a failed call is not on the list");
  });
});

await step("[1] testers only: a guest never sees it, and no call is made", async () => {
  await withTesters(["studentA"], async () => {
    const { client } = mountHub("guest");
    await settled(false);
    assert(!askButton(), "no button for a guest");
    eq(statusCalls(client).length, 0, "no status call for a guest");
  });
});

await step("[1] drawn off at the daily test limit: disabled, under the amber line, not purple, a tap goes nowhere", async () => {
  await withAsk({ mode: "on" }, async () => {
    await atTestLimit(async () => {
      mountHub("studentA");
      await ready();
      await ui.waitFor(() => ui.text().includes("the daily limit"), { label: "the amber line", ...SLOW });
      const ask = await ui.waitFor(() => askButton(), { label: "the button" });
      assert(ask.disabled, "drawn off");
      assert((ask.getAttribute("aria-describedby") ?? "").split(" ").includes("ct-hub-blocked"), "the amber line is the reason");
      assert(ui.getByRole("button", { name: "Build a test" }).disabled, "as Build a test is");
      assert(!classesOf(ask).includes(FILLED) && !classesOf(ask).includes("text-white"), "not purple");
      assert(classesOf(ask).includes("bg-muted"), "grey, as Build a test's off");
      const at = ui.location();
      ui.click(ask);
      await ui.sleep(300);
      eq(ui.location(), at, "nothing happens");
      assert(!isOpen(), "no window");
    });
  });
});

await step("[1] still shown on a page left open after the admin switches Off; gone after the next settings read", async () => {
  await withAsk({ mode: "on" }, async () => {
    mountHub("studentA");
    await settled();
    assert(askButton(), "on at first");
    await world.setAsk({ mode: "off" });
    await ui.sleep(600);
    assert(askButton(), "a page left open keeps its last good read");
    await ui.queryClient.invalidateQueries({ queryKey: ["custom-tests", "gate"] });
    await ui.waitFor(() => !askButton(), { label: "gone after the next read", ...SLOW });
  });
});

await step("[1] beside a filled Build a test: never the filled purple, the same size", async () => {
  await withAsk({ mode: "on" }, async () => {
    mountHub("studentA");
    await settled();
    const build = linkNamed("Build a test");
    assert(classesOf(build).includes(FILLED) && classesOf(build).includes("text-white"), `Build a test is the filled one here: ${build.className}`);
    const ask = askButton();
    assert(!classesOf(ask).includes(FILLED) && !classesOf(ask).includes("text-white"), `the AI button is not filled: ${ask.className}`);
    for (const c of ["w-full", "rounded-xl", "text-base"]) assert(classesOf(ask).includes(c) && classesOf(build).includes(c), `same size: ${c}`);
    // The same 48 px on one line; either may grow to two lines with larger text ([6]).
    assert(classesOf(build).includes("min-h-12") && classesOf(ask).includes("min-h-12"), `same height: ${build.className} | ${ask.className}`);
  });
});

await step("[1] beside an outlined Build a test (Resume is the filled one): still never filled", async () => {
  await withAsk({ mode: "on" }, async () => {
    const t = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 5, name: "Outline check", timing: { kind: "total", seconds: 300 } }) });
    assert(t.ok, "create");
    await world.call("studentA", "custom_test_start", { p_test_id: t.id });
    try {
      mountHub("studentA");
      await settled();
      await ui.waitFor(() => ui.text().includes("CONTINUE"), { label: "Continue" });
      const build = linkNamed("Build a test");
      assert(!classesOf(build).includes(FILLED) && classesOf(build).includes("border-2"), `Build a test is outlined here: ${build.className}`);
      const ask = askButton();
      assert(ask, "the button");
      assert(!classesOf(ask).includes(FILLED) && !classesOf(ask).includes("text-white"), `still not filled: ${ask.className}`);
      for (const c of ["min-h-12", "w-full"]) assert(classesOf(ask).includes(c), `same size: ${c}`);
    } finally {
      await world.resetCustomTests();
    }
  });
});

await step("[1] no button: the start block is exactly what it was before the slot existed", async () => {
  const blockHtml = () =>
    ui.document
      .querySelector('section[aria-labelledby="ct-hub-heading"] > div')
      .outerHTML.replace(/\s(id|aria-controls|aria-labelledby|aria-describedby)="[^"]*:r[^"]*"/g, "");
  const old = await firstFileWorld();
  resetStub();
  ui = mountScreen(bundle, { supabase: old.supabase("studentA"), url: "/custom-tests", routes: HUB_ROUTES, width: 360 });
  await settled();
  const before = blockHtml();
  ui.unmount();
  mountHub("studentA");
  await settled();
  const now = blockHtml();
  eq(now, before, "mode off draws the block the old world draws");
  assert(!before.includes("data-ask-button"), "and it has no AI slot");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[2] history");

await step("[2] a tap pushes ?ask=1 marked; Back closes it on the hub; the window stays mounted", async () => {
  await withAsk({ mode: "on" }, async () => {
    mountHub("studentA");
    await settled();
    assert(win() && !isOpen(), "mounted, closed");
    eq(globalThis.__askMounts, 1, "one mount");
    ui.click(askButton());
    await ui.waitFor(() => isOpen(), { label: "open" });
    eq(ui.location(), "/custom-tests?ask=1", "the address");
    assert(marked(), "the entry carries {ctAsk: true}");
    back();
    await ui.waitFor(() => !isOpen(), { label: "Back closes it" });
    eq(ui.location(), "/custom-tests", "on the hub");
    ui.click(askButton());
    await ui.waitFor(() => isOpen(), { label: "open again" });
    eq(globalThis.__askMounts, 1, "the same window: never remounted (the thread lives in it)");
    eq(globalThis.__askUnmounts, 0, "never unmounted");
    assert(!flashed(), "never open on an unmarked entry");
  });
});

await step("[2] a second tap while the window is open does nothing (one entry, one Back)", async () => {
  await withAsk({ mode: "on" }, async () => {
    await mountElsewhere("studentA");
    ui.navigate("/custom-tests");
    await settled();
    ui.click(askButton());
    await ui.waitFor(() => isOpen(), { label: "open" });
    ui.click(askButton());
    await ui.sleep(300);
    eq(ui.location(), "/custom-tests?ask=1", "still the same address");
    back();
    await ui.waitFor(() => !isOpen(), { label: "one Back closes it" });
    eq(ui.location(), "/custom-tests", "the hub");
    back();
    await ui.waitFor(() => ui.route()?.pattern === "/student-auth", { label: "a second Back leaves the hub" });
  });
});

await step("[2] Close on a marked entry goes back one entry", async () => {
  await withAsk({ mode: "on" }, async () => {
    await mountElsewhere("studentA");
    ui.navigate("/custom-tests");
    await settled();
    ui.click(askButton());
    await ui.waitFor(() => isOpen(), { label: "open" });
    ui.click(stubButton("close"));
    await ui.waitFor(() => !isOpen(), { label: "closed" });
    eq(ui.location(), "/custom-tests", "on the hub");
    back();
    await ui.waitFor(() => ui.route()?.pattern === "/student-auth", { label: "the entry before the hub: no extra hub entry was left" });
  });
});

await step("[2] Close on an unmarked entry replaces the address with the plain hub", async () => {
  await withTesters(["studentA"], async () => {
    const client = world.supabase("studentA");
    const held = client.hold("ct_ask_status");
    mountHub("studentA", { client, url: "/custom-tests?ask=1" });
    await settled();
    assert(win() && !isOpen() && !marked(), "the window, closed, on the unmarked entry");
    ui.click(stubButton("close"));
    await ui.waitFor(() => ui.location() === "/custom-tests", { label: "replaced" });
    held.release();
    await ui.waitFor(() => askButton(), { label: "the button" });
    await ui.sleep(300);
    eq(ui.location(), "/custom-tests", "nothing reopens it");
    assert(!isOpen(), "closed");
    back();
    await ui.sleep(200);
    eq(ui.location(), "/custom-tests", "a replace: no entry behind it");
  });
});

await step("[2] ?ask=1 by a link, allowed: the plain hub, then ?ask=1 marked on top; never open unmarked; Back → the hub", async () => {
  await withAsk({ mode: "on" }, async () => {
    mountHub("studentA", { url: "/custom-tests?ask=1" });
    await ui.waitFor(() => isOpen(), { label: "open", ...SLOW });
    eq(ui.location(), "/custom-tests?ask=1", "the address");
    assert(marked(), "marked now");
    assert(!flashed(), `never open on the unmarked entry: ${JSON.stringify(renders().slice(0, 6))}`);
    back();
    await ui.waitFor(() => !isOpen(), { label: "Back closes it" });
    eq(ui.location(), "/custom-tests", "the plain hub under it");
    await ui.sleep(300);
    assert(!isOpen() && ui.location() === "/custom-tests", "and stays there");
  });
});

await step("[2] ?ask=1 waits for ct_ask_status (testers mode) before it decides, and never flashes open", async () => {
  await withTesters(["studentA"], async () => {
    const client = world.supabase("studentA");
    const held = client.hold("ct_ask_status");
    mountHub("studentA", { client, url: "/custom-tests?ask=1" });
    await settled();
    await ui.waitFor(() => statusCalls(client).length === 1, { label: "the status call" });
    eq(ui.location(), "/custom-tests?ask=1", "undecided: the address is left alone");
    assert(!renders().some((r) => r.open), "never open while undecided");
    held.release();
    await ui.waitFor(() => isOpen(), { label: "open once it answers" });
    assert(marked(), "on a marked entry");
    assert(!flashed(), "never open unmarked");
  });
});

/** A link to ?ask=1 the hub may not open: replaced with the plain hub, the window never open. */
async function linkRefused(user, opts = {}) {
  const { client } = mountHub(user, { url: "/custom-tests?ask=1", ...opts });
  await ui.waitFor(() => ui.location() === "/custom-tests", { label: "replaced with /custom-tests", ...SLOW });
  await ui.sleep(400);
  eq(ui.location(), "/custom-tests", "and it stays");
  assert(!renders().some((r) => r.open), "the window never opened");
  back();
  await ui.sleep(200);
  eq(ui.location(), "/custom-tests", "replaced, not pushed: nothing behind it");
  return client;
}

await step("[2] ?ask=1 by a link, not allowed: mode off", async () => {
  await linkRefused("studentA");
});

await step("[2] ?ask=1 by a link, not allowed: no \"ask\" part (the ask file not pasted)", async () => {
  const old = await firstFileWorld();
  resetStub();
  ui = mountScreen(bundle, { supabase: old.supabase("studentA"), url: "/custom-tests?ask=1", routes: HUB_ROUTES, width: 360 });
  await ui.waitFor(() => ui.location() === "/custom-tests", { label: "replaced", ...SLOW });
  await ui.sleep(300);
  assert(!renders().some((r) => r.open), "never open");
});

await step("[2] ?ask=1 by a link, not allowed: not a tester", async () => {
  await withTesters(["studentA"], async () => {
    const client = await linkRefused("studentB");
    eq(statusCalls(client).length, 1, "decided on the call's answer");
  });
});

await step("[2] ?ask=1 by a link, not allowed: a creator", async () => {
  await withAsk({ mode: "on" }, async () => {
    await linkRefused("creator");
  });
});

await step("[2] ?ask=1 by a link, not allowed: the daily test limit", async () => {
  await withAsk({ mode: "on" }, async () => {
    await atTestLimit(async () => {
      await linkRefused("studentA");
      assert(askButton()?.disabled, "the button is drawn off");
    });
  });
});

await step("[2] ?ask=1 by a link, not allowed: a failed settings read", async () => {
  await withAsk({ mode: "on" }, async () => {
    const client = world.supabase("studentA");
    client.failNext("from:app_settings", undefined, 1);
    await linkRefused("studentA", { client });
  });
});

await step("[2] ?ask=1 by a link, not allowed: a failed ct_ask_status call", async () => {
  await withTesters(["studentA"], async () => {
    const client = world.supabase("studentA");
    client.failNext("ct_ask_status", undefined, 3);
    await linkRefused("studentA", { client });
  });
});

await step("[2] ?ask=1 by a link, not allowed: a guest (mode on) — the hub, not the login page", async () => {
  await withAsk({ mode: "on" }, async () => {
    await linkRefused("guest");
    assert(askButton(), "the guest's button is there to tap");
    eq(ui.window.sessionStorage.getItem(NOTE), null, "no note left");
  });
});

await step("[2] a reload with the window open opens it again; no entry added", async () => {
  await withAsk({ mode: "on" }, async () => {
    mountHub("studentA", { url: "/reload" });
    await ui.waitFor(() => isOpen(), { label: "open after the reload", ...SLOW });
    eq(ui.location(), "/custom-tests?ask=1", "the same address");
    assert(marked(), "the same marked entry");
    assert(!flashed(), "never open unmarked");
    ui.click(stubButton("close"));
    await ui.waitFor(() => !isOpen(), { label: "Close" });
    eq(ui.location(), "/custom-tests", "Close goes back one, to the hub");
  });
});

await step("[2] a reload with the window open, testers mode: closed until ct_ask_status answers", async () => {
  await withTesters(["studentA"], async () => {
    const client = world.supabase("studentA");
    const held = client.hold("ct_ask_status");
    mountHub("studentA", { client, url: "/reload" });
    await settled();
    await ui.waitFor(() => statusCalls(client).length === 1, { label: "the status call" });
    assert(!renders().some((r) => r.open), "not open before the answer");
    held.release();
    await ui.waitFor(() => isOpen(), { label: "open after it" });
  });
});

await step("[2] a reload when the window is no longer allowed (switched off): the plain hub", async () => {
  mountHub("studentA", { url: "/reload" });
  await ui.waitFor(() => ui.location() === "/custom-tests", { label: "replaced", ...SLOW });
  await settled();
  assert(!renders().some((r) => r.open), "never open");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[3] the guest's round trip");

await step("[3] guest → log in → back on the hub: the window opens as a tap would; Back closes it; Back is login; its forward does not reopen", async () => {
  await withAsk({ mode: "on" }, async () => {
    const { client } = mountHub("guest");
    await settled(false);
    assert(!win(), "no window for a guest");
    ui.click(askButton());
    await ui.waitFor(() => ui.route()?.pattern === "/student-auth", { label: "login" });
    assert(session().getItem(NOTE), "the note");
    // The login page: sign in, then on to the return link as a new entry.
    await client.auth.signInAs("studentA");
    ui.navigate("/custom-tests");
    await ui.waitFor(() => isOpen(), { label: "the window opens", ...SLOW });
    eq(ui.location(), "/custom-tests?ask=1", "as a tap: ?ask=1");
    assert(marked(), "marked");
    assert(!flashed(), "never open unmarked");
    eq(session().getItem(NOTE), null, "the note is gone");
    back();
    await ui.waitFor(() => !isOpen(), { label: "Back closes it" });
    eq(ui.location(), "/custom-tests", "on the hub");
    back();
    await ui.waitFor(() => ui.route()?.pattern === "/student-auth", { label: "Back again is the login page" });
    // The login page sends a signed-in student on to its return link, every time.
    ui.navigate("/custom-tests");
    await settled();
    await ui.sleep(500);
    eq(ui.location(), "/custom-tests", "the plain hub");
    assert(!isOpen(), "the window does not open again");
  });
});

await step("[3] a 14-minute-old note opens the window", async () => {
  await withAsk({ mode: "on" }, async () => {
    await mountElsewhere("studentA");
    session().setItem(NOTE, String(Date.now() - 14 * MIN));
    ui.navigate("/custom-tests");
    await ui.waitFor(() => isOpen(), { label: "open", ...SLOW });
    eq(session().getItem(NOTE), null, "taken");
  });
});

await step("[3] a 16-minute-old note does not (15 minutes), and is removed", async () => {
  await withAsk({ mode: "on" }, async () => {
    await mountElsewhere("studentA");
    session().setItem(NOTE, String(Date.now() - 16 * MIN));
    ui.navigate("/custom-tests");
    await settled();
    await ui.sleep(400);
    eq(ui.location(), "/custom-tests", "the hub");
    assert(!isOpen(), "not open");
    eq(session().getItem(NOTE), null, "removed all the same");
  });
});

await step("[3] a note with the visitor still signed out does nothing, and is removed", async () => {
  await withAsk({ mode: "on" }, async () => {
    await mountElsewhere("guest");
    session().setItem(NOTE, String(Date.now()));
    ui.navigate("/custom-tests");
    await settled(false);
    await ui.sleep(400);
    eq(ui.location(), "/custom-tests", "no login, no ?ask=1");
    eq(session().getItem(NOTE), null, "removed");
  });
});

await step("[3] a fresh note while the window may not open (mode off) is removed and opens nothing", async () => {
  await mountElsewhere("studentA");
  session().setItem(NOTE, String(Date.now()));
  ui.navigate("/custom-tests");
  await settled();
  await ui.sleep(400);
  eq(ui.location(), "/custom-tests", "the hub");
  assert(!renders().some((r) => r.open), "never open");
  eq(session().getItem(NOTE), null, "removed");
});

await step("[3] the window's login link: the note and the plain return link", async () => {
  await withAsk({ mode: "on" }, async () => {
    mountHub("studentA");
    await settled();
    ui.click(askButton());
    await ui.waitFor(() => isOpen(), { label: "open" });
    const t0 = Date.now();
    ui.click(stubButton("login"));
    await ui.waitFor(() => ui.route()?.pattern === "/student-auth", { label: "login" });
    eq(ui.location(), loginTo("/custom-tests"), "the plain hub as the return link");
    assert(Number(session().getItem(NOTE)) >= t0, "the note");
  });
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[4] the window's props");

await step("[4] limits are the hub's; category null while no exam is said; the exam tap is the hub's own choice", async () => {
  await withAsk({ mode: "on" }, async () => {
    mountHub("studentA");
    await settled();
    const list = await world.call("studentA", "custom_test_list", {});
    eq(JSON.parse(win().getAttribute("data-limits")), list.limits, "the hub's limits");
    eq(win().getAttribute("data-category"), "", "several exams and none said: null");
    ui.click(askButton());
    await ui.waitFor(() => isOpen(), { label: "open" });
    ui.click(stubButton("exam", CGL));
    await ui.waitFor(() => win().getAttribute("data-category") === CGL, { label: "the window's category follows" });
    eq(ui.window.localStorage.getItem("ct-hub-cat"), CGL, "stored as the hub's exam (ct-hub-cat)");
    await ui.waitFor(() => ui.queryByRole("button", { name: /Exam: SSC CGL/ }), { label: "the StartFast chip follows" });
    eq(linkNamed("Build a test").getAttribute("href"), ctRoutes.builder({ step: "choose", category: CGL }), "and Build a test goes straight to its topics");
    assert(isOpen(), "the window stays open");
  });
});

await step("[4] category is the remembered exam when said", async () => {
  await withAsk({ mode: "on" }, async () => {
    mountHub("studentA", { storage: { "ct-hub-cat": CGL } });
    await settled();
    eq(win().getAttribute("data-category"), CGL, "the remembered exam");
    eq(globalThis.__askMounts, 1, "mounted once");
  });
});

await step("[4] mounted for a student in mode off too (closed); never for a guest", async () => {
  mountHub("studentA");
  await settled();
  assert(win() && !isOpen(), "a student: mounted, closed");
  ui.unmount();
  mountHub("guest");
  await settled(false);
  assert(!win(), "a guest: none");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[5] requests");

/** What a hub visit asked, as a sorted list: rpc names and from() tables. */
async function visitLog(w, user) {
  resetStub();
  const client = w.supabase(user);
  ui = mountScreen(bundle, { supabase: client, url: "/custom-tests", routes: HUB_ROUTES, width: 360 });
  await settled(user !== "guest");
  await ui.sleep(400);
  const log = [...client.calls.map((c) => `rpc:${c.name}`), ...client.reads.map((r) => `from:${r.table}`)].sort();
  ui.unmount();
  ui = null;
  return log;
}

await step("[5] a student's and a guest's hub ask the same with no \"ask\" part, in mode off and in mode on", async () => {
  const old = await firstFileWorld();
  for (const user of ["studentA", "guest"]) {
    const base = await visitLog(old, user);
    assert(base.includes("rpc:custom_test_bank"), `the baseline read the bank: ${base}`);
    eq(await visitLog(world, user), base, `${user}, mode off`);
    await withAsk({ mode: "on" }, async () => {
      eq(await visitLog(world, user), base, `${user}, mode on`);
    });
  }
});

await step("[5] testers mode: a student's hub adds exactly one call, ct_ask_status", async () => {
  const base = await visitLog(world, "studentA");
  await withTesters(["studentA"], async () => {
    const log = await visitLog(world, "studentA");
    eq(log, [...base, "rpc:ct_ask_status"].sort(), "one more call");
  });
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[6] the source");

await step("[6] AskButton: its words from copy.ts, a 44 px target, no class that makes no CSS, no font-mono", async () => {
  // Code only: the doc comment may quote the words it draws.
  const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const src = code(source(BUTTON));
  assert(/import \{[^}]*\bbuttonHint\b[^}]*\bbuttonLabel\b[^}]*\} from "@\/lib\/customTests\/ask\/copy"/.test(src), "buttonLabel and buttonHint from copy.ts");
  assert(!src.includes(`"${C.buttonLabel}"`) && !src.includes(C.buttonHint), "no word typed into the component");
  const dropped = src.match(/\b[a-z:-]*-\[(?:hsl|rgb)a?\([^\]]*\)\]\/[[\d]/g);
  assert(!dropped, `classes that make no CSS: ${dropped}`);
  assert(!/\bfont-mono\b/.test(src), "no font-mono");
  assert(/(^|[\s"])min-h-12\b/.test(src), "at least 48 px tall (≥ 44)");
  assert(!/[✓✗✔✘]/.test(src), "no typed tick or cross");
  for (const file of [HUB, BLOCK]) {
    const s = code(source(file));
    assert(!/"Create custom test with AI"|The AI finds questions/.test(s), `${file}: no AI words typed in`);
  }
});

// (final review) The shadcn Button base is whitespace-nowrap, and the AI button had a fixed h-12: with larger
// system text (125 % at 320 px, 150 % at 360 px) its label could not wrap and pushed the whole hub wider than
// the screen. jsdom has no layout: the classes the button really renders with are pinned here, the widths on
// the w2-hub* screenshots (ct-preview.local).
await step("[6] (final) larger text: the AI button's label wraps inside the screen (no nowrap, no fixed height); at normal size it is one line of at least 48 px", async () => {
  await withAsk({ mode: "on" }, async () => {
    mountHub("studentA");
    await settled();
    const cls = classesOf(askButton());
    for (const c of ["whitespace-normal", "h-auto", "min-h-12", "text-center"]) assert(cls.includes(c), `the AI button has ${c}: ${cls.join(" ")}`);
    for (const c of ["whitespace-nowrap", "h-12", "h-10"]) assert(!cls.includes(c), `the AI button has no ${c}: ${cls.join(" ")}`);
  });
});

// (final review, its hostile check) The guest's "Log in to build a test" above the AI button had the same fixed
// h-12 on one unbreakable line: at 320 px with 150 % text the guest's hub was 352 px wide, at 360 px with 200 %
// 470 px, and the AI button (full width) went with it. Build a test is the same button: both now wrap.
await step("[6] (final) larger text: 'Build a test' and the guest's 'Log in to build a test' wrap inside the screen too; at normal size one line of at least 48 px", async () => {
  await withAsk({ mode: "on" }, async () => {
    for (const [user, label] of [["studentA", "Build a test"], ["guest", "Log in to build a test"]]) {
      mountHub(user);
      await settled(user !== "guest");
      const primary = linkNamed(label);
      assert(primary && askButton(), `${user}: "${label}" and the AI button`);
      const cls = classesOf(primary);
      for (const c of ["whitespace-normal", "h-auto", "min-h-12", "text-center"]) assert(cls.includes(c), `${user}: "${label}" has ${c}: ${cls.join(" ")}`);
      for (const c of ["whitespace-nowrap", "h-12", "h-10"]) assert(!cls.includes(c), `${user}: "${label}" has no ${c}: ${cls.join(" ")}`);
      ui.unmount();
      ui = null;
    }
  });
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[8] (review) races and history, a second pass");

const STRICT_ROUTES = { "/custom-tests": "StrictHub", "/reload": "Reload" };

await step("[8] (review) Close twice before the Back lands (Escape, then Close): ends on the hub, never past it", async () => {
  await withAsk({ mode: "on" }, async () => {
    await mountElsewhere("studentA");
    ui.navigate("/custom-tests");
    await settled();
    ui.click(askButton());
    await ui.waitFor(() => isOpen(), { label: "open" });
    // Both calls see the entry as it was: in a browser history.back() lands a moment later.
    ui.click(stubButton("close2"));
    await ui.sleep(400);
    eq(ui.route(), null, "still on the hub, not the page before it");
    eq(ui.location(), "/custom-tests", "the plain hub");
    assert(!isOpen(), "closed");
    back();
    await ui.waitFor(() => ui.route()?.pattern === "/student-auth", { label: "one Back from the hub leaves it: no extra hub entry was left" });
  });
});

await step("[8] (review) Back and Forward repeated: the window follows the entry, one mount; Close after a Forward still goes back one", async () => {
  await withAsk({ mode: "on" }, async () => {
    await mountElsewhere("studentA");
    ui.navigate("/custom-tests");
    await settled();
    ui.click(askButton());
    await ui.waitFor(() => isOpen(), { label: "open" });
    for (let i = 1; i <= 3; i++) {
      back();
      await ui.waitFor(() => !isOpen() && ui.location() === "/custom-tests", { label: `Back ${i} closes it on the hub` });
      ui.navigate(1);
      await ui.waitFor(() => isOpen() && marked(), { label: `Forward ${i} opens it again on the marked entry` });
      eq(ui.location(), "/custom-tests?ask=1", "the marked entry");
    }
    // Close, Forward onto the very same entry, Close again: each Close is one Back.
    ui.click(stubButton("close"));
    await ui.waitFor(() => !isOpen() && ui.location() === "/custom-tests", { label: "Close" });
    ui.navigate(1);
    await ui.waitFor(() => isOpen() && marked(), { label: "Forward after Close" });
    ui.click(stubButton("close"));
    await ui.waitFor(() => !isOpen() && ui.location() === "/custom-tests", { label: "Close again" });
    back();
    await ui.waitFor(() => ui.route()?.pattern === "/student-auth", { label: "the page before the hub: each Close went back, none replaced" });
    eq(globalThis.__askMounts, 1, "one mount throughout");
    assert(!flashed(), "never open on an unmarked entry");
  });
});

await step("[8] (review) StrictMode: ?ask=1 by a link is handled once — one plain hub under one marked entry", async () => {
  await withAsk({ mode: "on" }, async () => {
    await mountElsewhere("studentA", { routes: STRICT_ROUTES });
    ui.navigate("/custom-tests?ask=1");
    await ui.waitFor(() => isOpen(), { label: "open", ...SLOW });
    assert(marked(), "marked");
    assert(!flashed(), "never open unmarked");
    back();
    await ui.waitFor(() => !isOpen() && ui.location() === "/custom-tests", { label: "Back: the plain hub" });
    back();
    await ui.waitFor(() => ui.route()?.pattern === "/student-auth", { label: "Back again: the page before the link, no second hub entry" });
  });
});

await step("[8] (review) StrictMode: the guest's note opens the window once — one marked entry, the note gone", async () => {
  await withAsk({ mode: "on" }, async () => {
    await mountElsewhere("studentA", { routes: STRICT_ROUTES });
    session().setItem(NOTE, String(Date.now()));
    ui.navigate("/custom-tests");
    await ui.waitFor(() => isOpen(), { label: "open", ...SLOW });
    await ui.sleep(300);
    eq(session().getItem(NOTE), null, "taken");
    back();
    await ui.waitFor(() => !isOpen() && ui.location() === "/custom-tests", { label: "Back: the hub" });
    back();
    await ui.waitFor(() => ui.route()?.pattern === "/student-auth", { label: "Back again: the page before the hub, one entry pushed" });
  });
});

await step("[8] (review) signed out while the window is open: closed on the plain hub, the window gone, no login page, no note", async () => {
  await withAsk({ mode: "on" }, async () => {
    const { client } = mountHub("studentA");
    await settled();
    ui.click(askButton());
    await ui.waitFor(() => isOpen(), { label: "open" });
    await client.auth.signOut();
    await ui.waitFor(() => !win() && ui.location() === "/custom-tests", { label: "closed, unmounted, the plain hub", ...SLOW });
    await ui.waitFor(() => askButton(), { label: "the guest's button", ...SLOW });
    eq(ui.route(), null, "not sent to log in");
    eq(session().getItem(NOTE), null, "no note written");
  });
});

await step("[8] (review) the guest's note, then a creator signs in: no window, no ?ask=1, no status call, the note gone", async () => {
  await withAsk({ mode: "on" }, async () => {
    const { client } = mountHub("guest");
    await settled(false);
    ui.click(askButton());
    await ui.waitFor(() => ui.route()?.pattern === "/student-auth", { label: "login" });
    assert(session().getItem(NOTE), "the note");
    await client.auth.signInAs("creator");
    ui.navigate("/custom-tests");
    await ui.waitFor(() => ui.text().includes("Custom tests are for student accounts."), { label: "the creator screen", ...SLOW });
    await ui.sleep(400);
    eq(ui.location(), "/custom-tests", "no ?ask=1");
    assert(!win(), "no window");
    eq(session().getItem(NOTE), null, "the note is gone");
    eq(statusCalls(client).length, 0, "no status call");
  });
});

await step("[8] (review) a reload with the window open, each read held in turn (settings, bank, list): closed, the address left alone, then open", async () => {
  await withAsk({ mode: "on" }, async () => {
    for (const read of ["from:app_settings", "custom_test_bank", "custom_test_list"]) {
      const client = world.supabase("studentA");
      const held = client.hold(read);
      mountHub("studentA", { client, url: "/reload" });
      await ui.sleep(800);
      eq(ui.location(), "/custom-tests?ask=1", `${read} unread: the address is left alone`);
      assert(!renders().some((r) => r.open), `${read} unread: never open`);
      held.release();
      await ui.waitFor(() => isOpen() && marked(), { label: `${read} read: open on the marked entry`, ...SLOW });
      ui.unmount();
      ui = null;
    }
  });
});

await step("[8] (review) testers mode: a creator and a guest — no status call; ?ask=1 replaced for both", async () => {
  await withTesters(["studentA"], async () => {
    for (const user of ["creator", "guest"]) {
      const client = await linkRefused(user);
      eq(statusCalls(client).length, 0, `${user}: no status call`);
      ui.unmount();
      ui = null;
    }
  });
});

await step("[8] (review) testers mode: a re-read of ct_ask_status that fails keeps the tester's button and the open window", async () => {
  await withTesters(["studentA"], async () => {
    const client = world.supabase("studentA");
    mountHub("studentA", { client });
    await settled();
    await ui.waitFor(() => askButton(), { label: "the tester's button" });
    ui.click(askButton());
    await ui.waitFor(() => isOpen(), { label: "open" });
    client.failNext("ct_ask_status", undefined, 3);
    await ui.queryClient.invalidateQueries({ queryKey: ["custom-tests", "ask-status"] });
    await ui.waitFor(() => statusCalls(client).length >= 2, { label: "the re-read" });
    await ui.sleep(400);
    assert(isOpen() && ui.location() === "/custom-tests?ask=1", "the window stays open on its entry");
    assert(askButton(), "the button stays");
  });
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[9] (final) the real window on the real hub");

/**
 * The hub with the REAL window (AskWindow, its lazily loaded body, the session and the reader) and the real
 * AI button, bundled on first use. The function is scripted through world.functions.handle.
 */
let realBundle = null;
async function realHub() {
  if (realBundle) return realBundle;
  const realStubs = {};
  for (const [file, how] of Object.entries(MUTABLE)) {
    if (!MUTATIONS.some((m) => m.file === file)) continue;
    if (how.stub) realStubs[how.stub] = mutated(file);
    // Bundled in place of the real file: its own relative imports spelled from "@/".
    if (how.real) realStubs[how.real] = mutated(file).replace(/from "\.\//g, 'from "@/components/ctAsk/').replace(/import\("\.\//g, 'import("@/components/ctAsk/');
  }
  realBundle = await bundleScreens({
    name: CHILD ? `ct-ask-hub-real-child-${process.pid}` : "ct-ask-hub-real",
    entries: { Hub: MUTATIONS.some((m) => m.file === HUB) ? { code: mutated(HUB) } : HUB, Service: "src/lib/customTests/ask/service.ts#*" },
    stubs: realStubs,
  });
  return realBundle;
}
async function mountReal(user, opts = {}) {
  const b = await realHub();
  b.entries.Service.forgetAskStop();
  resetStub();
  const client = opts.client ?? world.supabase(user);
  // The hub's exam is said (SSC MTS), so the window does not ask "Which exam?" first.
  ui = mountScreen(b, { supabase: client, url: opts.url ?? "/custom-tests", routes: { "/custom-tests": "Hub" }, width: 360, storage: opts.storage ?? { "ct-hub-cat": MTS } });
  return { ui, client };
}
const squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const realWin = () => ui.document.querySelector("[data-ask-window]");
const realBox = () => realWin()?.querySelector("textarea");
const realIdle = () => !!realWin() && !realWin().querySelector("[data-ask-reading]");
const realLastLines = () => [...([...(realWin()?.querySelectorAll("[data-ask-reply]") ?? [])].at(-1)?.querySelectorAll("[data-ask-line]") ?? [])].map((p) => squash(p.textContent));
const realAnswerEls = () => [...(realWin()?.querySelectorAll("[data-ask-extras] button, [data-ask-answers] button, [data-ask-answers] label") ?? [])];
const realAnswers = () => realAnswerEls().map((el) => squash(el.textContent));
function realTap(label) {
  const el = realAnswerEls().find((b) => squash(b.textContent) === label);
  if (!el) throw new Error(`no answer "${label}"; answers: ${JSON.stringify(realAnswers())}`);
  ui.click(el);
}
const closeButton = () => [...realWin().querySelectorAll("button")].find((b) => squash(b.getAttribute("aria-label") ?? b.textContent) === C.windowClose);
/** The opening (or "Which exam?") is drawn: the body is there. */
const realOpened = () => ui.waitFor(() => realWin() && realBox() && realIdle(), { label: "the window's body", timeout: 20000 });
/** Type a message and press Enter; wait until it is read and `until` holds. */
async function realSay(text, until, label) {
  ui.type(realBox(), text);
  ui.press("Enter", realBox());
  await ui.waitFor(() => realIdle() && until(), { timeout: 20000, label: label ?? `the reply to "${text}"` });
}
/** Radix ignores an Escape pressed in the same moment the window opened (no person is that fast). */
async function realEscape() {
  await ui.sleep(250);
  ui.press("Escape", ui.document.activeElement ?? ui.document.body);
}
const describe = (el) => (el ? `${el.tagName}${el.id ? `#${el.id}` : ""} "${squash(el.textContent).slice(0, 40)}"` : "nothing");
async function focusLands(get, m) {
  try {
    await ui.waitFor(() => ui.document.activeElement === get(), { timeout: 3000, label: m });
  } catch {
    throw new Error(`${m}: focus is on ${describe(ui.document.activeElement)}`);
  }
}
const okReply = (parse) => fnJson({ ok: true, parse, left: 19, stop: null });
const refuseReply = (code) => fnJson({ ok: false, code }, T.ASK_REPLY_STATUS[code]);
/** Words the phone cannot read, so the message goes to AI reading. */
const MAST = "kuch mast sa";
const SAME_AGAIN = "same test as last time";
/** The function scripted for one step, forgotten after it. */
async function withFunction(handler, fn) {
  world.functions.handle("custom-test-ask", handler);
  try {
    await fn();
  } finally {
    world.functions.reset();
  }
}
/** A saved test for studentA (My custom tests is drawn), removed after. */
async function withSavedTest(fn) {
  const t = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 5, name: "Saved for later" }) });
  assert(t.ok, `create: ${JSON.stringify(t)}`);
  try {
    await fn();
  } finally {
    await world.resetCustomTests();
  }
}
/**
 * client.auth.signOut, watched: every call (its arguments, and whether the note was already there), then the
 * world's own sign-out (SIGNED_OUT to every listener) and a moment more before it resolves, as supabase-js
 * tells its listeners before its promise settles. `how`: "reject" (it throws), "error" (it resolves with an error, as
 * supabase-js does when /logout cannot be reached), "hang" (it never answers).
 */
function watchSignOut(client, how = "ok") {
  const calls = [];
  const original = client.auth.signOut.bind(client.auth);
  client.auth.signOut = async (...args) => {
    calls.push({ args, noteAtCall: session().getItem(NOTE) });
    if (how === "hang") return new Promise(() => undefined);
    if (how === "reject") throw new Error("sign-out failed");
    // supabase-js's own failure (a network error on /logout): it resolves with the error and keeps the session.
    if (how === "error") return { error: new Error("Failed to fetch") };
    const out = await original();
    await new Promise((r) => setTimeout(r, 300));
    return out;
  };
  return calls;
}

// W2-1: the window has no Radix trigger, so Radix's own return of focus went nowhere: focus fell to the top of
// the page and a keyboard or screen-reader user lost their place (ux 13.12).
await step("[9] (final) closing the window by Close, then by Escape, puts focus back on the AI button that opened it", async () => {
  await withAsk({ mode: "on" }, async () => {
    await mountReal("studentA");
    await settled();
    for (const how of ["Close", "Escape"]) {
      ui.click(askButton()); // a tap focuses the button first, as Chrome does
      await realOpened();
      await ui.waitFor(() => ui.document.activeElement === realWin().querySelector("h2"), { label: "focus on the title", ...SLOW });
      if (how === "Close") ui.click(closeButton());
      else await realEscape();
      await ui.waitFor(() => !realWin() && ui.location() === "/custom-tests", { label: `closed by ${how}`, ...SLOW });
      await focusLands(askButton, `${how}: focus back on the AI button`);
      await ui.sleep(300);
      assert(ui.document.activeElement === askButton(), `${how}: and it stays there, not ${describe(ui.document.activeElement)}`);
    }
  });
});

await step("[9] (final) a window opened by the address (nothing had focus): Close puts focus on the AI button", async () => {
  await withAsk({ mode: "on" }, async () => {
    await mountReal("studentA", { url: "/custom-tests?ask=1" });
    await realOpened();
    await ui.waitFor(() => ui.document.activeElement === realWin().querySelector("h2"), { label: "focus on the title", ...SLOW });
    ui.click(closeButton());
    await ui.waitFor(() => !realWin() && ui.location() === "/custom-tests", { label: "closed", ...SLOW });
    await focusLands(askButton, "focus on the AI button");
  });
});

// (final review, its hostile check) The phone's Back closes the window too (the hub follows the address).
await step("[9] (final) closing the window by the phone's Back puts focus back on the AI button that opened it", async () => {
  await withAsk({ mode: "on" }, async () => {
    await mountReal("studentA");
    await settled();
    ui.click(askButton());
    await realOpened();
    await ui.waitFor(() => ui.document.activeElement === realWin().querySelector("h2"), { label: "focus on the title", ...SLOW });
    back();
    await ui.waitFor(() => !realWin() && ui.location() === "/custom-tests", { label: "closed by Back", ...SLOW });
    await focusLands(askButton, "Back: focus back on the AI button");
    await ui.sleep(300);
    assert(ui.document.activeElement === askButton(), `Back: and it stays there, not ${describe(ui.document.activeElement)}`);
  });
});

// W2-1 and W2-5: a student with saved tests gets the link; it still lands on the heading, not on the button.
await step("[9] (final) with saved tests, 'same test again' offers 'Open My tests'; it closes the window onto the 'My custom tests' heading", async () => {
  await withAsk({ mode: "on" }, async () => {
    await withSavedTest(async () => {
      await withFunction(() => okReply({ intent: "build", unsupported: ["repeat_last"] }), async () => {
        await mountReal("studentA");
        await settled();
        await ui.waitFor(() => ui.document.getElementById("ct-my-tests"), { label: "My custom tests on the hub", ...SLOW });
        ui.click(askButton());
        await realOpened();
        await realSay(SAME_AGAIN, () => realAnswers().includes(C.linkMyTests));
        assert(realLastLines().includes(C.cannotDo.repeat_last), `today's line: ${JSON.stringify(realLastLines())}`);
        realTap(C.linkMyTests);
        await ui.waitFor(() => !realWin(), { label: "closed", ...SLOW });
        await focusLands(() => ui.document.getElementById("ct-my-tests"), "focus on the My custom tests heading");
        assert(ui.scrolls.some((s) => s.target?.id === "ct-my-tests"), "scrolled to it");
        await ui.sleep(300);
        eq(ui.document.activeElement?.id, "ct-my-tests", "and it stays there");
      });
    });
  });
});

// W2-5 (F-1): with no saved test the hub draws no My tests block, so the link closed the window onto nothing.
await step("[9] (final) a student with no saved test asks for the same test again: 'You have no earlier tests saved yet.' and no 'Open My tests'", async () => {
  await world.resetCustomTests();
  await withAsk({ mode: "on" }, async () => {
    await withFunction(() => okReply({ intent: "build", unsupported: ["repeat_last"] }), async () => {
      await mountReal("studentA");
      await settled();
      assert(!ui.document.getElementById("ct-my-tests"), "the hub has no My custom tests");
      ui.click(askButton());
      await realOpened();
      await realSay(SAME_AGAIN, () => realLastLines().length > 0);
      assert(realLastLines().includes(C.repeatLastNone), `the new line: ${JSON.stringify(realLastLines())}`);
      assert(!realLastLines().includes(C.cannotDo.repeat_last), "not today's line");
      assert(!realAnswers().includes(C.linkMyTests), `no link: ${JSON.stringify(realAnswers())}`);
    });
  });
});

await step("[9] (final) the list of saved tests could not be read (the hub cannot say): today's line, and no 'Open My tests'", async () => {
  await withAsk({ mode: "on" }, async () => {
    await withSavedTest(async () => {
      await withFunction(() => okReply({ intent: "build", unsupported: ["repeat_last"] }), async () => {
        const client = world.supabase("studentA");
        client.failNext("custom_test_list", undefined, 2); // the hook tries twice
        await mountReal("studentA", { client });
        await settled();
        await ui.waitFor(() => ui.text().includes("Something went wrong."), { label: "the list's error line", ...SLOW });
        assert(!ui.document.getElementById("ct-my-tests"), "no My custom tests drawn");
        ui.click(askButton());
        await realOpened();
        await realSay(SAME_AGAIN, () => realLastLines().length > 0);
        assert(realLastLines().includes(C.cannotDo.repeat_last), `today's line: ${JSON.stringify(realLastLines())}`);
        assert(!realAnswers().includes(C.linkMyTests), `no link: ${JSON.stringify(realAnswers())}`);
      });
    });
  });
});

// W2-4: a 401 the phone does not know about (a clock far behind, a session revoked on the server): the login page
// finds the session this phone still holds and sends the student straight back into an empty window.
await step("[9] (final) 'Log in' after the AI said the sign-in ended: this phone's session ends first, then the note and the login page; a second tap adds nothing; signing in again opens the window", async () => {
  await withAsk({ mode: "on" }, async () => {
    await withFunction(() => refuseReply("signed_out"), async () => {
      const client = world.supabase("studentA");
      const outs = watchSignOut(client);
      await mountReal("studentA", { client, storage: { "ct-hub-cat": MTS } });
      await settled();
      ui.click(askButton());
      await realOpened();
      await realSay(`percentage 10 sawal ${MAST}`, () => realAnswers().includes(C.linkLogin), "'Log in' offered");
      assert(realLastLines()[0]?.startsWith("Log in again to use the AI."), JSON.stringify(realLastLines()));
      const t0 = Date.now();
      const login = realAnswerEls().find((b) => squash(b.textContent) === C.linkLogin);
      ui.click(login);
      assert(login.isConnected, "'Log in' is still there while the sign-out runs");
      ui.click(login); // a second tap before the sign-out has settled
      await ui.waitFor(() => ui.route()?.pattern === "/student-auth", { label: "the login page", ...SLOW });
      eq(ui.location(), loginTo("/custom-tests"), "the plain hub as the return link");
      eq(outs.map((o) => o.args), [[{ scope: "local" }]], "the session ended once, on this phone only");
      eq(outs[0].noteAtCall, null, "no note before the sign-out");
      assert(Number(session().getItem(NOTE)) >= t0, `the note, written once the sign-out settled: ${session().getItem(NOTE)}`);
      eq(ui.window.localStorage.getItem("ct-hub-cat"), MTS, "the hub's exam is kept");
      await ui.sleep(500);
      eq(ui.route()?.pattern, "/student-auth", "and the login page stays");
      // The login page: sign in, then on to the return link.
      await client.auth.signInAs("studentA");
      ui.navigate("/custom-tests");
      await ui.waitFor(() => realWin() && ui.location() === "/custom-tests?ask=1", { label: "the window opens again", ...SLOW });
      eq(session().getItem(NOTE), null, "the note is taken");
    });
  });
});

await step("[9] (final) 'Log in' when ending the session fails, or never answers: the student still reaches the login page, with the note", async () => {
  // (final review, its hostile check) A failed sign-out must not leave a promise rejected with nobody to hear it.
  const unheard = [];
  const hear = (e) => unheard.push(String(e?.message ?? e));
  process.on("unhandledRejection", hear);
  try {
    await withAsk({ mode: "on" }, async () => {
      await withFunction(() => refuseReply("signed_out"), async () => {
        for (const how of ["reject", "error", "hang"]) {
          const client = world.supabase("studentA");
          const outs = watchSignOut(client, how);
          await mountReal("studentA", { client });
          await settled();
          ui.click(askButton());
          await realOpened();
          await realSay(`percentage 10 sawal ${MAST}`, () => realAnswers().includes(C.linkLogin), `${how}: 'Log in' offered`);
          realTap(C.linkLogin);
          await ui.waitFor(() => ui.route()?.pattern === "/student-auth", { label: `${how}: the login page`, timeout: 10000 });
          eq(ui.location(), loginTo("/custom-tests"), `${how}: the plain hub as the return link`);
          eq(outs.length, 1, `${how}: the sign-out was tried once`);
          assert(session().getItem(NOTE), `${how}: the note`);
          eq(unheard, [], `${how}: nothing rejected unheard`);
          ui.unmount();
          ui = null;
        }
      });
    });
  } finally {
    process.off("unhandledRejection", hear);
  }
});

// ═════════════════════════════════════════════════════════════════════════════
/**
 * [7] Each mutation breaks one rule; the cases it names, run in a child with
 * the mutation applied, must FAIL. A "find" that is not in the file fails the
 * case here (never counted as a bite).
 */
const MUTANTS = [
  {
    name: "the button above Build a test",
    edits: [
      { file: BLOCK, find: `                {ask && <AskButton onOpen={ask.onOpen} off={ask.off} offReasonId={ask.off && blockedLine ? blockedId : undefined} />}\n`, replace: "" },
      { file: BLOCK, find: `                {blockedLine && (\n                    <div id={blockedId}>`, replace: `                {ask && <AskButton onOpen={ask.onOpen} off={ask.off} />}\n                {blockedLine && (\n                    <div id={blockedId}>` },
    ],
    only: "mode on, a student",
  },
  {
    name: "the filled purple style",
    edits: [{ file: BUTTON, find: `"border border-[#6C3EF4]/30 bg-[#6C3EF4]/[0.06] text-[#5B2FE3] shadow-none hover:bg-[#6C3EF4]/10"`, replace: `"bg-[#6C3EF4] text-white"` }],
    only: "beside a filled",
  },
  {
    name: "not drawn off at the test limit",
    edits: [{ file: BUTTON, find: "disabled={off}", replace: "disabled={false}" }],
    only: "drawn off at the daily",
  },
  {
    name: "ct_ask_status asked in every mode",
    edits: [{ file: HUB, find: "        enabled: statusWanted,\n", replace: "        enabled: signedIn === true,\n" }],
    only: "mode off — and no|mode on, a student|\\[5\\]",
  },
  {
    name: "a failed status call taken for a tester",
    edits: [{ file: HUB, find: "tester = !!status && !isRefused(status) && status.on_for_me === true;", replace: "tester = !status || (!isRefused(status) && status.on_for_me === true);" }],
    only: "the call failing",
  },
  {
    name: "the tap replaces instead of pushing",
    edits: [{ file: HUB, find: "const askPush = () => navigate(ctRoutes.hub({ ask: true }), { state: { [ASK_ROUTER_STATE_KEY]: true } });", replace: "const askPush = () => navigate(ctRoutes.hub({ ask: true }), { replace: true, state: { [ASK_ROUTER_STATE_KEY]: true } });" }],
    only: "a tap pushes",
  },
  {
    name: "a second tap pushes again",
    edits: [{ file: HUB, find: "        if (askInUrl) return;\n", replace: "" }],
    only: "a second tap",
  },
  {
    name: "open on any ?ask=1 entry",
    edits: [{ file: HUB, find: "const askOpen = askInUrl && askMarked && askAllowed;", replace: "const askOpen = askInUrl;" }],
    only: "waits for ct_ask_status|a link, allowed",
  },
  {
    name: "a link pushes without replacing first",
    edits: [{ file: HUB, find: "        askHandled.current = location.key;\n        navigate(ctRoutes.hub(), { replace: true });\n", replace: "        askHandled.current = location.key;\n        if (!askAllowed) navigate(ctRoutes.hub(), { replace: true });\n" }],
    only: "a link, allowed",
  },
  {
    name: "a link not allowed is left alone",
    edits: [{ file: HUB, find: "        if (askAllowed && askMarked) return;\n", replace: "        if (!askAllowed || askMarked) return;\n" }],
    only: "not allowed: (mode off|a creator)",
  },
  {
    name: "Close replaces on a marked entry",
    edits: [{ file: HUB, find: "            navigate(-1);\n        } else", replace: "            navigate(ctRoutes.hub(), { replace: true });\n        } else" }],
    only: "Close on a marked",
  },
  // (review) the races found on the second pass
  {
    name: "(review) a second Close before the Back lands goes back again",
    edits: [{ file: HUB, find: "        if (askMarked && closedOn.current !== location.key) {\n", replace: "        if (askMarked) {\n" }],
    only: "Close twice",
  },
  {
    name: "(review) the Close latch kept after Back and Forward",
    edits: [{ file: HUB, find: "    useEffect(() => {\n        closedOn.current = null;\n    }, [location.key]);\n", replace: "" }],
    only: "Back and Forward repeated",
  },
  {
    name: "the return link carries ?ask=1",
    edits: [{ file: HUB, find: "        navigate(loginTo(ctRoutes.hub()));\n", replace: "        navigate(loginTo(ctRoutes.hub({ ask: true })));\n" }],
    only: "shown: mode on, a guest|login link",
  },
  {
    name: "the note's age ignored",
    edits: [{ file: HUB, find: "if (takeOpenNote(sessionStore())) setNoteWaiting(true);", replace: "if (sessionStore()?.getItem(\"ct-ask-open\")) setNoteWaiting(true);" }],
    only: "16-minute",
  },
  {
    name: "the note decided before the account is known",
    edits: [{ file: HUB, find: "        if (!noteWaiting || gateState === \"absent\" || !askDecided) return;\n", replace: "        if (!noteWaiting) return;\n" }],
    only: "guest → log in",
  },
  {
    name: "the window mounted only while open",
    edits: [{ file: HUB, find: "{signedIn === true && isStudent && bank && (", replace: "{askOpen && signedIn === true && isStudent && bank && (" }],
    only: "a tap pushes",
  },
  // (final review)
  {
    name: "(final) closing the window drops focus to the page (the real window)",
    edits: [{ file: WINDOW, find: "const button = back?.isConnected && back !== document.body ? back : askButton();", replace: "const button = null as HTMLElement | null;" }],
    only: "closing the window by Close, then by Escape|opened by the address",
  },
  {
    name: "(final) the AI button's slot loses its mark (data-ask-button): a window opened by the address cannot find it",
    edits: [{ file: BUTTON, find: `<div data-ask-button="" className={cn("space-y-1.5", className)}>`, replace: `<div className={cn("space-y-1.5", className)}>` }],
    only: "opened by the address",
  },
  {
    name: "(final) the hub tells the window it has saved tests, always",
    edits: [{ file: HUB, find: "myTests={list ? list.tests.length > 0 : null}", replace: "myTests={true}" }],
    only: "no saved test asks|could not be read",
  },
  {
    name: "(final) a list that could not be read counts as an empty one",
    edits: [{ file: HUB, find: "myTests={list ? list.tests.length > 0 : null}", replace: "myTests={list ? list.tests.length > 0 : false}" }],
    only: "could not be read",
  },
  {
    name: "(final) the window's 'Log in' keeps this phone's session (the login page sends the student back)",
    edits: [{ file: HUB, find: `.then(() => supabase.auth.signOut({ scope: "local" }))`, replace: ".then(() => undefined)" }],
    only: "'Log in' after the AI said",
  },
  {
    name: "(final) the note written before the sign-out",
    edits: [{ file: HUB, find: "        if (loggingOut.current) return;\n        loggingOut.current = true;\n", replace: "        writeOpenNote(sessionStore());\n        if (loggingOut.current) return;\n        loggingOut.current = true;\n" }],
    only: "'Log in' after the AI said",
  },
  {
    name: "(final) a second 'Log in' tap signs out and goes to log in again",
    edits: [{ file: HUB, find: "        if (loggingOut.current) return;\n", replace: "" }],
    only: "'Log in' after the AI said",
  },
  {
    name: "(final) a sign-out that never answers holds the student on the hub",
    edits: [{ file: HUB, find: "void Promise.race([ended, waited]).then(", replace: "void ended.then(" }],
    only: "'Log in' when ending the session fails",
  },
  {
    name: "(final) the AI button cannot wrap: a fixed 48 px, the label on one line",
    edits: [{ file: BUTTON, find: `"h-auto min-h-12 w-full whitespace-normal rounded-xl py-2 text-center text-base`, replace: `"h-12 w-full rounded-xl py-2 text-center text-base` }],
    only: "larger text",
  },
  // (final review, its hostile check)
  {
    name: "(final) 'Build a test' and the guest's 'Log in to build a test' cannot wrap: a fixed 48 px, one line",
    edits: [{ file: BLOCK, find: `"h-auto min-h-12 w-full whitespace-normal rounded-xl text-center text-base`, replace: `"h-12 w-full rounded-xl text-center text-base` }],
    only: "'Build a test' and the guest's",
  },
  {
    name: "(final) a sign-out that fails holds the student on the hub",
    edits: [{ file: HUB, find: `.then(() => supabase.auth.signOut({ scope: "local" }))\n            .catch(() => undefined);`, replace: `.then(() => supabase.auth.signOut({ scope: "local" }));` }],
    only: "'Log in' when ending the session fails",
  },
  {
    name: "(final) the phone's Back drops focus to the page (the real window)",
    edits: [{ file: WINDOW, find: "const button = back?.isConnected && back !== document.body ? back : askButton();", replace: "const button = null as HTMLElement | null;" }],
    only: "the phone's Back",
  },
  {
    name: "the window's exam tap skips the stored exam",
    edits: [{ file: HUB, find: "                    onCategory={chooseCategory}\n                    onLogin={askLoginAgain}", replace: "                    onCategory={setChosen}\n                    onLogin={askLoginAgain}" }],
    only: "the exam tap",
  },
];

function runChild(mutant) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [SELF], {
      cwd: ROOT,
      env: { ...process.env, CT_ASK_HUB_CHILD: "1", CT_MUTATE: JSON.stringify(mutant.edits), CT_ASK_HUB_ONLY: mutant.only },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => done({ code, out }));
  });
}

if (!CHILD && !process.env.CT_MUTATE && !ONLY) {
  console.log("\n[7] the checks bite (each mutation in a child that must fail)");
  // Two children at a time: each holds its own PGlite.
  const queue = [...MUTANTS];
  const results = [];
  const worker = async () => {
    for (let m = queue.shift(); m; m = queue.shift()) {
      const missing = m.edits.find((e) => !source(e.file).includes(e.find));
      if (missing) {
        results.push({ m, error: `the mutation's text is not in ${missing.file}: ${JSON.stringify(missing.find.slice(0, 80))}` });
        continue;
      }
      const { code, out } = await runChild(m);
      const ran = /(\d+) passed, (\d+) failed/.exec(out);
      if (code === 1 && ran && Number(ran[2]) > 0) results.push({ m });
      else results.push({ m, error: `the child did not fail (exit ${code}): ${out.split("\n").slice(-6).join(" | ")}` });
    }
  };
  await Promise.all([worker(), worker()]);
  for (const r of MUTANTS.map((m) => results.find((x) => x.m === m))) {
    await step(`[7] bites: ${r.m.name}`, async () => {
      if (r.error) throw new Error(r.error);
    });
  }
}

await world.resetCustomTests();
await world.close();
if (oldWorld) await oldWorld.close();
console.log(`\n  ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
