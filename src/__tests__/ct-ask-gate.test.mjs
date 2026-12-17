/**
 * CREATE CUSTOM TEST WITH AI — THE GATE'S "ask" PART, THE SETTINGS, THE SERVICE
 *
 * Run with: node src/__tests__/ct-ask-gate.test.mjs
 *
 * docs/custom-tests-ask.md is the contract; each case uses its own numbers.
 *
 *   [1] the gate        gateFromSetting adds `ask` only when the row has an
 *                       `ask` key, read by 6.1 (mode off|testers|on, anything
 *                       else "off"; per_student 0..100 else 20; per_day
 *                       0..5000 else 500; integral JSON numbers only); the
 *                       query is unchanged; the day's remembered "on" is
 *                       stored and rebuilt without `ask`; lastKnownGate()
 *                       returns its gate without `ask` (session and storage)
 *   [2] the hook        useCustomTestsGate (mounted in jsdom): a later re-read
 *                       that fails keeps the last good gate, `ask` included; a
 *                       FIRST read that fails shows no `ask`
 *   [3] the button      settings.ts: readAskSettings, askSettings, and 9.1 as
 *                       askButton: hidden / shown / drawn off, when
 *                       ct_ask_status must be called, when the answer is settled
 *   [4] api.ts          ctAskStatus() → call("ct_ask_status", undefined),
 *                       ctAskNote(keys) → call("ct_ask_note", {p_keys}); "no
 *                       such function" is null ("cannot say") and is not asked
 *                       again for five minutes; an empty list is never sent
 *   [5] routes          /custom-tests?ask=1 and the builder's ask=1; (integration)
 *                       the app's first chunk (esbuild's graph of src/main.tsx)
 *                       holds no file of the feature: routes.ts, which App.tsx
 *                       loads, imports nothing from ask/ at run time (contract
 *                       13.78) - and a second run with the import put back
 *                       must be caught; (final review) .gitignore holds the
 *                       screen suites' bundle pattern
 *   [6] askCall        every row of 4.3 through the REAL FunctionsClient over
 *                       a fake fetch; the gateway's 401 with no body (never
 *                       read); a network error; a body that is not JSON; a 200
 *                       of the wrong shape; a status that is not the code's;
 *                       the wait running out at ASK_PHONE_WAIT_MS (fake
 *                       timers); the caller's abort; one request per call
 *   [7] stop for today  a stop or off / test_limit / daily_limit / site_limit
 *                       keeps every later call on the phone (no request); not
 *                       signed_out, bad_request or a counted failure without a
 *                       stop; a new day or another account forgets it
 *   [8] 7.3             askMayCall: signed in, the status, what was learnt since
 *   [9] the checks bite every mutation in MUTANTS is applied (CT_MUTATE, as in
 *                       custom-tests-logic) in a child run that must FAIL
 *
 * CT_MUTATE: a JSON list of {"file": "settings.ts", "find": "...", "replace":
 * "..."} rewrites applied in memory to the bundled source; each "find" must be
 * there. The modules are bundled in memory by esbuild; the Supabase client is
 * stubbed (the gate's read, rpc, functions.invoke, auth). Exits 1 on any
 * failure; the last line is "N passed, M failed".
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "module";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";

const SELF = fileURLToPath(import.meta.url);
const ROOT = resolve(dirname(SELF), "../..");
const require = createRequire(resolve(ROOT, "package.json"));
const CHILD = !!process.env.CT_ASK_GATE_CHILD;

const { build } = require("esbuild");
const { JSDOM } = require("jsdom");
const { FunctionsClient } = require("@supabase/functions-js");

let passed = 0;
let failed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}`);
    console.log(`     → ${e?.message ?? e}`);
    failed++;
    failures.push({ name, error: e?.message ?? String(e) });
  }
}

// ─── A browser for React and the gate's localStorage ────────────────────────
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
globalThis.window = dom.window;
globalThis.document = dom.window.document;

// ─── The Supabase client stub ───────────────────────────────────────────────
globalThis.__ctSetting = null;
globalThis.__ctSettingThrow = false;
globalThis.__gateQueries = [];
globalThis.__rpcCalls = [];
globalThis.__rpc = async () => ({ data: null, error: { message: "not stubbed" } });
globalThis.__invoke = async () => ({ data: null, error: { message: "not stubbed" } });
globalThis.__authCbs = [];
const SUPABASE_STUB = `export const supabase = {
  from: (table) => {
    const q = { table };
    globalThis.__gateQueries.push(q);
    return { select: (cols) => { q.select = cols; return { eq: (k, v) => { q.eq = [k, v]; return { maybeSingle: async () => {
      q.single = "maybeSingle";
      if (globalThis.__ctSettingThrow) throw new TypeError("Failed to fetch");
      return { data: globalThis.__ctSetting, error: null };
    } }; } }; } };
  },
  rpc: async (fn, args) => { globalThis.__rpcCalls.push([fn, args]); return globalThis.__rpc(fn, args); },
  functions: { invoke: (...a) => globalThis.__invoke(...a) },
  auth: { onAuthStateChange: (cb) => { globalThis.__authCbs.push(cb); return { data: { subscription: { unsubscribe() {} } } }; } },
};`;

const entry = `
export * from "@/lib/customTests/gate";
export * from "@/lib/customTests/ask/settings";
export * from "@/lib/customTests/ask/service";
export { ctAskStatus, ctAskNote, CtApiError } from "@/lib/customTests/api";
export { ctRoutes } from "@/lib/customTests/routes";
export { useCustomTestsGate, ctKeys } from "@/hooks/use-custom-tests";
export * as T from "@/lib/customTests/ask/types";
export { createElement } from "react";
export { createRoot } from "react-dom/client";
export { QueryClient, QueryClientProvider } from "@tanstack/react-query";
`;
const bundled = await build({
  stdin: { contents: entry, resolveDir: ROOT, loader: "ts" },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  alias: { "@": resolve(ROOT, "src") },
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "error",
  plugins: [
    {
      name: "mutate",
      setup(b) {
        const mutations = process.env.CT_MUTATE ? JSON.parse(process.env.CT_MUTATE) : [];
        if (!mutations.length) return;
        b.onLoad({ filter: /src[\\/](lib[\\/]customTests|hooks)[\\/].*\.ts$/ }, async (args) => {
          const fs = await import("node:fs");
          let text = fs.readFileSync(args.path, "utf8");
          for (const m of mutations) {
            if (!args.path.replace(/\\/g, "/").endsWith(`/${m.file}`)) continue;
            if (!text.includes(m.find)) throw new Error(`CT_MUTATE: "${m.find}" is not in ${m.file}`);
            text = text.split(m.find).join(m.replace);
          }
          return { contents: text, loader: "ts" };
        });
      },
    },
    {
      name: "supabase-client-stub",
      setup(b) {
        b.onResolve({ filter: /^@\/integrations\/supabase\/client$/ }, (args) => ({ path: args.path, namespace: "stub" }));
        b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: SUPABASE_STUB, loader: "js" }));
      },
    },
  ],
});
const code = bundled.outputFiles[0].text;
assert(!/createClient\(/.test(code), "the real Supabase client was bundled — the stub did not take");
const M = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
const { T } = M;

const LIMITS = { max_questions: 100, max_minutes: 300, max_tests_per_day: 20, max_saved: 100 };
const DEFAULT_ASK = { mode: "off", per_student: 20, per_day: 500 };
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));
async function until(check, label, timeout = 5000) {
  const end = Date.now() + timeout;
  for (;;) {
    if (check()) return;
    if (Date.now() > end) throw new Error(`timed out waiting for ${label}`);
    await tick(5);
  }
}
/** A promise that must settle within `ms` (real time), else the case fails rather than hangs. */
function within(promise, ms, label) {
  let timer;
  return Promise.race([promise, new Promise((_, rej) => { timer = realSetTimeout(() => rej(new Error(`${label}: still pending after ${ms} ms`)), ms); })]).finally(() => realClearTimeout(timer));
}
const today = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};

// ─── [1] the gate ───────────────────────────────────────────────────────────
console.log("\n[1] the gate's ask part");
await test("no ask key: the gate is exactly as before (no ask key at all), for every state", () => {
  for (const v of [{}, { enabled: true, sharing: false, max_questions: 50 }, { enabled: false }]) {
    const g = M.gateFromSetting(v);
    assert.equal("ask" in g, false, JSON.stringify(v));
  }
  assert.deepEqual(M.gateFromSetting({ enabled: true, sharing: false, max_questions: 50 }), { state: "on", sharing: false, limits: { ...LIMITS, max_questions: 50 } });
  assert.equal("ask" in M.gateFromSetting(null), false, "no row: absent, no ask");
  for (const mangled of ["x", 42, [1, 2], true]) assert.equal("ask" in M.gateFromSetting(mangled), false, "a hand-mangled value carries no ask part");
});
await test("an ask key: read by 6.1 — the three modes kept, anything else is 'off'", () => {
  for (const mode of ["off", "testers", "on"]) assert.deepEqual(M.gateFromSetting({ ask: { mode, per_student: 20, per_day: 500 } }).ask, { mode, per_student: 20, per_day: 500 });
  for (const mode of ["ON", "On", " on", "tester", "yes", "", true, 1, null, ["on"], { on: true }]) {
    assert.equal(M.gateFromSetting({ ask: { mode } }).ask.mode, "off", `mode ${JSON.stringify(mode)}`);
  }
  assert.deepEqual(M.gateFromSetting({ ask: {} }).ask, DEFAULT_ASK, "an empty part is every default");
  for (const junk of [null, "on", 5, [], true]) assert.deepEqual(M.gateFromSetting({ ask: junk }).ask, DEFAULT_ASK, `ask ${JSON.stringify(junk)}: the key is there, every default`);
  // The ask part rides along whatever the switch says; settings.ts hides it unless the gate is on.
  assert.deepEqual(M.gateFromSetting({ enabled: false, ask: { mode: "on" } }), { state: "off", sharing: true, limits: LIMITS, ask: { mode: "on", per_student: 20, per_day: 500 } });
});
await test("the limits: per_student an integer 0..100 else 20, per_day an integer 0..5000 else 500", () => {
  const a = (ask) => M.gateFromSetting({ ask }).ask;
  assert.deepEqual(a({ mode: "on", per_student: 0, per_day: 0 }), { mode: "on", per_student: 0, per_day: 0 }, "0 is allowed (lets nothing through)");
  assert.deepEqual(a({ mode: "on", per_student: 100, per_day: 5000 }), { mode: "on", per_student: 100, per_day: 5000 });
  assert.deepEqual(a({ mode: "on", per_student: 1, per_day: 1 }), { mode: "on", per_student: 1, per_day: 1 });
  for (const bad of [101, -1, 20.5, 0.5, "50", "20", null, true, NaN, Infinity, -Infinity, [5], { n: 5 }]) {
    assert.equal(a({ per_student: bad }).per_student, 20, `per_student ${String(bad)}`);
  }
  for (const bad of [5001, -1, 2.5, "500", null, false, NaN, Infinity]) {
    assert.equal(a({ per_day: bad }).per_day, 500, `per_day ${String(bad)}`);
  }
  assert.equal(a({ per_student: 1e2 }).per_student, 100, "1e2 is the integer 100");
  assert.equal(a({ per_day: 5000.0 }).per_day, 5000);
});
await test("the gate's query is unchanged: one select of key, value on the custom_tests row", async () => {
  M.__forgetGate();
  window.localStorage.clear();
  globalThis.__gateQueries = [];
  globalThis.__ctSetting = { key: "custom_tests", value: { enabled: true, ask: { mode: "testers", per_student: 0, per_day: 5000 } } };
  const g = await M.fetchCustomTestsGate();
  assert.deepEqual(globalThis.__gateQueries, [{ table: "app_settings", select: "key, value", eq: ["key", "custom_tests"], single: "maybeSingle" }]);
  assert.deepEqual(g, { state: "on", sharing: true, limits: LIMITS, ask: { mode: "testers", per_student: 0, per_day: 5000 } });
});
await test("the day's remembered 'on' is stored without ask", async () => {
  M.__forgetGate();
  window.localStorage.clear();
  globalThis.__ctSetting = { key: "custom_tests", value: { enabled: true, max_questions: 60, ask: { mode: "on" } } };
  const g = await M.fetchCustomTestsGate();
  assert.equal(g.ask.mode, "on", "the read itself carries ask");
  const stored = JSON.parse(window.localStorage.getItem(M.GATE_STORAGE_KEY));
  assert.equal(stored.day, today(Date.now()));
  assert.deepEqual(stored.gate, { state: "on", sharing: true, limits: { ...LIMITS, max_questions: 60 } });
  assert.equal("ask" in stored.gate, false);
  assert.ok(!window.localStorage.getItem(M.GATE_STORAGE_KEY).includes("ask"), "no trace of ask in storage");
});
await test("lastKnownGate() returns its gate without ask: this session's read, and the day's remembered 'on'", async () => {
  M.__forgetGate();
  globalThis.__ctSetting = { key: "custom_tests", value: { enabled: true, sharing: false, ask: { mode: "on", per_student: 5, per_day: 50 } } };
  const g = await M.fetchCustomTestsGate();
  assert.deepEqual(g.ask, { mode: "on", per_student: 5, per_day: 50 });
  assert.deepEqual(M.lastKnownGate(null), { state: "on", sharing: false, limits: LIMITS }, "the session's gate, without ask");
  assert.equal("ask" in M.lastKnownGate(null), false);
  // Storage path: even a stored gate that carries ask (an old build, a hand edit) is rebuilt without it.
  M.__forgetGate();
  const day = Date.now();
  const store = new Map();
  const s = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  s.setItem(M.GATE_STORAGE_KEY, JSON.stringify({ day: today(day), gate: { state: "on", sharing: true, limits: LIMITS, ask: { mode: "on", per_student: 20, per_day: 500 } } }));
  assert.deepEqual(M.lastKnownGate(s, day), { state: "on", sharing: true, limits: LIMITS });
  assert.equal("ask" in M.lastKnownGate(s, day), false);
  M.__forgetGate();
});

// ─── [2] the hook ───────────────────────────────────────────────────────────
console.log("\n[2] the hook keeps the last good gate");
function mountGate() {
  const qc = new M.QueryClient();
  const seen = [];
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = M.createRoot(container);
  function Probe() {
    seen.push(M.useCustomTestsGate());
    return null;
  }
  root.render(M.createElement(M.QueryClientProvider, { client: qc }, M.createElement(Probe)));
  const state = () => qc.getQueryState(M.ctKeys.gate());
  return {
    qc,
    seen,
    last: () => seen[seen.length - 1],
    failures: () => state()?.fetchFailureCount ?? 0,
    stop() {
      root.unmount();
      qc.clear();
      container.remove();
    },
  };
}
await test("a later re-read that fails keeps the last good gate, ask included", async () => {
  M.__forgetGate();
  window.localStorage.clear();
  globalThis.__ctSettingThrow = false;
  globalThis.__ctSetting = { key: "custom_tests", value: { enabled: true, ask: { mode: "testers", per_student: 7, per_day: 70 } } };
  const ui = mountGate();
  try {
    await until(() => ui.last()?.state === "on", "the first read");
    const good = ui.last();
    assert.deepEqual(good.ask, { mode: "testers", per_student: 7, per_day: 70 });
    globalThis.__ctSettingThrow = true;
    void ui.qc.refetchQueries({ queryKey: M.ctKeys.gate() });
    await until(() => ui.failures() >= 1, "the re-read to fail");
    await tick(20);
    assert.deepEqual(ui.last(), good, "the screen keeps the last good gate");
    assert.deepEqual(ui.last().ask, { mode: "testers", per_student: 7, per_day: 70 }, "ask included");
  } finally {
    ui.stop();
    globalThis.__ctSettingThrow = false;
  }
});
await test("a first read that fails stands in the day's 'on' (or this session's) without ask: no button before a read succeeds", async () => {
  // The day's remembered "on", even one stored with ask by hand.
  M.__forgetGate();
  window.localStorage.setItem(M.GATE_STORAGE_KEY, JSON.stringify({ day: today(Date.now()), gate: { state: "on", sharing: true, limits: LIMITS, ask: { mode: "on" } } }));
  globalThis.__ctSettingThrow = true;
  let ui = mountGate();
  try {
    await until(() => ui.failures() >= 1 && ui.last()?.state === "on", "the stand-in gate");
    assert.deepEqual(ui.last(), { state: "on", sharing: true, limits: LIMITS });
  } finally {
    ui.stop();
  }
  // This session read ask before; a fresh page whose first read fails does not show it.
  globalThis.__ctSettingThrow = false;
  globalThis.__ctSetting = { key: "custom_tests", value: { ask: { mode: "on" } } };
  assert.equal((await M.fetchCustomTestsGate()).ask.mode, "on");
  globalThis.__ctSettingThrow = true;
  ui = mountGate();
  try {
    await until(() => ui.failures() >= 1 && ui.last()?.state === "on", "the session's gate");
    assert.equal("ask" in ui.last(), false);
    assert.equal(M.askButton({ gate: ui.last(), signedIn: false, role: null, tester: null, atTestLimit: false }).button, "hidden");
  } finally {
    ui.stop();
    globalThis.__ctSettingThrow = false;
    M.__forgetGate();
    window.localStorage.clear();
  }
});

// ─── [3] settings.ts ────────────────────────────────────────────────────────
console.log("\n[3] settings and the button");
const ON = (ask, extra = {}) => ({ state: "on", sharing: true, limits: LIMITS, ...(ask === undefined ? {} : { ask }), ...extra });
const A = (mode) => ({ mode, per_student: 20, per_day: 500 });
await test("readAskSettings is 6.1's reading; askSettings needs a gate that is on and carries ask", () => {
  assert.deepEqual(M.readAskSettings(undefined), DEFAULT_ASK);
  assert.deepEqual(M.readAskSettings({ mode: "testers", per_student: 100, per_day: 0 }), { mode: "testers", per_student: 100, per_day: 0 });
  assert.deepEqual(M.readAskSettings({ mode: "on", per_student: 101, per_day: 5001 }), { mode: "on", per_student: 20, per_day: 500 });
  assert.deepEqual(M.askSettings(ON(A("on"))), A("on"));
  assert.equal(M.askSettings(ON(undefined)), null, "no ask part");
  for (const state of ["loading", "absent", "off"]) assert.equal(M.askSettings(ON(A("on"), { state })), null, state);
  assert.equal(M.askSettings(null), null);
  assert.equal(M.askSettings(undefined), null);
  assert.deepEqual(M.askSettings(ON({ mode: "maybe", per_student: -3 })), { mode: "off", per_student: 20, per_day: 500 }, "a hand-built gate is read again");
});
await test("9.1, mode on: every student and guests; never a creator; drawn off at the test limit; no status call", () => {
  const b = (input) => M.askButton({ gate: ON(A("on")), signedIn: true, role: "student", tester: null, atTestLimit: false, ...input });
  assert.deepEqual(b({ signedIn: false, role: null }), { button: "shown", callStatus: false, settled: true }, "a guest");
  assert.deepEqual(b({ signedIn: false, role: "guest" }), { button: "shown", callStatus: false, settled: true });
  assert.deepEqual(b({ signedIn: false, role: "student" }), { button: "shown", callStatus: false, settled: true }, "signed out is a guest whatever a stale bank says");
  assert.deepEqual(b({}), { button: "shown", callStatus: false, settled: true }, "a student");
  assert.deepEqual(b({ tester: false }), { button: "shown", callStatus: false, settled: true }, "the tester list is not asked in mode on");
  assert.deepEqual(b({ atTestLimit: true }), { button: "drawn_off", callStatus: false, settled: true });
  assert.deepEqual(b({ role: "creator" }), { button: "hidden", callStatus: false, settled: true });
  assert.deepEqual(b({ role: "creator", atTestLimit: true }), { button: "hidden", callStatus: false, settled: true });
  assert.deepEqual(b({ role: null }), { button: "hidden", callStatus: false, settled: false }, "signed in, role not known: may be a creator, wait");
  assert.deepEqual(b({ role: "guest" }), { button: "hidden", callStatus: false, settled: false }, "signed in with a guest's bank: wait for the bank");
});
await test("9.1, mode testers: a signed-in student on the list, learnt from ct_ask_status (called only then)", () => {
  const b = (input) => M.askButton({ gate: ON(A("testers")), signedIn: true, role: "student", tester: null, atTestLimit: false, ...input });
  assert.deepEqual(b({}), { button: "hidden", callStatus: true, settled: false }, "the status has not answered: hidden, call it, wait");
  assert.deepEqual(b({ tester: true }), { button: "shown", callStatus: true, settled: true });
  assert.deepEqual(b({ tester: true, atTestLimit: true }), { button: "drawn_off", callStatus: true, settled: true });
  assert.deepEqual(b({ tester: false }), { button: "hidden", callStatus: true, settled: true }, "not a tester (or the call failed)");
  assert.deepEqual(b({ signedIn: false, role: null, tester: true }), { button: "hidden", callStatus: false, settled: true }, "a guest: never, and no call");
  assert.deepEqual(b({ role: "creator", tester: true }), { button: "hidden", callStatus: false, settled: true }, "a creator: never, and no call");
  assert.deepEqual(b({ role: null }), { button: "hidden", callStatus: false, settled: false }, "role not known: no call yet");
});
await test("9.1, nobody: mode off, no ask part, the gate not on, nothing read yet", () => {
  for (const who of [{ signedIn: false, role: null }, { signedIn: true, role: "student" }, { signedIn: true, role: "creator" }]) {
    for (const tester of [null, true, false]) {
      const base = { ...who, tester, atTestLimit: false };
      assert.deepEqual(M.askButton({ ...base, gate: ON(A("off")) }), { button: "hidden", callStatus: false, settled: true }, "mode off");
      assert.deepEqual(M.askButton({ ...base, gate: ON(undefined) }), { button: "hidden", callStatus: false, settled: true }, "no ask part");
      assert.deepEqual(M.askButton({ ...base, gate: ON(A("on"), { state: "off" }) }), { button: "hidden", callStatus: false, settled: true }, "custom tests off");
      assert.deepEqual(M.askButton({ ...base, gate: ON(A("on"), { state: "absent" }) }), { button: "hidden", callStatus: false, settled: true }, "absent");
      assert.deepEqual(M.askButton({ ...base, gate: M.CT_GATE_LOADING }), { button: "hidden", callStatus: false, settled: false }, "no read yet");
      assert.deepEqual(M.askButton({ ...base, gate: null }), { button: "hidden", callStatus: false, settled: false });
    }
  }
});

// ─── [4] api.ts ─────────────────────────────────────────────────────────────
console.log("\n[4] the two wrappers");
let clock = Date.now();
const realNow = Date.now;
Date.now = () => clock;
const later = (ms) => { clock += ms; };
const MISSING = { data: null, error: { code: "PGRST202", message: "Could not find the function public.ct_ask_status without parameters in the schema cache" }, status: 404 };
await test("ctAskStatus() is call('ct_ask_status', undefined); ctAskNote(keys) is call('ct_ask_note', {p_keys})", async () => {
  later(10 * 60_000);
  globalThis.__rpcCalls = [];
  const status = { ok: true, mode: "testers", on_for_me: true, left: 20, stop: null };
  globalThis.__rpc = async (fn) => ({ data: fn === "ct_ask_status" ? status : { ok: true, counted: 2 }, error: null, status: 200 });
  assert.deepEqual(await M.ctAskStatus(), status);
  assert.deepEqual(await M.ctAskNote(["phone:handoff", "phone:phone_only"]), { ok: true, counted: 2 });
  assert.deepEqual(globalThis.__rpcCalls, [["ct_ask_status", undefined], ["ct_ask_note", { p_keys: ["phone:handoff", "phone:phone_only"] }]]);
  // A refusal is a value, as from every wrapper.
  globalThis.__rpc = async () => ({ data: { ok: false, reason: "note_limit" }, error: null, status: 200 });
  assert.deepEqual(await M.ctAskNote(["phone:held_back"]), { ok: false, reason: "note_limit" });
});
await test("an empty list is never sent", async () => {
  globalThis.__rpcCalls = [];
  assert.equal(await M.ctAskNote([]), null);
  assert.deepEqual(globalThis.__rpcCalls, []);
});
await test("no such function (the SQL not pasted) is null, never an error, and is not asked again for five minutes", async () => {
  later(10 * 60_000);
  for (const missing of [MISSING, { data: null, error: { code: "42883", message: "function public.ct_ask_note(text[]) does not exist" }, status: 404 }]) {
    later(10 * 60_000);
    globalThis.__rpcCalls = [];
    globalThis.__rpc = async () => missing;
    assert.equal(await M.ctAskStatus(), null);
    assert.equal(await M.ctAskNote(["phone:handoff"]), null);
    assert.equal(globalThis.__rpcCalls.length, 2);
    later(4 * 60_000);
    assert.equal(await M.ctAskStatus(), null);
    assert.equal(await M.ctAskNote(["phone:handoff"]), null);
    assert.equal(globalThis.__rpcCalls.length, 2, "not asked again inside five minutes");
    later(61_000);
    const status = { ok: true, mode: "on", on_for_me: true, left: 3, stop: null };
    globalThis.__rpc = async (fn) => ({ data: fn === "ct_ask_status" ? status : { ok: true, counted: 1 }, error: null, status: 200 });
    assert.deepEqual(await M.ctAskStatus(), status, "asked again after five minutes");
    assert.deepEqual(await M.ctAskNote(["phone:handoff"]), { ok: true, counted: 1 });
    assert.equal(globalThis.__rpcCalls.length, 4);
  }
});
await test("each function's 'missing' is its own; any other failure throws a CtApiError as every wrapper does", async () => {
  later(10 * 60_000);
  globalThis.__rpcCalls = [];
  globalThis.__rpc = async (fn) => (fn === "ct_ask_status" ? MISSING : { data: { ok: true, counted: 1 }, error: null, status: 200 });
  assert.equal(await M.ctAskStatus(), null);
  assert.deepEqual(await M.ctAskNote(["phone:handoff"]), { ok: true, counted: 1 }, "ct_ask_note is still asked");
  later(10 * 60_000);
  globalThis.__rpc = async () => ({ data: null, error: { code: "28000", message: "not signed in" }, status: 401 });
  await assert.rejects(() => M.ctAskStatus(), (e) => e.name === "CtApiError" && e.kind === "auth");
  globalThis.__rpc = async () => { throw new TypeError("Failed to fetch"); };
  await assert.rejects(() => M.ctAskNote(["phone:handoff"]), (e) => e.name === "CtApiError" && e.kind === "network");
});
Date.now = realNow;

// ─── [5] routes ─────────────────────────────────────────────────────────────
console.log("\n[5] routes");
await test("the hub's ?ask=1 and the builder's ask=1", () => {
  assert.equal(M.ctRoutes.hub(), "/custom-tests");
  assert.equal(M.ctRoutes.hub({}), "/custom-tests");
  assert.equal(M.ctRoutes.hub({ ask: false }), "/custom-tests");
  assert.equal(M.ctRoutes.hub({ ask: true }), "/custom-tests?ask=1");
  assert.equal(M.ctRoutes.builder({ step: "setup", ask: true }), "/custom-tests/new?step=setup&ask=1", "contract 9.3");
  assert.equal(M.ctRoutes.builder({ step: "setup" }), "/custom-tests/new?step=setup");
  assert.equal(M.ctRoutes.builder({ step: "setup", ask: false }), "/custom-tests/new?step=setup");
  assert.equal(M.ctRoutes.builder({ ask: true }), "/custom-tests/new?ask=1");
  assert.equal(M.ctRoutes.builder(), "/custom-tests/new");
  assert.equal(new URL(`http://x${M.ctRoutes.hub({ ask: true })}`).searchParams.get(T.ASK_URL_PARAM), "1");
});

// (integration) src/App.tsx reads the route patterns from routes.ts, so whatever routes.ts imports at run time
// is in the app's FIRST chunk: every page of the site loads it. One import of ask/types.ts from routes.ts once
// carried the feature's constants (about 8 kB) into every first load, switch On or Off. ASK_URL_PARAM is defined
// in routes.ts for that reason (ask/types.ts re-exports it). esbuild's own graph of src/main.tsx says what the
// first chunk holds; the second run puts the import back and must be caught.
async function firstChunkInputs(rewriteRoutes) {
  const fs = await import("node:fs");
  const assets = Object.fromEntries([".css", ".png", ".jpg", ".jpeg", ".svg", ".webp", ".gif", ".ico", ".woff", ".woff2", ".ttf", ".md", ".txt"].map((x) => [x, "empty"]));
  const r = await build({
    entryPoints: [resolve(ROOT, "src/main.tsx")],
    bundle: true,
    splitting: true,
    format: "esm",
    outdir: resolve(ROOT, ".ct-ask-first-chunk-out"),
    write: false,
    metafile: true,
    packages: "external",
    jsx: "automatic",
    alias: { "@": resolve(ROOT, "src") },
    loader: assets,
    logLevel: "silent",
    plugins: [
      {
        name: "first-chunk",
        setup(b) {
          // Vite's own import forms ("./x.svg?react", "./notes.md?raw") are not esbuild's: leave them outside.
          b.onResolve({ filter: /\?/ }, (args) => ({ path: args.path, external: true }));
          if (rewriteRoutes) {
            b.onLoad({ filter: /src[\\/]lib[\\/]customTests[\\/]routes\.ts$/ }, (args) => ({ contents: rewriteRoutes(fs.readFileSync(args.path, "utf8").replace(/\r\n/g, "\n")), loader: "ts" }));
          }
        },
      },
    ],
  });
  const outs = r.metafile.outputs;
  const norm = (p) => p.replace(/\\/g, "/");
  const [entryOut] = Object.entries(outs).find(([, o]) => o.entryPoint && norm(o.entryPoint).endsWith("src/main.tsx"));
  const eager = new Set();
  const seen = new Set();
  const walk = (name) => {
    if (seen.has(name)) return;
    seen.add(name);
    for (const i of Object.keys(outs[name].inputs)) eager.add(norm(i));
    for (const imp of outs[name].imports) if (!imp.external && imp.kind === "import-statement") walk(imp.path);
  };
  walk(entryOut);
  return [...eager];
}
const OF_THE_FEATURE = /^src\/(lib\/customTests\/ask|components\/ctAsk)\//;

await test("(integration) the app's first chunk holds nothing of the feature: routes.ts imports nothing from ask/ at run time", async () => {
  const eager = await firstChunkInputs(null);
  assert.ok(eager.includes("src/App.tsx") && eager.includes("src/lib/customTests/routes.ts"), `the graph is the app's: ${eager.length} files, routes.ts among them`);
  assert.deepEqual(eager.filter((p) => OF_THE_FEATURE.test(p)), [], "files of the feature in the first chunk");
  assert.equal(T.ASK_URL_PARAM, "ask", "ask/types.ts still hands the flag out (re-exported from routes.ts)");
});

await test("(integration) that check bites: routes.ts importing ask/types.ts puts it in the first chunk", async () => {
  const eager = await firstChunkInputs((text) => `${text}\nimport { ASK_SPEC_STORAGE_KEY } from "./ask/types";\nexport const FIRST_CHUNK_MUTANT = ASK_SPEC_STORAGE_KEY;\n`);
  assert.deepEqual(eager.filter((p) => OF_THE_FEATURE.test(p)), ["src/lib/customTests/ask/types.ts"]);
});

// (final review) The screen suites write a 3-5 MB bundle beside package.json and delete it when they end; a
// run that is killed (a mutant child at its time limit, Ctrl-C) leaves it, and the owner commits every pending
// file in one go. Git must never see those files.
await test("(final review) a screen suite's bundle can never be committed: .gitignore holds its name pattern", async () => {
  const fs = await import("node:fs");
  const lines = fs.readFileSync(resolve(ROOT, ".gitignore"), "utf8").replace(/\r\n/g, "\n").split("\n").map((l) => l.trim());
  assert.ok(lines.includes(".ct-screen-*.bundle.mjs"), "the pattern .ct-screen-*.bundle.mjs is a line of .gitignore");
  const helper = fs.readFileSync(resolve(ROOT, "src/__tests__/helpers/customTestsScreen.mjs"), "utf8");
  assert.ok(helper.includes("`.ct-screen-${name}.bundle.mjs`"), "the helper still writes its bundles under that pattern (if the name changes, .gitignore changes with it)");
});

// ─── [6] askCall ────────────────────────────────────────────────────────────
console.log("\n[6] askCall against the real FunctionsClient");
const fnClient = new FunctionsClient("http://localhost/functions/v1", { customFetch: (url, init) => globalThis.__fetch(url, init) });
globalThis.__invoke = (name, opts) => fnClient.invoke(name, opts);
let sent = [];
globalThis.__fetch = async () => { throw new Error("no fetch set"); };
const VERSION = { "x-custom-test-ask-version": T.ASK_FUNCTION_VERSION };
const json = (status, body, headers = {}) => async (url, init) => {
  sent.push({ url, init });
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...VERSION, ...headers } });
};
const raw = (status, text, type) => async (url, init) => {
  sent.push({ url, init });
  return new Response(text, { status, headers: { "Content-Type": type, ...VERSION } });
};
const REQUEST = {
  today: "2026-12-10",
  exam: "SSC MTS",
  exams: ["SSC MTS", "JEE Main"],
  outline: ["1  Numerical and Mathematical Ability [quant, maths]", "2    Percentage"],
  known: { everything: false, topics: ["Percentage"], except: [], questions: 20, time: { kind: "total_minutes", value: 15 }, mode: null, history: null, paper_type: null, years: [], answer_type: null },
  asked: null,
  message: "profit loss bhi add karo",
};
const PARSE = { intent: "build", topics: { change: "add", all: false, lines: [{ line: 2, name: "Percentage" }], except: [] }, questions: 20 };
async function ask(fetcher, opts) {
  M.forgetAskStop();
  sent = [];
  globalThis.__fetch = fetcher;
  const reply = await within(M.askCall(REQUEST, opts), 3000, "askCall");
  return reply;
}
await test("one request: POST to custom-test-ask with the request as its JSON body", async () => {
  const reply = await ask(json(200, { ok: true, parse: PARSE, left: 19, stop: null }));
  assert.deepEqual(reply, { ok: true, parse: PARSE, left: 19, stop: null });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, "http://localhost/functions/v1/custom-test-ask");
  assert.equal(sent[0].init.method, "POST");
  assert.deepEqual(JSON.parse(sent[0].init.body), REQUEST);
  assert.equal(sent[0].init.headers["Content-Type"], "application/json");
  assert.ok(sent[0].init.signal instanceof AbortSignal, "the request carries a signal");
});
await test("4.3, every row: each code with its own status comes back as that code", async () => {
  const rows = [
    ["signed_out", 401],
    ["bad_request", 400],
    ["off", 403],
    ["test_limit", 403],
    ["daily_limit", 429],
    ["site_limit", 429],
    ["ai_busy", 502],
    ["ai_failed", 502],
  ];
  assert.deepEqual(Object.fromEntries(rows), T.ASK_REPLY_STATUS, "the table is the contract's");
  for (const [code, status] of rows) {
    const reply = await ask(json(status, { ok: false, code }));
    assert.deepEqual(reply, { ok: false, code }, code);
    assert.equal(sent.length, 1, `${code}: one request`);
  }
  // A counted failure carries left and stop; doors 5 and 6 carry neither.
  assert.deepEqual(await ask(json(502, { ok: false, code: "ai_busy", left: 3, stop: null })), { ok: false, code: "ai_busy", left: 3, stop: null });
  assert.deepEqual(await ask(json(502, { ok: false, code: "ai_failed", left: 0, stop: "daily_limit" })), { ok: false, code: "ai_failed", left: 0, stop: "daily_limit" });
  const bare = await ask(json(502, { ok: false, code: "ai_failed" }));
  assert.deepEqual(bare, { ok: false, code: "ai_failed" });
  assert.equal("left" in bare, false);
  // A refusal never carries them: dropped if a reply adds them.
  assert.deepEqual(await ask(json(403, { ok: false, code: "off", left: 5, stop: null })), { ok: false, code: "off" });
  // A reading with a stop.
  assert.deepEqual(await ask(json(200, { ok: true, parse: { intent: "unclear" }, left: 0, stop: "site_limit" })), { ok: true, parse: { intent: "unclear" }, left: 0, stop: "site_limit" });
});
await test("any 401 is signed out without reading the body: the gateway's (no body) and the function's", async () => {
  let read = 0;
  const gateway401 = async (url, init) => {
    sent.push({ url, init });
    return { ok: false, status: 401, headers: new Headers(), json: async () => { read++; throw new SyntaxError("Unexpected end of JSON input"); }, text: async () => { read++; return ""; } };
  };
  assert.deepEqual(await ask(gateway401), { ok: false, code: "signed_out" });
  assert.equal(read, 0, "the body is not read");
  assert.equal(sent.length, 1);
  // A 401 whose body says something else is still signed out.
  assert.deepEqual(await ask(json(401, { ok: false, code: "ai_busy", left: 2, stop: null })), { ok: false, code: "signed_out" });
  assert.deepEqual(await ask(raw(401, "", "text/plain")), { ok: false, code: "signed_out" });
});
await test("a network error, a body that is not JSON, a function never deployed: ai_failed", async () => {
  const offline = async (url, init) => { sent.push({ url, init }); throw new TypeError("Failed to fetch"); };
  assert.deepEqual(await ask(offline), { ok: false, code: "ai_failed" });
  assert.equal(sent.length, 1, "not sent again by itself");
  assert.deepEqual(await ask(raw(502, "<html>Bad gateway</html>", "text/html")), { ok: false, code: "ai_failed" });
  assert.deepEqual(await ask(raw(503, "{not json", "application/json")), { ok: false, code: "ai_failed" });
  assert.deepEqual(await ask(raw(200, "hello", "text/plain")), { ok: false, code: "ai_failed" }, "a 200 that is not JSON");
  assert.deepEqual(await ask(raw(200, "{not json", "application/json")), { ok: false, code: "ai_failed" }, "a 200 whose JSON does not parse");
  assert.deepEqual(await ask(raw(200, JSON.stringify({ ok: true, parse: PARSE, left: 1, stop: null }), "text/plain")), { ok: false, code: "ai_failed" }, "only a JSON reply counts");
  assert.deepEqual(await ask(json(404, { code: "NOT_FOUND", message: "Requested function was not found" })), { ok: false, code: "ai_failed" });
  assert.deepEqual(await ask(json(500, { error: { code: "boom", message: "x" } })), { ok: false, code: "ai_failed" });
  // invoke itself throwing, or answering nothing, is still no throw.
  const saved = globalThis.__invoke;
  globalThis.__invoke = async () => { throw new Error("invoke blew up"); };
  assert.deepEqual(await ask(json(200, {})), { ok: false, code: "ai_failed" });
  globalThis.__invoke = async () => undefined;
  assert.deepEqual(await ask(json(200, {})), { ok: false, code: "ai_failed" });
  globalThis.__invoke = saved;
  // A request JSON cannot carry: no throw.
  const circular = { ...REQUEST };
  circular.self = circular;
  M.forgetAskStop();
  globalThis.__fetch = json(200, { ok: true, parse: PARSE, left: 1, stop: null });
  assert.deepEqual(await within(M.askCall(circular), 3000, "askCall"), { ok: false, code: "ai_failed" });
});
await test("a 200 of the wrong shape is ai_failed", async () => {
  const wrong = [
    { ok: true },
    { ok: true, parse: null, left: 1, stop: null },
    { ok: true, parse: [], left: 1, stop: null },
    { ok: true, parse: {}, left: 1, stop: null },
    { ok: true, parse: { intent: "chat" }, left: 1, stop: null },
    { ok: true, parse: { intent: "build" }, left: -1, stop: null },
    { ok: true, parse: { intent: "build" }, left: 2.5, stop: null },
    { ok: true, parse: { intent: "build" }, left: "3", stop: null },
    { ok: true, parse: { intent: "build" }, stop: null },
    { ok: true, parse: { intent: "build" }, left: 1 },
    { ok: true, parse: { intent: "build" }, left: 1, stop: "weekly_limit" },
    { ok: "true", parse: { intent: "build" }, left: 1, stop: null },
    { ok: false, code: "off" },
    [{ ok: true, parse: { intent: "build" }, left: 1, stop: null }],
    null,
    "ok",
    7,
  ];
  for (const body of wrong) assert.deepEqual(await ask(json(200, body)), { ok: false, code: "ai_failed" }, JSON.stringify(body));
  for (const intent of T.ASK_INTENTS) assert.equal((await ask(json(200, { ok: true, parse: { intent }, left: 1, stop: null }))).ok, true, intent);
});
await test("a failure whose status is not its code's, or an unknown code, is ai_failed", async () => {
  const wrong = [
    [403, { ok: false, code: "daily_limit" }],
    [429, { ok: false, code: "off" }],
    [400, { ok: false, code: "test_limit" }],
    [500, { ok: false, code: "ai_failed" }],
    [502, { ok: false, code: "bad_request" }],
    [403, { ok: false, code: "nope" }],
    [403, { ok: false, code: "toString" }],
    [403, { ok: true, code: "off" }],
    [403, { ok: false }],
    [403, { code: "off" }],
    [502, { ok: false, code: "ai_busy", left: -1, stop: null }],
    [502, { ok: false, code: "ai_busy", left: 1, stop: "monthly" }],
  ];
  for (const [status, body] of wrong) assert.deepEqual(await ask(json(status, body)), { ok: false, code: "ai_failed" }, `${status} ${JSON.stringify(body)}`);
});
await test("the wait: it gives up after ASK_PHONE_WAIT_MS (the function's budget plus four seconds), aborts the request, sends nothing more", async () => {
  assert.equal(T.ASK_PHONE_WAIT_MS, 12000);
  assert.equal(T.ASK_PHONE_WAIT_MS, T.ASK_BUDGET_MS + 4000);
  const timers = [];
  let seq = 0;
  globalThis.setTimeout = (fn, ms) => { const t = { id: ++seq, fn, ms, cleared: false }; timers.push(t); return t.id; };
  globalThis.clearTimeout = (id) => { const t = timers.find((x) => x.id === id); if (t) t.cleared = true; };
  let signal = null;
  try {
    M.forgetAskStop();
    sent = [];
    globalThis.__fetch = (url, init) => {
      sent.push({ url, init });
      signal = init.signal;
      // A request that never answers until it is aborted.
      return new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(Object.assign(new Error("The operation was aborted."), { name: "AbortError" }))));
    };
    let settled = false;
    const pending = M.askCall(REQUEST).then((r) => { settled = true; return r; });
    await tick(10);
    const wait = timers.filter((t) => !t.cleared && t.ms === T.ASK_PHONE_WAIT_MS);
    assert.equal(wait.length, 1, `one timer of ${T.ASK_PHONE_WAIT_MS} ms (timers: ${timers.map((t) => t.ms).join(", ")})`);
    assert.deepEqual(timers.filter((t) => !t.cleared).map((t) => t.ms), [T.ASK_PHONE_WAIT_MS], "no other timer: nothing gives up earlier");
    assert.equal(settled, false, "still waiting before the time is up");
    assert.equal(signal.aborted, false);
    wait[0].fn();
    const reply = await within(pending, 2000, "after the wait");
    assert.deepEqual(reply, { ok: false, code: "ai_failed" });
    assert.equal(signal.aborted, true, "the request is aborted");
    assert.equal(sent.length, 1, "never sent twice by itself");
  } finally {
    globalThis.setTimeout = realSetTimeout;
    globalThis.clearTimeout = realClearTimeout;
  }
  // An answer in time clears the timer.
  const before = [];
  globalThis.setTimeout = (fn, ms) => { const t = { fn, ms, cleared: false, id: before.length + 1 }; before.push(t); return t.id; };
  globalThis.clearTimeout = (id) => { const t = before[id - 1]; if (t) t.cleared = true; };
  try {
    assert.equal((await ask(json(200, { ok: true, parse: PARSE, left: 1, stop: null }))).ok, true);
    assert.ok(before.filter((t) => t.ms === T.ASK_PHONE_WAIT_MS).every((t) => t.cleared), "the timer is cleared once answered");
  } finally {
    globalThis.setTimeout = realSetTimeout;
    globalThis.clearTimeout = realClearTimeout;
  }
});
await test("the caller's abort: ai_failed at once, the request aborted; an abort before the call sends nothing", async () => {
  let signal = null;
  const hang = (url, init) => {
    sent.push({ url, init });
    signal = init.signal;
    return new Promise(() => {}); // ignores the abort: the phone must not wait for it
  };
  const caller = new AbortController();
  M.forgetAskStop();
  sent = [];
  globalThis.__fetch = hang;
  const pending = within(M.askCall(REQUEST, { signal: caller.signal }), 2000, "askCall after abort");
  await tick(10);
  caller.abort();
  assert.deepEqual(await pending, { ok: false, code: "ai_failed" });
  assert.equal(signal.aborted, true, "the request's own signal is aborted");
  assert.equal(sent.length, 1);
  const gone = new AbortController();
  gone.abort();
  assert.deepEqual(await ask(json(200, { ok: true, parse: PARSE, left: 1, stop: null }), { signal: gone.signal }), { ok: false, code: "ai_failed" });
  assert.equal(sent.length, 0, "an already aborted call sends nothing");
});

// ─── [7] stop calling for today ─────────────────────────────────────────────
console.log("\n[7] stop calling for today");
await test("after a stop or off / test_limit / daily_limit / site_limit, no further call goes out today", async () => {
  const stops = [
    [json(200, { ok: true, parse: PARSE, left: 0, stop: "daily_limit" }), "daily_limit"],
    [json(200, { ok: true, parse: PARSE, left: 0, stop: "site_limit" }), "site_limit"],
    [json(403, { ok: false, code: "off" }), "off"],
    [json(403, { ok: false, code: "test_limit" }), "test_limit"],
    [json(429, { ok: false, code: "daily_limit" }), "daily_limit"],
    [json(429, { ok: false, code: "site_limit" }), "site_limit"],
    [json(502, { ok: false, code: "ai_busy", left: 0, stop: "site_limit" }), "site_limit"],
    [json(502, { ok: false, code: "ai_failed", left: 0, stop: "daily_limit" }), "daily_limit"],
  ];
  assert.deepEqual([...M.ASK_HELD].sort(), ["daily_limit", "off", "site_limit", "test_limit"]);
  for (const [fetcher, held] of stops) {
    await ask(fetcher);
    assert.equal(sent.length, 1);
    assert.equal(M.askStopToday(), held);
    sent = [];
    globalThis.__fetch = json(200, { ok: true, parse: PARSE, left: 5, stop: null });
    assert.deepEqual(await within(M.askCall(REQUEST), 2000, "held"), { ok: false, code: held }, held);
    assert.deepEqual(await within(M.askCall(REQUEST), 2000, "held"), { ok: false, code: held });
    assert.equal(sent.length, 0, `${held}: no request`);
  }
});
await test("not a stop: a reading with stop null, signed_out, bad_request, a counted failure without a stop, ai_failed", async () => {
  const goOn = [
    json(200, { ok: true, parse: PARSE, left: 4, stop: null }),
    json(401, { ok: false, code: "signed_out" }),
    json(400, { ok: false, code: "bad_request" }),
    json(502, { ok: false, code: "ai_busy", left: 4, stop: null }),
    json(502, { ok: false, code: "ai_busy" }),
    json(502, { ok: false, code: "ai_failed" }),
    json(200, { ok: true, parse: PARSE, left: 4, stop: "bogus" }),
  ];
  for (const fetcher of goOn) {
    await ask(fetcher);
    assert.equal(M.askStopToday(), null);
    sent = [];
    globalThis.__fetch = json(200, { ok: true, parse: PARSE, left: 3, stop: null });
    assert.equal((await within(M.askCall(REQUEST), 2000, "next")).ok, true);
    assert.equal(sent.length, 1, "the next message goes");
  }
});
await test("the first stop of the day stands; a new day forgets it", async () => {
  await ask(json(429, { ok: false, code: "daily_limit" }));
  assert.equal(M.askStopToday(), "daily_limit");
  assert.equal(M.askStopToday(Date.now()), "daily_limit");
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(0, 0, 1, 0);
  assert.equal(M.askStopToday(tomorrow.getTime()), null, "tomorrow is a new day");
  assert.equal(M.askStopToday(), null, "and the memory is gone");
});
await test("the memory belongs to one account: another sign-in or a sign-out forgets it; a token refresh does not", async () => {
  const emit = (event, session) => { for (const cb of globalThis.__authCbs) cb(event, session); };
  // askCall has run, so the service is watching.
  emit("INITIAL_SESSION", { user: { id: "student-a" } });
  await ask(json(429, { ok: false, code: "daily_limit" }));
  emit("TOKEN_REFRESHED", { user: { id: "student-a" } });
  emit("SIGNED_IN", { user: { id: "student-a" } });
  assert.equal(M.askStopToday(), "daily_limit", "the same student");
  emit("SIGNED_IN", { user: { id: "student-b" } });
  assert.equal(M.askStopToday(), null, "another student");
  sent = [];
  globalThis.__fetch = json(429, { ok: false, code: "site_limit" });
  await within(M.askCall(REQUEST), 2000, "b");
  assert.equal(M.askStopToday(), "site_limit");
  emit("SIGNED_OUT", null);
  assert.equal(M.askStopToday(), null, "signed out");
  await tick(20); // the hook's own listener defers its work
});

// ─── [8] contract 7.3: may this message go to AI reading? ───────────────────
console.log("\n[8] may this message go to AI reading");
await test("askMayCall: signed in, on_for_me with left > 0 and no stop, and nothing learnt since", () => {
  const S = (over = {}) => ({ ok: true, mode: "on", on_for_me: true, left: 5, stop: null, ...over });
  const may = (input) => M.askMayCall({ signedIn: true, status: S(), learnt: null, ...input });
  assert.deepEqual(may({}), { ok: true });
  assert.deepEqual(may({ status: S({ left: 1 }) }), { ok: true });
  assert.deepEqual(may({ status: S({ mode: "testers" }) }), { ok: true });
  assert.deepEqual(may({ signedIn: false }), { ok: false, why: "signed_out" });
  assert.deepEqual(may({ signedIn: false, learnt: "daily_limit" }), { ok: false, why: "signed_out" }, "signed out first: not a held_back");
  for (const learnt of M.ASK_HELD) assert.deepEqual(may({ learnt }), { ok: false, why: learnt }, `learnt ${learnt}`);
  assert.deepEqual(may({ status: S({ on_for_me: false, left: 0 }) }), { ok: false, why: "off" });
  assert.deepEqual(may({ status: S({ on_for_me: false, left: 3 }) }), { ok: false, why: "off" }, "on_for_me false is off whatever left says");
  assert.deepEqual(may({ status: S({ left: 0, stop: "daily_limit" }) }), { ok: false, why: "daily_limit" });
  assert.deepEqual(may({ status: S({ left: 0, stop: "site_limit" }) }), { ok: false, why: "site_limit" });
  assert.deepEqual(may({ status: S({ left: 2, stop: "site_limit" }) }), { ok: false, why: "site_limit" }, "a stop holds even with left");
  assert.deepEqual(may({ status: S({ left: 0 }) }), { ok: false, why: "no_status" }, "left 0 with no stop is not a usable answer");
  for (const status of [null, undefined, { ok: false, reason: "not_enabled" }, S({ left: -1 }), S({ left: 1.5 }), S({ on_for_me: "yes" }), S({ mode: "maybe" }), S({ stop: "weekly" }), { ...S(), ok: "true" }, "x"]) {
    assert.deepEqual(may({ status }), { ok: false, why: "no_status" }, JSON.stringify(status));
  }
  assert.equal(M.isAskStatus(S()), true);
  assert.equal(M.isAskStatus(S({ left: 0, stop: "daily_limit", on_for_me: true })), true);
});

// ─── [10] (review) a hostile second pass ────────────────────────────────────
console.log("\n[10] (review) edge cases a second reader tried");
/** One held-back reply per request, in the order the requests go out; each waits for its release(). */
function deferredFetch(replies) {
  const gates = replies.map(([status, body]) => {
    let release;
    const go = new Promise((r) => (release = r));
    return { status, body, go, release: () => release() };
  });
  let n = 0;
  globalThis.__fetch = async (url, init) => {
    const g = gates[n++];
    sent.push({ url, init });
    await g.go;
    return new Response(JSON.stringify(g.body), { status: g.status, headers: { "Content-Type": "application/json", ...VERSION } });
  };
  return gates;
}
/** Wait (real time) until `check` holds; never trusts a patched Date.now. */
async function waitFor(check, label) {
  for (let i = 0; i < 400; i++) {
    if (check()) return;
    await tick(5);
  }
  throw new Error(`timed out waiting for ${label}`);
}
/**
 * within(), for a call left pending while the case does other things: if the
 * case fails first, the call's own timeout must not crash the run (a mutant
 * run has to reach its "N passed, M failed" line).
 */
function pendingWithin(promise, ms, label) {
  const p = within(promise, ms, label);
  p.catch(() => {});
  return p;
}
const at = (y, mo, d, h, mi, s) => new Date(y, mo, d, h, mi, s).getTime();
async function withClock(start, fn) {
  const saved = Date.now;
  const clock = { now: start };
  Date.now = () => clock.now;
  try {
    await fn(clock);
  } finally {
    Date.now = saved;
  }
}
await test("(review) a stop sent before midnight and answered after it holds only the day it was sent on", async () => {
  await withClock(at(2026, 11, 10, 23, 59, 58), async (clock) => {
    M.forgetAskStop();
    sent = [];
    const [g] = deferredFetch([[429, { ok: false, code: "daily_limit" }]]);
    const pending = pendingWithin(M.askCall(REQUEST), 2000, "askCall");
    await waitFor(() => sent.length === 1, "the request");
    clock.now = at(2026, 11, 11, 0, 0, 2);
    g.release();
    assert.deepEqual(await pending, { ok: false, code: "daily_limit" });
    assert.equal(M.askStopToday(), null, "yesterday's limit does not hold the new day");
    sent = [];
    globalThis.__fetch = json(200, { ok: true, parse: PARSE, left: 20, stop: null });
    assert.equal((await within(M.askCall(REQUEST), 2000, "next day")).ok, true);
    assert.equal(sent.length, 1, "the new day's message goes");
    // The same reply landing the same day does hold it.
    M.forgetAskStop();
    sent = [];
    const [h] = deferredFetch([[200, { ok: true, parse: PARSE, left: 0, stop: "daily_limit" }]]);
    const p2 = pendingWithin(M.askCall(REQUEST), 2000, "askCall");
    await waitFor(() => sent.length === 1, "the request");
    clock.now = at(2026, 11, 11, 23, 59, 59);
    h.release();
    assert.equal((await p2).ok, true);
    assert.equal(M.askStopToday(), "daily_limit");
  });
});
await test("(review) two messages in flight across midnight: the older day's stop never replaces the newer day's", async () => {
  await withClock(at(2026, 11, 10, 23, 59, 59), async (clock) => {
    M.forgetAskStop();
    sent = [];
    const [old, fresh] = deferredFetch([
      [429, { ok: false, code: "site_limit" }],
      [429, { ok: false, code: "daily_limit" }],
    ]);
    const a = pendingWithin(M.askCall(REQUEST), 2000, "a");
    await waitFor(() => sent.length === 1, "a's request");
    clock.now = at(2026, 11, 11, 0, 0, 1);
    const b = pendingWithin(M.askCall(REQUEST), 2000, "b");
    await waitFor(() => sent.length === 2, "b's request");
    fresh.release();
    assert.deepEqual(await b, { ok: false, code: "daily_limit" });
    assert.equal(M.askStopToday(), "daily_limit");
    old.release();
    assert.deepEqual(await a, { ok: false, code: "site_limit" }, "each call answers its own reply");
    assert.equal(M.askStopToday(), "daily_limit", "the new day's stop stands");
  });
});
await test("(review) a double call: both go out once each, each gets its own reply; the first stop of the day stands; then nothing goes", async () => {
  M.forgetAskStop();
  sent = [];
  const [first, second] = deferredFetch([
    [429, { ok: false, code: "daily_limit" }],
    [429, { ok: false, code: "site_limit" }],
  ]);
  const a = pendingWithin(M.askCall(REQUEST), 2000, "a");
  const b = pendingWithin(M.askCall(REQUEST), 2000, "b");
  await waitFor(() => sent.length === 2, "both requests");
  first.release();
  assert.deepEqual(await a, { ok: false, code: "daily_limit" });
  second.release();
  assert.deepEqual(await b, { ok: false, code: "site_limit" });
  assert.equal(M.askStopToday(), "daily_limit", "the first stop of the day stands");
  sent = [];
  assert.deepEqual(await within(M.askCall(REQUEST), 2000, "c"), { ok: false, code: "daily_limit" });
  assert.equal(sent.length, 0);
});
await test("(review) a double call where one is aborted: the other still gets its reply", async () => {
  M.forgetAskStop();
  sent = [];
  const [one, two] = deferredFetch([
    [200, { ok: true, parse: PARSE, left: 9, stop: null }],
    [200, { ok: true, parse: PARSE, left: 8, stop: null }],
  ]);
  const caller = new AbortController();
  const a = pendingWithin(M.askCall(REQUEST, { signal: caller.signal }), 2000, "a");
  const b = pendingWithin(M.askCall(REQUEST), 2000, "b");
  await waitFor(() => sent.length === 2, "both requests");
  caller.abort();
  assert.deepEqual(await a, { ok: false, code: "ai_failed" });
  assert.equal(sent[0].init.signal.aborted, true);
  assert.equal(sent[1].init.signal.aborted, false, "the other request is not aborted");
  two.release();
  one.release();
  assert.deepEqual(await b, { ok: true, parse: PARSE, left: 8, stop: null });
  assert.equal(sent.length, 2, "nothing sent again");
});
await test("(review) a late stop for the account that has since signed out is not held against the next one", async () => {
  const emit = (event, session) => { for (const cb of globalThis.__authCbs) cb(event, session); };
  M.forgetAskStop();
  emit("SIGNED_IN", { user: { id: "student-a" } });
  sent = [];
  const [g] = deferredFetch([[429, { ok: false, code: "daily_limit" }]]);
  const pending = pendingWithin(M.askCall(REQUEST), 2000, "a");
  await waitFor(() => sent.length === 1, "a's request");
  emit("SIGNED_OUT", null);
  emit("SIGNED_IN", { user: { id: "student-b" } });
  g.release();
  assert.deepEqual(await pending, { ok: false, code: "daily_limit" }, "the caller still hears its reply");
  assert.equal(M.askStopToday(), null, "student-b is not held by student-a's limit");
  // And the same account's late stop is held.
  sent = [];
  const [h] = deferredFetch([[429, { ok: false, code: "site_limit" }]]);
  const p2 = pendingWithin(M.askCall(REQUEST), 2000, "b");
  await waitFor(() => sent.length === 1, "b's request");
  emit("TOKEN_REFRESHED", { user: { id: "student-b" } });
  h.release();
  await p2;
  assert.equal(M.askStopToday(), "site_limit");
  await tick(20);
});
await test("(review) odd replies: a 200 with ok false, a 502 with no body, HTML pages, a 401 page — never a throw, never a held stop", async () => {
  // A 200 that says a refusal is not the shape of 4.3: ai_failed, and nothing is held.
  for (const code of ["off", "daily_limit", "site_limit", "test_limit"]) {
    assert.deepEqual(await ask(json(200, { ok: false, code })), { ok: false, code: "ai_failed" }, `200 ${code}`);
    assert.equal(M.askStopToday(), null, `a 200 saying ${code} is not a stop`);
  }
  assert.deepEqual(await ask(raw(502, "", "application/json")), { ok: false, code: "ai_failed" }, "a 502 with an empty JSON body");
  assert.deepEqual(await ask(raw(502, "", "text/plain")), { ok: false, code: "ai_failed" }, "a 502 with no body");
  assert.deepEqual(await ask(raw(429, "<html>Too Many Requests</html>", "text/html")), { ok: false, code: "ai_failed" }, "the platform's 429 page is not a limit");
  assert.equal(M.askStopToday(), null);
  assert.deepEqual(await ask(raw(403, "<html>Forbidden</html>", "text/html")), { ok: false, code: "ai_failed" });
  assert.equal(M.askStopToday(), null, "a 403 page is not 'off'");
  assert.deepEqual(await ask(raw(200, "<!doctype html><html></html>", "text/html")), { ok: false, code: "ai_failed" }, "a 200 HTML page");
  assert.deepEqual(await ask(raw(401, "<html>Unauthorized</html>", "text/html")), { ok: false, code: "signed_out" });
  assert.deepEqual(await ask(json(200, { ok: true, parse: PARSE, left: 1, stop: null }, { "Content-Type": "application/json; charset=utf-8" })), { ok: true, parse: PARSE, left: 1, stop: null }, "a charset on the type is still JSON");
  // The gateway's relay error carries no function reply.
  assert.deepEqual(await ask(json(502, { message: "relay" }, { "x-relay-error": "true" })), { ok: false, code: "ai_failed" });
  // invoke answering an error with no response, or a string, is still no throw.
  const saved = globalThis.__invoke;
  try {
    for (const error of [new Error("x"), "boom", { context: null }, { context: { status: "401" } }, { context: { status: 403 } }]) {
      globalThis.__invoke = async () => ({ data: null, error });
      assert.deepEqual(await ask(json(200, {})), { ok: false, code: "ai_failed" }, JSON.stringify(error));
    }
    globalThis.__invoke = async () => ({ data: null, error: { context: { status: 429, json: async () => { throw new SyntaxError("x"); } } } });
    assert.deepEqual(await ask(json(200, {})), { ok: false, code: "ai_failed" });
  } finally {
    globalThis.__invoke = saved;
  }
});
await test("(review) askCall never throws on odd options", async () => {
  for (const opts of [undefined, null, {}, { signal: undefined }, { signal: null }]) {
    const reply = await ask(json(200, { ok: true, parse: PARSE, left: 2, stop: null }), opts);
    assert.equal(reply.ok, true, JSON.stringify(opts));
    assert.equal(sent.length, 1);
  }
});
await test("(review) a held day ends: the day after a stop, askCall sends again", async () => {
  await withClock(at(2026, 11, 10, 18, 0, 0), async (clock) => {
    M.forgetAskStop();
    sent = [];
    globalThis.__fetch = json(403, { ok: false, code: "test_limit" });
    await within(M.askCall(REQUEST), 2000, "stop");
    sent = [];
    globalThis.__fetch = json(200, { ok: true, parse: PARSE, left: 20, stop: null });
    clock.now = at(2026, 11, 10, 23, 59, 59);
    assert.deepEqual(await within(M.askCall(REQUEST), 2000, "same day"), { ok: false, code: "test_limit" });
    assert.equal(sent.length, 0);
    clock.now = at(2026, 11, 11, 0, 0, 0);
    assert.equal((await within(M.askCall(REQUEST), 2000, "next day")).ok, true);
    assert.equal(sent.length, 1);
  });
});
await test("(review) a broken ask part, read through the real query: nobody sees the button, and it is settled", async () => {
  for (const ask of [null, "on", ["on"], 1, { mode: "ON" }, { mode: ["on"] }, { mode: "on " }, { Mode: "on" }]) {
    M.__forgetGate();
    window.localStorage.clear();
    globalThis.__ctSetting = { key: "custom_tests", value: { enabled: true, ask } };
    const gate = await M.fetchCustomTestsGate();
    assert.equal(gate.state, "on");
    assert.equal(gate.ask.mode, "off", JSON.stringify(ask));
    for (const who of [{ signedIn: false, role: null }, { signedIn: true, role: "student" }]) {
      for (const tester of [null, true]) {
        assert.deepEqual(M.askButton({ gate, ...who, tester, atTestLimit: false }), { button: "hidden", callStatus: false, settled: true }, JSON.stringify(ask));
      }
    }
  }
  M.__forgetGate();
  window.localStorage.clear();
});
await test("(review) the SQL not pasted: no ask part, the status 'cannot say', the message stays on the phone", async () => {
  M.__forgetGate();
  window.localStorage.clear();
  globalThis.__ctSetting = { key: "custom_tests", value: { enabled: true } };
  const gate = await M.fetchCustomTestsGate();
  assert.equal("ask" in gate, false);
  assert.equal(M.askButton({ gate, signedIn: true, role: "student", tester: null, atTestLimit: false }).button, "hidden");
  const saved = Date.now;
  Date.now = () => saved() + 24 * 3600_000; // past any five-minute "missing" memory from [4]
  try {
    globalThis.__rpc = async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.ct_ask_status without parameters in the schema cache" }, status: 404 });
    const status = await M.ctAskStatus();
    assert.equal(status, null);
    assert.deepEqual(M.askMayCall({ signedIn: true, status, learnt: null }), { ok: false, why: "no_status" });
    // The real signed-out raise of custom_test__gate is 'auth', never mistaken for "missing".
    Date.now = () => saved() + 48 * 3600_000;
    globalThis.__rpc = async () => ({ data: null, error: { code: "28000", message: "Sign in to use custom tests." }, status: 401 });
    await assert.rejects(() => M.ctAskStatus(), (e) => e.name === "CtApiError" && e.kind === "auth");
  } finally {
    Date.now = saved;
    M.__forgetGate();
  }
});

// ─── [9] the checks bite ────────────────────────────────────────────────────
/** Each rewrite breaks one rule; the suite run with it must fail. */
const MUTANTS = [
  // the gate
  { name: "ask added without the key", file: "gate.ts", find: 'if (Object.prototype.hasOwnProperty.call(value, "ask")) gate.ask', replace: "if (true) gate.ask" },
  { name: "remembered with ask", file: "gate.ts", find: "const gate = withoutAsk(read);", replace: "const gate = read;" },
  { name: "lastKnownGate keeps the session's ask", file: "gate.ts", find: "if (sessionGate) return withoutAsk(sessionGate);", replace: "if (sessionGate) return sessionGate;" },
  { name: "rebuilt with the stored ask", file: "gate.ts", find: 'return { state: "on", sharing: parsed.gate.sharing', replace: 'return { ...parsed.gate, state: "on", sharing: parsed.gate.sharing' },
  { name: "the hook drops the last good gate on a failed re-read", file: "use-custom-tests.ts", find: "if (query.data) return query.data;", replace: "if (query.data && !failed) return query.data;" },
  { name: "a bad mode kept", file: "settings.ts", find: '? (s.mode as AskSwitch) : "off"', replace: "? (s.mode as AskSwitch) : (s.mode as AskSwitch)" },
  { name: "a limit one past its range", file: "settings.ts", find: "value >= lo && value <= hi", replace: "value >= lo && value <= hi + 1" },
  { name: "a fraction taken as a limit", file: "settings.ts", find: "Number.isInteger(value)", replace: "Number.isFinite(value)" },
  // the button
  { name: "ask settings while the gate is not on", file: "settings.ts", find: 'if (!gate || gate.state !== "on" || !gate.ask) return null;', replace: "if (!gate || !gate.ask) return null;" },
  { name: "a creator sees it", file: "settings.ts", find: 'if (who === "creator") return hidden(true);', replace: "" },
  { name: "never drawn off", file: "settings.ts", find: 'atTestLimit && who === "student" ? "drawn_off" : "shown"', replace: '"shown"' },
  { name: "a non-tester sees it", file: "settings.ts", find: "if (!tester) return hidden(true, true);", replace: "" },
  { name: "a guest waits for a status in testers mode", file: "settings.ts", find: 'if (who === "guest") return hidden(true);', replace: "" },
  // api.ts
  { name: "missing throws", file: "api.ts", find: "askMissingAt[fn] = Date.now();", replace: "throw e;" },
  { name: "missing asked again at once", file: "api.ts", find: "if (askMissingAt[fn] && Date.now() - askMissingAt[fn] < HAD_BEFORE_ASK_AGAIN_MS) return null;", replace: "" },
  { name: "an empty note sent", file: "api.ts", find: "if (!keys.length) return Promise.resolve(null);", replace: "" },
  // routes
  { name: "no ask=1 on the builder", file: "routes.ts", find: 'if (link.ask) params.set(ASK_URL_PARAM, "1");', replace: "" },
  // the service
  { name: "a 401's body read", file: "service.ts", find: 'if (status === 401) return { ok: false, code: "signed_out" };', replace: "" },
  { name: "status not matched to its code", file: "service.ts", find: "if (ASK_REPLY_STATUS[code] !== status) return null;", replace: "" },
  { name: "the wait too long", file: "service.ts", find: "timer = setTimeout(stop, ASK_PHONE_WAIT_MS);", replace: "timer = setTimeout(stop, ASK_PHONE_WAIT_MS * 2);" },
  { name: "the caller's abort ignored", file: "service.ts", find: 'caller?.addEventListener("abort", onAbort, { once: true });', replace: "" },
  { name: "a bad left accepted", file: "service.ts", find: "if (!isLeft(data.left) || !isStop(data.stop)) return null;", replace: "" },
  { name: "any intent accepted", file: "service.ts", find: "!(ASK_INTENTS as readonly string[]).includes(parse.intent)", replace: "false" },
  { name: "calls after a stop", file: "service.ts", find: "if (held) return { ok: false, code: held };", replace: "" },
  { name: "a reply's stop forgotten", file: "service.ts", find: "else if (reply.stop) noteStop(reply.stop, sentAt);", replace: "" },
  { name: "a refusal not remembered", file: "service.ts", find: "if (reply.ok === false && (ASK_HELD as readonly string[]).includes(reply.code)) noteStop(reply.code as AskHeld, sentAt);", replace: "if (false) {}" },
  { name: "the stop outlives the day", file: "service.ts", find: "stopMemory.day !== localDay(now)", replace: "false" },
  { name: "the stop outlives the account", file: "service.ts", find: "if (account !== undefined && id !== account) {", replace: "if (false) {" },
  // (review) the second pass's rules
  { name: "(review) the stop stamped when the reply lands", file: "service.ts", find: "remember(reply, sentAt, epoch)", replace: "remember(reply, Date.now(), epoch)" },
  { name: "(review) an older day's stop replaces a newer one", file: "service.ts", find: "stopMemory.day >= day", replace: "stopMemory.day === day" },
  { name: "(review) a later stop of the same day replaces the first", file: "service.ts", find: "stopMemory.day >= day", replace: "stopMemory.day > day" },
  { name: "(review) a late reply for the previous account remembered", file: "service.ts", find: "if (epoch !== accountEpoch) return reply;", replace: "" },
  { name: "(review) null options throw", file: "service.ts", find: "const caller = opts?.signal ?? undefined;", replace: "const caller = opts!.signal ?? undefined;" },
  { name: "(review) a 200 refusal held as a stop", file: "service.ts", find: "if (!error) return readOk(data) ?? failed();", replace: "if (!error) return readOk(data) ?? readFail(ASK_REPLY_STATUS[(data as { code: AskReplyCode })?.code], data) ?? failed();" },
  { name: "7.3 signed out ignored", file: "service.ts", find: 'if (!input.signedIn) return { ok: false, why: "signed_out" };', replace: "" },
  { name: "7.3 learnt ignored", file: "service.ts", find: "if (input.learnt) return { ok: false, why: input.learnt };", replace: "" },
  { name: "7.3 on_for_me ignored", file: "service.ts", find: 'if (!status.on_for_me) return { ok: false, why: "off" };', replace: "" },
  { name: "7.3 the status's stop ignored", file: "service.ts", find: "if (status.stop) return { ok: false, why: status.stop };", replace: "" },
  { name: "7.3 left 0 sends", file: "service.ts", find: 'if (status.left <= 0) return { ok: false, why: "no_status" };', replace: "" },
];

function runChild(mutant) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [SELF], {
      cwd: ROOT,
      env: { ...process.env, CT_ASK_GATE_CHILD: "1", CT_MUTATE: JSON.stringify([{ file: mutant.file, find: mutant.find, replace: mutant.replace }]) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    const timer = realSetTimeout(() => child.kill(), 120_000);
    child.on("close", (status) => {
      realClearTimeout(timer);
      done({ status, out });
    });
  });
}

if (!CHILD) {
  console.log("\n[9] the checks bite");
  const results = new Array(MUTANTS.length);
  let next = 0;
  async function worker() {
    while (next < MUTANTS.length) {
      const i = next++;
      results[i] = await runChild(MUTANTS[i]);
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  for (let i = 0; i < MUTANTS.length; i++) {
    const m = MUTANTS[i];
    const { status, out } = results[i];
    await test(`mutant fails the suite: ${m.name} (${m.file})`, () => {
      const tally = out.match(/(\d+) passed, (\d+) failed/);
      assert.ok(tally, `the child run did not finish its tests: ${out.split("\n").filter(Boolean).slice(-3).join(" | ")}`);
      assert.ok(Number(tally[2]) > 0 && status === 1, `the suite still passes with this mutation (${tally[0]}, exit ${status})`);
    });
  }
}

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed) {
  for (const f of failures) console.log(`  ✗ ${f.name}\n    ${f.error}`);
  process.exit(1);
}
process.exit(0);
