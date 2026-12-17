/**
 * ct-ask-journey.test.mjs — "CREATE CUSTOM TEST WITH AI", A STUDENT'S WHOLE PATH, END TO END
 *
 * Nothing stands between the pages and the database but the real code, and only
 * Google is a stand-in:
 *   - the real hub (src/pages/CustomTests.tsx) with the real window and its lazily
 *     loaded body, the real builder, test page, runner, result and share pages,
 *     all under the real route patterns (CT_ROUTE_PATTERNS)
 *   - the real edge function (supabase/functions/custom-test-ask), run in this
 *     process by helpers/ctAskFunction.mjs: every supabase.functions.invoke the
 *     window makes reaches it (a recorder in between keeps what was asked and
 *     answered, and changes nothing but the one token of [J10])
 *   - the real SQL in PGlite (ct_ask_begin, ct_ask__finish, ct_ask_note,
 *     ct_ask_status, custom_test_create …)
 * Every move is a click, a tap or typing. The numbers checked come from the
 * screen AND from the database (ct_ask_tally, ct_ask_usage, ct_ask_state,
 * custom_tests).
 *
 *   [J1 · J11a] the owner's sentence: the hub's button → Back closes the window →
 *        the button again → an everyday request that leaves things out, read by
 *        the AI → the window asks how big and how long → typed answers → the
 *        summary → "See your test" → Your test with exactly those topics, number,
 *        time and mode, the spec gone → Practice mode → Start → "Q 1 of 12", the
 *        15-minute clock; recipe.quick "ask-ai"; one call counted for the student,
 *        tally rows for that call and the phone's counts (sent once), nothing else
 *   [J2 · J11c] the phone alone: no call reaches the function; Your test; a reload
 *        of the builder keeps the test, no "did not come through", no toast;
 *        Start → "Q 1 of 6", 10 minutes; recipe.quick "ask"
 *   [J3 · J11b · J12] the window asks: "ek test banao" gets the next question
 *        alone (no "could not understand", contract 13.70); a bare number comes
 *        back as the unit question once the topic is known; tap and type; "Undo
 *        that" once, Skip once; Your test agrees with every answer. Back from Your
 *        test lands on the hub with no window. A second hand-off over that draft:
 *        the "replaced" toast, Undo brings it back and the hand-off's lines go
 *   [J4] no exam settled: "Which exam?"; typing keeps the question open and the
 *        message; the tapped exam reads the kept message; after Close the hub's
 *        own exam choice (ct-hub-cat, the chip) has followed
 *   [J5] the limits, from the real SQL: per_student 2 → two AI readings, the
 *        third message read on the phone with the daily-limit line and no third
 *        call; per_day reached → the function's own site_limit refusal, the phone
 *        reads alone, the line under the box changes
 *   [J6] who may use it: testers only (a tester walks [J1]'s start; another
 *        student has no button, their ?ask=1 link ends on the plain hub, the
 *        function refuses them "off"); Off (no button, refused); a creator (no
 *        button, refused)
 *   [J7] switched Off with the window open: refused, read on the phone, nothing
 *        looks broken; after a reload the button is gone
 *   [J8] Google in trouble: every key 429 → ai_busy (the phone's reading kept,
 *        the line shown) and the next message works; a reply that is not JSON and
 *        a blocked reply → ai_failed; an answer that never comes → the function's
 *        own budget ends it
 *   [J9] nothing personal leaves the phone: a phone number (no call, the line,
 *        the digits nowhere on the page); a distress message (no call, the
 *        helpline, tel:14416, no question, no exams)
 *   [J10] signed out part way: the function says signed_out, "Log in" shows, its
 *        return link is the plain hub, and the hub opens the window once after
 *   [J13] the day's test limit: the button drawn off under the amber line (a tap
 *        does nothing); reaching the limit with the window open ends truthfully
 *        at Start with the builder's own limit line
 *   [J15] (review) a shared phone, one page, one client: B's AI readings run
 *        out (the stop is learnt from the reply), B's held message is noted in
 *        B's name, B signs out, A signs in on the same page: the stop memory
 *        does not follow the phone to A — A's message reaches the function with
 *        A's token and is counted for A
 *   [J16] (review) a link with ?ask=1 for an allowed student: the window opens
 *        with an empty thread over the plain hub (the link's entry replaced),
 *        reads with the AI, and Close lands on /custom-tests and stays there
 *   [J17] (review) a reload of the marked ?ask=1 entry after the day's AI
 *        readings are used: the window opens again, empty; ct_ask_status()
 *        itself says stop, so the line under the box is "phone", the message is
 *        read on the phone with the daily-limit line and no call is made
 *   [J9 · the whole file] no logged line holds a typed word; every body Google
 *        got carried the tidied text; every request carried the student's own
 *        token; every request the phone built passes checkRequest; the number
 *        of window requests per leg is exact
 *   [J14] the books balance: ct_ask_tally, ct_ask_usage and ct_ask_state equal a
 *        hand count of everything this file did; no unexpected console error
 *   [M]  six mutants, each run in a child process, each caught by a leg:
 *        askDraft drops the own time · the session sends the raw text · the note
 *        is sent twice · the builder leaves the spec behind · the hand-off pushes
 *        instead of replacing · the login's return link carries ?ask=1
 *        (review) the stop memory survives a change of account ([J15]) · a
 *        link's ?ask=1 is pushed over, not replaced ([J16]) · the status's stop
 *        is ignored when a message may be sent ([J17])
 *
 * (review) Waits: a closing page waits until every ct_ask_note it sent has
 * answered (not only a fixed sleep), so the books never race a slow note; a check
 * of the line under the box waits for the window's own ct_ask_status() answer
 * (before it the line always says "AI may read").
 *
 * Run:  node src/__tests__/ct-ask-journey.test.mjs
 *       CT_ASK_JOURNEY_ONLY="J1|J2" (a regular expression on leg names)
 */

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bundleScreens, mountScreen } from "./helpers/customTestsScreen.mjs";
import { createWorld } from "./helpers/customTestsWorld.mjs";
import { loadAskFunction, geminiBody } from "./helpers/ctAskFunction.mjs";

const SELF = fileURLToPath(import.meta.url);
const ROOT = resolve(dirname(SELF), "../..");
const source = (file) => readFileSync(resolve(ROOT, file), "utf8").replace(/\r\n/g, "\n");

const MUTANT = process.env.CT_ASK_JOURNEY_MUTATE || null;
const ONLY = process.env.CT_ASK_JOURNEY_ONLY ? new RegExp(process.env.CT_ASK_JOURNEY_ONLY) : null;
// (review) CT_ASK_JOURNEY_LOUD=1 with a mutant prints why a leg failed (by hand only: the [M] run needs it quiet).
const QUIET = !!MUTANT && !process.env.CT_ASK_JOURNEY_LOUD;

// ─── The mutants ([M]) ─────────────────────────────────────────────────────────
// Each edits one file of this feature; `legs` are run in the child, and one of
// `caughtBy` must fail.
const MUTANTS = {
  "askdraft-drops-own-time": {
    file: "src/lib/customTests/quick.ts",
    find: 'if (spec.time.kind === "own") time =',
    replace: 'if (false && spec.time.kind === "own") time =',
    legs: "^\\[J1 ",
    caughtBy: "[J1 ",
  },
  "sends-raw-text": {
    file: "src/lib/customTests/ask/turn.ts",
    find: "asked, message: tidied.text });",
    replace: "asked, message: raw });",
    legs: "^\\[J1 ",
    caughtBy: "[J1 ",
  },
  "note-sent-twice": {
    file: "src/lib/customTests/ask/turn.ts",
    find: "        if (!signedIn()) return;\n        // Marked as sent before the call",
    replace: "        if (!signedIn()) return;\n        void io.note(keys);\n        // Marked as sent before the call",
    legs: "^\\[J2 ",
    caughtBy: "[J2 ",
  },
  "spec-left-behind": {
    file: "src/pages/CustomTestBuilder.tsx",
    find: "if (ask) removeHandoff(sessionStore());",
    replace: "if (false) removeHandoff(sessionStore());",
    legs: "^\\[J1 ",
    caughtBy: "[J1 ",
  },
  "handoff-pushes": {
    file: "src/components/ctAsk/AskBody.tsx",
    find: 'onHandoff: () => nav.current(ctRoutes.builder({ step: "setup", ask: true }), { replace: true }),',
    replace: 'onHandoff: () => nav.current(ctRoutes.builder({ step: "setup", ask: true })),',
    legs: "^\\[J3 ",
    caughtBy: "[J3 ",
  },
  "login-returns-to-ask": {
    file: "src/pages/CustomTests.tsx",
    find: "navigate(loginTo(ctRoutes.hub()));",
    replace: "navigate(loginTo(ctRoutes.hub({ ask: true })));",
    legs: "^\\[J10\\]",
    caughtBy: "[J10]",
  },
  // (loose ends 2, M-1 review) J10 signs the student in again itself: it must also see that "Log in" signed out.
  "login-keeps-session": {
    file: "src/pages/CustomTests.tsx",
    find: '.then(() => supabase.auth.signOut({ scope: "local" }))',
    replace: ".then(() => undefined)",
    legs: "^\\[J10\\]",
    caughtBy: "[J10]",
  },
  // (review)
  "stop-kept-across-accounts": {
    file: "src/lib/customTests/ask/service.ts",
    find: "                stopMemory = null;\n                accountEpoch++;",
    replace: "                accountEpoch++;",
    legs: "^\\[J15\\]",
    caughtBy: "[J15]",
  },
  "link-pushed-over": {
    file: "src/pages/CustomTests.tsx",
    find: "        navigate(ctRoutes.hub(), { replace: true });\n        if (askAllowed) navigate(ctRoutes.hub({ ask: true }), { state: { [ASK_ROUTER_STATE_KEY]: true } });",
    replace: "        if (askAllowed) navigate(ctRoutes.hub({ ask: true }), { state: { [ASK_ROUTER_STATE_KEY]: true } });\n        else navigate(ctRoutes.hub(), { replace: true });",
    legs: "^\\[J16\\]",
    caughtBy: "[J16]",
  },
  "status-stop-ignored": {
    file: "src/lib/customTests/ask/turn.ts",
    find: "const may = askMayCall({ signedIn: signedIn(), status: known, learnt: learnt() });",
    replace: "const may = askMayCall({ signedIn: signedIn(), status: known && { ...known, left: 1, stop: null }, learnt: learnt() });",
    legs: "^\\[J17\\]",
    caughtBy: "[J17]",
  },
};

const PAGES = {
  Hub: "src/pages/CustomTests.tsx",
  Builder: "src/pages/CustomTestBuilder.tsx",
  TestPage: "src/pages/CustomTestPage.tsx",
  Runner: "src/pages/CustomTestRunner.tsx",
  Result: "src/pages/CustomTestResult.tsx",
  Share: "src/pages/CustomTestShare.tsx",
};
const entries = { ...PAGES };
const stubs = {};
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m) throw new Error(`CT_ASK_JOURNEY_MUTATE: no mutant called ${MUTANT}`);
  const text = source(m.file);
  if (!text.includes(m.find)) throw new Error(`CT_ASK_JOURNEY_MUTATE: "${m.find}" is not in ${m.file}`);
  const edited = text.split(m.find).join(m.replace);
  const dir = m.file.replace(/^src\//, "@/").replace(/\/[^/]+$/, "");
  const parent = dir.replace(/\/[^/]+$/, "");
  // Bundled in place of the real file: its own relative imports spelled from "@/".
  let moved = edited
    .replace(/from "\.\.\//g, `from "${parent}/`)
    .replace(/from "\.\//g, `from "${dir}/`)
    .replace(/import\("\.\//g, `import("${dir}/`);
  // A stub is read as TSX: a .ts file's arrow generics (<T>(…) =>) are stripped to plain JS first.
  if (m.file.endsWith(".ts")) moved = createRequire(resolve(ROOT, "package.json"))("esbuild").transformSync(moved, { loader: "ts", format: "esm" }).code;
  const page = Object.entries(PAGES).find(([, f]) => f === m.file);
  if (page) entries[page[0]] = { code: moved };
  else {
    const base = m.file.replace(/^src\//, "@/").replace(/\.tsx?$/, "");
    stubs[base] = moved;
    stubs[`./${base.split("/").pop()}`] = moved;
  }
}

let bundle;
try {
  bundle = await bundleScreens({
    name: MUTANT ? `ct-ask-journey-m${process.pid}` : "ct-ask-journey",
    entries: {
      ...entries,
      Copy: "src/lib/customTests/ask/copy.ts#*",
      Types: "src/lib/customTests/ask/types.ts#*",
      Service: "src/lib/customTests/ask/service.ts#*",
      Tidy: "src/lib/customTests/ask/tidy.ts#*",
      FnAsk: "supabase/functions/custom-test-ask/ask.ts#*",
    },
    stubs,
  });
} catch (e) {
  console.log(`\n  ❌ the pages did not bundle: ${e?.message ?? e}`);
  console.log("\n0 passed, 1 failed");
  process.exit(1);
}
const world = bundle && (await createWorld({ ask: { mode: "on", per_student: 20, per_day: 500 } }));
if (!bundle || !world) {
  console.log("\n  ❌ this suite needs esbuild, jsdom and PGlite (npm i --no-save @electric-sql/pglite)");
  console.log("\n0 passed, 1 failed");
  process.exit(1);
}
const fn = await loadAskFunction(world);

const { ctRoutes, CT_ROUTE_PATTERNS: P, window } = bundle;
const { Copy: C, Types: T, Service, Tidy, FnAsk } = bundle.entries;
const document = window.document;
globalThis.CSS ??= { escape: (v) => String(v).replace(/[^\w-]/g, (c) => `\\${c}`) };

// ─── What the function logged, and what the console held ──────────────────────
const fnLog = [];
const consoleTrouble = [];
let current = "(setup)";
{
  const log = console.log.bind(console);
  console.log = (...args) => {
    const line = args.map(String).join(" ");
    if (line.startsWith("[custom-test-ask]")) fnLog.push(line);
    else log(...args);
  };
  for (const kind of ["error", "warn"]) {
    console[kind] = (...args) => consoleTrouble.push({ leg: current, kind, text: args.map((a) => (a instanceof Error ? a.stack ?? a.message : String(a))).join(" ").slice(0, 600) });
  }
}

// ─── Runner ─────────────────────────────────────────────────────────────────
let passed = 0;
let failed = 0;
let ui = null;
const LEG_MS = 150000;
async function leg(name, fn_) {
  if (ONLY && !ONLY.test(name)) return;
  current = name;
  let timer;
  try {
    await Promise.race([fn_(), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`leg still running after ${LEG_MS / 1000} s`)), LEG_MS); })]);
    if (!QUIET) console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    if (QUIET) console.log(`FAILED: ${name}`);
    else {
      console.log(`  ❌ ${name}\n     → ${String(e?.message ?? e).slice(0, 2400)}`);
      if (ui) console.log(`     at ${ui.location()} · buttons ${JSON.stringify(ui.buttons()).slice(0, 400)}`);
    }
    failed++;
  } finally {
    clearTimeout(timer);
    await closePage();
    await world.setAsk({ mode: "on", per_student: 20, per_day: 500 }).catch(() => undefined);
    await world.setSettings({ max_tests_per_day: 20 }).catch(() => undefined);
    script(null);
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m || "assertion failed");
};
const eq = (a, b, m) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m || "mismatch"}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const sortedEntries = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v).sort(([a], [b]) => (a < b ? -1 : 1)));

// ─── The world ──────────────────────────────────────────────────────────────
const MTS = world.ids.categories.mts;
const CGL = world.ids.categories.cgl;
const EXAMS = (await world.call("studentA", "custom_test_bank")).groups.flatMap((g) => g.categories.map((c) => c.name));
const MATHS = "Numerical and Mathematical Ability";
const MODEL = "gemini-3.5-flash-lite-preview-001";
const SLOT_OF = { [fn.env.GEMINI_API_KEY]: "primary", [fn.env.GEMINI_API_KEY_FALLBACK]: "fallback" };
const ROUTES = { [P.hub]: "Hub", [P.builder]: "Builder", [P.share]: "Share", [P.result]: "Result", [P.attempt]: "Runner", [P.test]: "TestPage" };
const SETUP = "/custom-tests/new?step=setup";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const RUNNER_PATH = new RegExp(`^/custom-tests/(${UUID})/attempt/(${UUID})$`);
const REPLACED = "Started a new test. Your earlier choices were replaced.";
const WAIT = 20000;
const one = async (text, params) => (await world.sql(text, params))[0];
const testRow = (id) => one("select * from public.custom_tests where id = $1", [id]);
const userId = (key) => world.ids.users[key];

// ─── Google, scripted per leg ───────────────────────────────────────────────
/** What was answered to each request Google got (index = fn.gemini.seen's). */
const googleAnswers = [];
const unscripted = [];
/** The phone's request, as the function put it in the model's user turn. */
const turnOf = (asked) => JSON.parse(asked.body.contents[0].parts[0].text);
function script(answer) {
  fn.gemini.answer = (asked, n) => {
    let a;
    if (!answer) {
      unscripted.push({ leg: current, n });
      a = { status: 500, body: { error: { code: 500, message: "unscripted" } } };
    } else a = answer(turnOf(asked), asked);
    googleAnswers[n - 1] = a;
    return a;
  };
}
script(null);
/** An outline line as the model would name it: { line, name }. */
function lineIn(turn, name) {
  for (const l of turn.outline) {
    const m = T.ASK_OUTLINE_LINE.exec(l);
    if (m && m[3] === name) return { line: Number(m[1]), name };
  }
  throw new Error(`"${name}" is not in the outline sent (${turn.outline.length} lines)`);
}
const pick = (name, change = "replace") => (t) => ({ form: { intent: "build", topics: { change, all: false, lines: [lineIn(t, name)] } } });

// ─── The function, recorded on the way through ─────────────────────────────────
/** Every request that reached the function: who, what, and what came back. */
const records = [];
let swapTokenNext = null;
let lastSaid = null;
/**
 * (review) The client whose auth service.ts watches: it subscribes once per page
 * load, on the first message sent (askCall), to the client of that moment. A
 * real phone has one client; [J15] signs that same client out and in.
 */
let watchedClient = null;
world.functions.handle("custom-test-ask", async (ctx) => {
  watchedClient ??= client;
  const rec = { leg: current, userKey: ctx.userKey, token: ctx.token, body: ctx.body, said: lastSaid, seenFrom: fn.gemini.seen.length, logFrom: fnLog.length };
  records.push(rec);
  let request = ctx.request;
  if (swapTokenNext) {
    // [J10]: the session the server knew is gone; supabase-js then sends the public key alone.
    const headers = new Headers(ctx.request.headers);
    headers.set("Authorization", `Bearer ${swapTokenNext}`);
    swapTokenNext = null;
    rec.swapped = true;
    request = new Request(ctx.request.url, { method: "POST", headers, body: JSON.stringify(ctx.body) });
  }
  const res = await fn.handler(request);
  rec.status = res.status;
  rec.reply = await res.clone().json().catch(() => null);
  rec.seenTo = fn.gemini.seen.length;
  rec.logTo = fnLog.length;
  return res;
});
/** A request straight to the function, in a student's name (no window in between). */
async function direct(userKey, body) {
  const rec = { leg: current, userKey, token: world.tokenOf(userKey), body, direct: true, seenFrom: fn.gemini.seen.length, logFrom: fnLog.length };
  records.push(rec);
  const res = await fn.invoke(userKey, body);
  rec.status = res.status;
  rec.reply = await res.json().catch(() => null);
  rec.seenTo = fn.gemini.seen.length;
  rec.logTo = fnLog.length;
  return rec;
}
const legRecords = () => records.filter((r) => r.leg === current);

// ─── The books: what each leg owes the tally ──────────────────────────────────
const owed = []; // { leg, key, n }
const owe = (key, n = 1) => owed.push({ leg: current, key, n });
const clients = []; // { client, user, leg, seen }
const notes = []; // { leg, user, keys, ok, reason }
function takeNotes() {
  const out = [];
  for (const c of clients) {
    for (; c.seen < c.client.calls.length; c.seen++) {
      const k = c.client.calls[c.seen];
      if (k.name !== "ct_ask_note") continue;
      const n = { leg: current, user: c.user, keys: k.args?.p_keys ?? [], ok: k.data?.ok === true, reason: k.data?.reason ?? k.error?.message ?? null };
      out.push(n);
      notes.push(n);
    }
  }
  return out;
}
const add = (o, k, n = 1) => {
  o[k] = (o[k] ?? 0) + n;
};
/** The keys one request owes beyond its outcome: calls, the slots, the tokens, the speed bucket. */
function derived(rec) {
  const out = {};
  if (rec.status !== 200 && rec.status !== 502) return out;
  add(out, "calls");
  const slots = new Map();
  let good = null;
  for (let i = rec.seenFrom; i < rec.seenTo; i++) {
    const a = googleAnswers[i] ?? {};
    const ok = !a.hang && !a.network && (a.status ?? 200) === 200;
    const slot = SLOT_OF[fn.gemini.seen[i].key];
    if (!slots.has(slot)) slots.set(slot, ok);
    if (ok) good = a;
  }
  for (const [slot, ok] of slots) add(out, `slot:${slot}:${ok ? "good" : "refused"}`);
  const usage = good ? (good.body ?? geminiBody(good.form ?? {})).usageMetadata : null;
  if (usage?.promptTokenCount > 0) add(out, "tokens_in", usage.promptTokenCount);
  const outTokens = (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0);
  if (outTokens > 0) add(out, "tokens_out", outTokens);
  const line = fnLog.slice(rec.logFrom, rec.logTo).find((l) => / (200|502) /.test(l) && / ms=\d+/.test(l));
  const ms = Number(/ ms=(\d+)/.exec(line ?? "")?.[1]);
  assert(Number.isFinite(ms), `the function logged no ms= for a counted request: ${JSON.stringify(fnLog.slice(rec.logFrom, rec.logTo))}`);
  add(out, ms < 1000 ? "speed:under_1s" : ms < 2500 ? "speed:1_to_2_5s" : ms < 6000 ? "speed:2_5_to_6s" : "speed:over_6s");
  return out;
}
/** What the tally owes: everything (all) or what no books() has taken yet (marking it taken). */
function want(all) {
  const out = {};
  const take = (list) => list.filter((x) => all || !x.booked).map((x) => ((x.booked = true), x));
  for (const o of take(owed)) add(out, o.key, o.n);
  for (const r of take(records)) for (const [k, n] of Object.entries(derived(r))) add(out, k, n);
  for (const n of take(notes)) if (n.ok) for (const k of n.keys.slice(0, 12)) add(out, k);
  return out;
}
async function tallyNow() {
  const rows = await world.sql("select key, n::int as n from public.ct_ask_tally where day = public.custom_test__day()");
  return Object.fromEntries(rows.map((r) => [r.key, Number(r.n)]));
}
const TALLY0 = await tallyNow();
let legTally = TALLY0;
/** The leg's own rows: the tally moved by exactly what this leg owes. */
async function books(label, wantNotes) {
  await closePage();
  const got = takeNotes();
  if (wantNotes !== undefined) eq(got.map((n) => [n.user, n.keys]), wantNotes, `${label}: the phone's notes (user, keys)`);
  const now = await tallyNow();
  const moved = {};
  for (const k of new Set([...Object.keys(now), ...Object.keys(legTally)])) if ((now[k] ?? 0) !== (legTally[k] ?? 0)) moved[k] = (now[k] ?? 0) - (legTally[k] ?? 0);
  legTally = now;
  eq(sortedEntries(moved), sortedEntries(want(false)), `${label}: the tally rows this leg wrote`);
}

// ─── Pages ───────────────────────────────────────────────────────────────────
let client = null;
/** A page opened from outside the app (a fresh load): module memory forgotten, as a new page would. */
function openPage(user, url, { storage, session } = {}) {
  Service.forgetAskStop();
  client = world.supabase(user);
  clients.push({ client, user, leg: current, seen: 0 });
  ui = mountScreen(bundle, { supabase: client, url, routes: ROUTES, width: 360, storage });
  // mountScreen empties sessionStorage; React renders after this returns.
  for (const [k, v] of Object.entries(session ?? {})) ui.window.sessionStorage.setItem(k, v);
  return ui;
}
async function closePage() {
  if (!ui) return;
  try {
    ui.unmount();
  } catch {
    // already gone
  }
  ui = null;
  await notesLanded();
}
/**
 * (review) The note a closing window sends lands: every ct_ask_note any page's
 * client made has its answer (was a fixed 500 ms, which a slow machine can
 * outrun — the tally would then move in the next leg's books).
 */
async function notesLanded(label = "the closing window's note") {
  await sleep(500); // the note is asked for (the builder's original wait), then waited on until it has answered

  const t0 = Date.now();
  const open = () => clients.flatMap((c) => c.client.calls).filter((k) => k.name === "ct_ask_note" && k.data === undefined && k.error === undefined);
  while (open().length) {
    if (Date.now() - t0 > WAIT) throw new Error(`${label}: ct_ask_note still unanswered after ${WAIT / 1000} s`);
    await sleep(50);
  }
}
/** (review) The window's own ct_ask_status() asked after `from` (an index in the page client's calls) has answered. */
async function statusIn(from, label = "the window's ct_ask_status() answer") {
  const entry = await ui.waitFor(
    () => client.calls.slice(from).find((k) => k.name === "ct_ask_status" && (k.data !== undefined || k.error !== undefined)) ?? null,
    { label, timeout: WAIT }
  );
  await sleep(150); // the session's snapshot after that answer
  return entry.data ?? null;
}
const storageOf = (s) => Object.fromEntries(Array.from({ length: s.length }, (_, i) => [s.key(i), s.getItem(s.key(i))]));

const D = () => document.querySelector("[data-ask-window]");
const box = () => D()?.querySelector("textarea");
const idle = () => !!D() && !D().querySelector("[data-ask-reading]");
const replies = () => [...(D()?.querySelectorAll("[data-ask-reply]") ?? [])];
const lastReply = () => replies().at(-1) ?? null;
const lastLines = () => [...(lastReply()?.querySelectorAll("[data-ask-line]") ?? [])].map((p) => squash(p.textContent));
const question = () => squash(lastReply()?.querySelector("[data-ask-question]")?.textContent ?? "") || null;
const soFar = () => squash(D()?.querySelector("[data-ask-so-far]")?.textContent ?? "") || null;
const answerEls = () => [...(D()?.querySelectorAll("[data-ask-extras] button, [data-ask-answers] button, [data-ask-answers] label") ?? [])];
/** The answers to the question (the extras — Skip, Undo that — are not among them). */
const answers = () =>
  [...(D()?.querySelectorAll("[data-ask-answers] button, [data-ask-answers] label") ?? [])]
    .map((el) => squash(el.textContent))
    .filter((t) => t !== C.summarySkip && t !== C.linkAgain);
const under = () => D()?.querySelector("[data-ask-under]")?.getAttribute("data-ask-under") ?? null;
const summary = () => D()?.querySelector("[data-ask-summary]") ?? null;
const inWindow = (text) => [...(D()?.querySelectorAll("button, a") ?? [])].find((el) => (text instanceof RegExp ? text.test(squash(el.textContent)) : squash(el.textContent) === text));
const askButton = () => ui.queryByRole("button", { name: C.buttonLabel });
const heading = () => ui.document.querySelector("[data-step-heading]")?.textContent ?? "";
const NBSP = String.fromCharCode(160);
const topicsText = () => (ui.document.querySelector('[data-block="topics"]')?.textContent ?? "").split(NBSP).join(" ");
const primary = () => ui.document.querySelector('[data-testid="bar-primary"]');
const primaryText = () => (primary()?.textContent ?? "").split(NBSP).join(" ").trim();
const stored = () => {
  const raw = ui.window.localStorage.getItem("ct-draft-v1");
  return raw ? JSON.parse(raw).draft : null;
};
const specLeft = () => ui.window.sessionStorage.getItem(T.ASK_SPEC_STORAGE_KEY);
const toastUndo = () => [...ui.document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Undo" && (b.closest("li")?.textContent ?? "").includes(REPLACED));

async function hubReady(student = true) {
  await ui.waitFor(() => ui.location().startsWith("/custom-tests") && ui.text().includes("Start a new test"), { label: "the hub's start block", timeout: WAIT });
  if (student) await ui.waitFor(() => ui.text().includes(MATHS), { label: "the subject rows", timeout: WAIT });
  await sleep(400);
}
async function tapButton() {
  const b = await ui.waitFor(() => (askButton() && !askButton().disabled ? askButton() : null), { label: `the "${C.buttonLabel}" button`, timeout: WAIT });
  ui.click(b);
  await opened();
}
async function opened() {
  await ui.waitFor(() => D() && box() && under() && (D().querySelector("[data-ask-opening]") || question() === C.askExam), { label: "the window's body", timeout: WAIT });
}
/** Type a message and press Enter; wait for its reply and `until`. */
async function say(text, until = () => true, label) {
  const t = box();
  assert(t, "the box is there");
  const before = replies().length;
  lastSaid = text;
  ui.type(t, text);
  ui.press("Enter", t);
  await ui.waitFor(() => idle() && replies().length > before && until(), { timeout: WAIT, label: label ?? `the reply to "${text}"` });
}
async function tap(label, until, what) {
  const el = answerEls().find((b) => squash(b.textContent) === label);
  assert(el, `no answer "${label}"; answers: ${JSON.stringify(answers())}`);
  ui.click(el);
  await ui.waitFor(() => idle() && until(), { timeout: WAIT, label: what ?? `after tapping "${label}"` });
}
async function escape() {
  await sleep(250);
  ui.press("Escape", document.activeElement ?? document.body);
  await ui.waitFor(() => !D(), { label: "the window closed", timeout: WAIT });
}
async function seeYourTest(label, wantDraft = () => true) {
  const see = await ui.waitFor(() => summary() && [...summary().querySelectorAll("button, a")].find((b) => squash(b.textContent).startsWith("See your test")), { label: `${label}: "See your test"`, timeout: WAIT });
  ui.click(see);
  await ui.waitFor(() => ui.location() === SETUP && heading() === "Your test is ready", { label: `${label}: Your test (at ${ui.location()})`, timeout: WAIT });
  return ui.waitFor(() => (stored() && wantDraft(stored()) ? stored() : null), { label: `${label}: the draft saved (${JSON.stringify(stored())?.slice(0, 300)})`, timeout: WAIT });
}
async function start(label) {
  const b = await ui.waitFor(() => (primaryText() === "Start test" && !primary().disabled ? primary() : null), { label: `${label}: Start test (is "${primaryText()}")`, timeout: WAIT });
  ui.click(b);
}
async function onRunner(label, n, minutes) {
  const m = await ui.waitFor(() => RUNNER_PATH.exec(ui.location() ?? ""), { label: `${label}: the runner`, timeout: WAIT });
  await ui.waitFor(() => ui.text().includes(`Q 1 of ${n}`), { label: `${label}: "Q 1 of ${n}"`, timeout: WAIT });
  const clock = await ui.waitFor(() => squash(ui.document.querySelector("[role=timer]")?.textContent ?? "") || null, { label: `${label}: the clock`, timeout: WAIT });
  // The timer's own words: "Time left: mm:ss" for a reader, "mm:ss left" on screen.
  assert(new RegExp(`(^|\\D)(${minutes}:00|${minutes - 1}:5\\d)\\s*left$`).test(clock), `${label}: the clock reads ${minutes} minutes: "${clock}"`);
  return testRow(m[1]);
}
const usage = async (key) =>
  (await one("select calls, notes from public.ct_ask_usage where user_id = $1 and day = public.custom_test__day()", [userId(key)])) ?? { calls: 0, notes: 0 };
const builtToday = async (key) =>
  Number((await one("select coalesce(max(created), 0)::int as n from public.custom_test_quota where user_id = $1 and day = public.custom_test__day()", [userId(key)])).n);

/** The day's test limit, as the hub's amber line and the builder's dialog both begin. */
const limitLine = (n) => `You've built ${n} ${n === 1 ? "test" : "tests"} today, the daily limit.`;
const J1_SENTENCE = "Mujhe Arithmetic ke sawal chahiye bhai, kal paper hai";
const MAST = "kuch mast sa";

if (!QUIET) console.log("\nct-ask-journey.test.mjs\n");

// ═════════════════════════════════════════════════════════════════════════════
await leg("[J1 · J11a] the owner's sentence: AI reads it, the window asks the rest, Your test, Start → the runner; one call counted, the books", async () => {
  const usage0 = await usage("studentA");
  openPage("studentA", "/custom-tests", { storage: { "ct-hub-cat": MTS } });
  await hubReady();
  // J11a: Back with the window open lands on the hub, the window closed.
  await tapButton();
  eq(ui.location(), "/custom-tests?ask=1", "the window's address");
  ui.navigate(-1);
  await ui.waitFor(() => !D() && ui.location() === "/custom-tests", { label: "Back: the hub, the window closed", timeout: WAIT });
  const asked = client.calls.length;
  await tapButton();
  // (review) Before the status answers the line always says "AI may read": checked after it.
  const st = await statusIn(asked);
  eq([st?.on_for_me, st?.stop], [true, null], "the window's status: on for this student");
  eq(under(), "ai", "the line under the box: AI may read");

  // The request leaves things out: no number, no time. The phone reads Arithmetic and sends the rest.
  const tidied = Tidy.tidy(J1_SENTENCE).text;
  assert(tidied !== J1_SENTENCE, `the tidied text differs from the typed one (${tidied})`);
  script(pick("Arithmetic"));
  await say(J1_SENTENCE, () => question() === C.askSize, "the AI's reading: How big?");
  eq(legRecords().length, 1, "one request reached the function");
  eq([legRecords()[0].status, legRecords()[0].reply?.ok], [200, true], "the function read it");
  eq(turnOf(fn.gemini.seen.at(-1)).message, tidied, "Google got the tidied text");
  eq(soFar(), C.soFarLine({ exam: "SSC MTS", topics: "Arithmetic", questions: null, minutes: undefined }), "the test so far");
  owe("ok");

  await say("12", () => question() === C.askTime, "How long?");
  await say("15 min", () => !!summary(), "the summary");
  eq(squash(summary().querySelector("p")?.textContent), C.summaryLine({ exam: "SSC MTS", topics: "Arithmetic", questions: 12, minutes: 15 }), "the summary line");
  eq(legRecords().length, 1, "the typed answers were read on the phone");

  const d = await seeYourTest("J1", (x) => x.quick === T.ASK_QUICK_AI);
  eq([d.categories, d.n, d.nTouched, d.time, d.mode], [[MTS], 12, true, { kind: "own", minutes: 15, forN: 12 }, "exam"], "the draft: exam, number, own time, mode");
  assert(/Arithmetic/.test(topicsText()), `the Topics card names Arithmetic: ${topicsText()}`);
  eq(ui.getByRole("spinbutton", { name: "How many questions" }).value, "12", "the number field");
  const page = ui.text();
  assert(page.includes(C.handoffMade) && page.includes(C.handoffExamMode), "the hand-off's two lines");
  assert(!page.includes(C.handoffNoSpec) && !page.includes(REPLACED), "no 'did not come through', no 'replaced'");
  eq(specLeft(), null, "the spec is gone once the builder has read it");

  // One change on Your test, then Start.
  const practice = [...ui.document.querySelectorAll("input[type=radio]")].find((i) => (i.closest("label")?.textContent ?? "").includes("Practice mode"));
  assert(practice, "the Practice mode card");
  ui.click(practice);
  await ui.waitFor(() => stored()?.mode === "practice", { label: "Practice mode saved", timeout: WAIT });
  await start("J1");
  const row = await onRunner("J1", 12, 15);
  eq([row.mode, row.timing, row.total_seconds, row.question_count, row.recipe?.quick], ["practice", "total", 900, 12, "ask-ai"], "the saved test");

  const u = await usage("studentA");
  eq(u.calls - usage0.calls, 1, "one call counted for the student today");
  // The two typed answers read on the phone, and the hand-off.
  await books("J1", [["studentA", ["phone:phone_only", "phone:phone_only", "phone:handoff"]]]);
});

// ═════════════════════════════════════════════════════════════════════════════
await leg("[J2 · J11c] the phone alone: no call; a reload keeps the test; Start → recipe.quick 'ask'", async () => {
  openPage("studentA", "/custom-tests", { storage: { "ct-hub-cat": MTS } });
  await hubReady();
  await tapButton();
  await say("Algebra ke 6 sawal, 10 minute", () => !!summary(), "the summary, read on the phone");
  eq(squash(summary().querySelector("p")?.textContent), C.summaryLine({ exam: "SSC MTS", topics: "Algebra", questions: 6, minutes: 10 }), "the summary line");
  const d = await seeYourTest("J2", (x) => x.quick === T.ASK_QUICK);
  eq([d.n, d.time, d.mode], [6, { kind: "own", minutes: 10, forN: 6 }, "exam"], "the draft");

  // J11c: a reload of the builder after the hand-off.
  const local = storageOf(ui.window.localStorage);
  const session = storageOf(ui.window.sessionStorage);
  const before = JSON.stringify(stored());
  ui.unmount();
  ui = null;
  openPage("studentA", SETUP, { storage: local, session });
  await ui.waitFor(() => heading() === "Your test is ready", { label: "the reloaded builder", timeout: WAIT });
  await sleep(800);
  eq(JSON.stringify(stored()), before, "the reload keeps the test");
  const page = ui.text();
  assert(!page.includes(C.handoffNoSpec), "no 'did not come through' after the reload");
  assert(!page.includes(REPLACED), "no 'replaced' toast after the reload");
  assert(/Algebra/.test(topicsText()), "the Topics card");
  await start("J2");
  const row = await onRunner("J2", 6, 10);
  eq([row.mode, row.total_seconds, row.question_count, row.recipe?.quick], ["exam", 600, 6, "ask"], "the saved test");
  eq(legRecords().length, 0, "no request reached the function");
  await books("J2", [["studentA", ["phone:phone_only", "phone:handoff"]]]);
});

// ═════════════════════════════════════════════════════════════════════════════
await leg("[J3 · J11b · J12] the window asks: next question alone, the unit question, tap and type, Undo, Skip; Back lands on the hub; replaced + Undo", async () => {
  openPage("studentA", "/custom-tests", { storage: { "ct-hub-cat": MTS } });
  await hubReady();
  await tapButton();
  // 13.70: a request with nothing to read gets the next question alone.
  await say("ek test banao", () => question() === C.askTopics, "What do you want to practise?");
  eq(lastLines(), [], "no line before the question (no 'could not understand')");
  // A bare number before the topic: kept, and asked about once the topic is known.
  await say("20", () => question() === C.askTopics, "still the topic");
  await say("maths ka test", () => question() === C.askUnit(20), "the unit question");
  eq(answers(), ["20 questions", "20 min"], "the unit's answers");
  await tap("20 min", () => question() === C.askCount);
  // Undo that, once.
  const undo = inWindow(C.linkAgain);
  assert(undo, `"${C.linkAgain}" is offered`);
  ui.click(undo);
  await ui.waitFor(() => idle() && question() === C.askUnit(20), { label: "Undo: the unit question again", timeout: WAIT });
  await tap("20 questions", () => question() === C.askTime);
  eq(soFar(), C.soFarLine({ exam: "SSC MTS", topics: MATHS, questions: 20, minutes: undefined }), "the test so far");
  // Skip, once: Your test with the usual time.
  const skip = inWindow(C.summarySkip);
  assert(skip, `"${C.summarySkip}" is offered`);
  ui.click(skip);
  await ui.waitFor(() => ui.location() === SETUP && heading() === "Your test is ready", { label: "Skip: Your test", timeout: WAIT });
  const d3 = await ui.waitFor(() => (stored()?.quick === T.ASK_QUICK ? stored() : null), { label: "the draft saved", timeout: WAIT });
  eq([d3.n, d3.time.kind, d3.mode], [20, "suggested", "exam"], "Your test agrees: 20 questions, the usual time, Exam mode");
  assert(topicsText().includes(MATHS), `the Topics card: ${topicsText()}`);
  assert(ui.text().includes(C.handoffMade) && ui.text().includes(C.handoffExamMode), "the hand-off's lines");
  eq(legRecords().length, 0, "nothing reached the function");

  // J11b: Back from Your test does not return to a window.
  ui.navigate(-1);
  await ui.waitFor(() => ui.location() === "/custom-tests" && ui.text().includes("Start a new test"), { label: "Back: the hub", timeout: WAIT });
  await sleep(600);
  assert(!D(), "no window after Back from Your test");

  // J12: a second hand-off over that draft.
  await tapButton();
  await say("percentage ke 5 sawal 10 min", () => !!summary(), "the second summary");
  const see = [...summary().querySelectorAll("button, a")].find((b) => squash(b.textContent).startsWith("See your test"));
  ui.click(see);
  await ui.waitFor(() => ui.location() === SETUP && toastUndo(), { label: "the 'replaced' toast with Undo", timeout: WAIT });
  await ui.waitFor(() => stored()?.n === 5, { label: "the new draft saved", timeout: WAIT });
  ui.click(toastUndo());
  await ui.waitFor(() => stored()?.n === 20, { label: "Undo: the old draft back", timeout: WAIT });
  const back = stored();
  eq([back.nodes, back.time, back.mode, back.quick], [d3.nodes, d3.time, d3.mode, d3.quick], "the old draft, exactly");
  await ui.waitFor(() => !ui.text().includes(C.handoffMade) && !ui.text().includes(C.handoffExamMode), { label: "the hand-off's lines gone", timeout: WAIT });
  eq(legRecords().length, 0, "nothing reached the function");
  await books("J3", [
    ["studentA", ["phone:phone_only", "phone:phone_only", "phone:phone_only", "phone:handoff"]],
    ["studentA", ["phone:phone_only", "phone:handoff"]],
  ]);
});

// ═════════════════════════════════════════════════════════════════════════════
await leg("[J4] no exam settled: Which exam?, typing keeps it open and the message, the tap reads it, the hub's choice follows", async () => {
  openPage("studentB", "/custom-tests");
  await hubReady();
  await tapButton();
  eq(question(), C.askExam, "Which exam?");
  eq(answers(), EXAMS, "the library's exams");
  await say("maths ke 5 sawal", () => true);
  eq(lastLines(), [C.endingExamUnsettled], "tap your exam first");
  eq(answers(), EXAMS, "the question stays open");
  await say("maths ke 5 sawal", () => true, "typed again");
  eq(lastLines(), [C.endingExamUnsettled], "the same line");
  await tap("SSC CGL", () => question() === C.askTime, "the kept message read for SSC CGL");
  eq(soFar(), C.soFarLine({ exam: "SSC CGL", topics: MATHS, questions: 5, minutes: undefined }), "the kept message, read");
  await escape();
  eq(ui.window.localStorage.getItem("ct-hub-cat"), CGL, "the hub's exam (ct-hub-cat)");
  await ui.waitFor(() => ui.queryByRole("button", { name: /Exam: SSC CGL/ }), { label: "the hub's chip follows", timeout: WAIT });
  eq(legRecords().length, 0, "nothing reached the function");
  await books("J4", [["studentB", ["phone:phone_only"]]]);
});

// ═════════════════════════════════════════════════════════════════════════════
await leg("[J5] the limits from the real SQL: per_student 2 → the third message on the phone; per_day reached → site_limit", async () => {
  await world.setAsk({ mode: "on", per_student: 2, per_day: 500 });
  openPage("studentB", "/custom-tests", { storage: { "ct-hub-cat": MTS } });
  await hubReady();
  await tapButton();
  eq(under(), "ai", "AI may read");
  script(pick("Arithmetic"));
  await say(`arithmetic ke 10 sawal ${MAST}`, () => legRecords().length === 1);
  eq(legRecords()[0].status, 200, "the first reading");
  eq(under(), "ai", "one more reading left");
  script(pick("Algebra"));
  await say(`algebra ke sawal ${MAST}`, () => legRecords().length === 2);
  eq([legRecords()[1].status, legRecords()[1].reply?.stop], [200, "daily_limit"], "the second reading, the last of the day");
  await ui.waitFor(() => under() === "phone", { label: "the line under the box: on the phone", timeout: WAIT });
  owe("ok", 2);
  await say(`percentage ke 8 sawal ${MAST}`, () => true, "the third message");
  assert(lastLines().includes(C.failDailyLimit(2, true, null)), `the daily-limit line: ${JSON.stringify(lastLines())}`);
  eq(legRecords().length, 2, "no third call");
  eq((await usage("studentB")).calls, 2, "two calls counted for B");
  await escape();
  // The third message: its words the phone could not read, and the call held back.
  await books("J5a", [["studentB", ["phone:not_understood", "phone:held_back"]]]);

  // The site's day: reached while A's window is open.
  const site = (await tallyNow()).calls ?? 0;
  // (review) Exact, not "at least one": the day's site count is what was there plus every counted request of this file.
  eq(site, (TALLY0.calls ?? 0) + records.filter((r) => r.status === 200 || r.status === 502).length, "the site's calls today");
  assert(site >= 1, "the site has counted calls today");
  openPage("studentA", "/custom-tests", { storage: { "ct-hub-cat": MTS } });
  await hubReady();
  await tapButton();
  eq(under(), "ai", "AI may read on opening");
  await world.setAsk({ mode: "on", per_student: 20, per_day: 1 });
  const usageA = await usage("studentA");
  await say(`arithmetic ke 10 sawal ${MAST}`, () => legRecords().length === 3);
  eq([legRecords()[2].status, legRecords()[2].reply?.code], [429, "site_limit"], "the function's own refusal");
  owe("refused:site_limit");
  assert(lastLines().includes(C.failSiteLimit(true, null)), `the site-limit line: ${JSON.stringify(lastLines())}`);
  await ui.waitFor(() => under() === "phone", { label: "the line under the box changes", timeout: WAIT });
  assert(soFar()?.includes("Arithmetic"), `read on the phone: ${soFar()}`);
  eq((await usage("studentA")).calls, usageA.calls, "a refused call is not counted for the student");
  await say(`algebra ke sawal ${MAST}`, () => true, "the next message");
  eq(legRecords().length, 3, "no further call today");
  // The refused message and the held one: each with words the phone could not read.
  await books("J5b", [["studentA", ["phone:not_understood", "phone:not_understood", "phone:held_back"]]]);
});

// ═════════════════════════════════════════════════════════════════════════════
await leg("[J6] who may use it: testers only, Off, a creator — the button and the function agree", async () => {
  const valid = records.find((r) => !r.direct && r.status === 200)?.body;
  assert(valid, "a request the window built earlier (run with [J1])");
  await world.setAskTester("studentA", true);
  try {
    await world.setAsk({ mode: "testers" });
    // A tester walks J1's start.
    openPage("studentA", "/custom-tests", { storage: { "ct-hub-cat": MTS } });
    await hubReady();
    await tapButton();
    script(pick("Arithmetic"));
    await say(J1_SENTENCE, () => question() === C.askSize, "the tester's AI reading");
    eq(legRecords().map((r) => [r.userKey, r.status]), [["studentA", 200]], "one request, read by the AI");
    owe("ok");
    await escape();
    await closePage();
    // Another student: no button, the link ends on the plain hub, the function refuses.
    openPage("studentB", "/custom-tests", { storage: { "ct-hub-cat": MTS } });
    await hubReady();
    // (review) In testers mode the button waits for ct_ask_status(): its absence means something only after the answer.
    const notTester = await statusIn(0, "the hub's ct_ask_status() for B");
    eq(notTester?.on_for_me, false, "B is not on the list");
    assert(!askButton(), "no button for a student who is not a tester");
    await closePage();
    openPage("studentB", "/custom-tests?ask=1", { storage: { "ct-hub-cat": MTS } });
    await ui.waitFor(() => ui.location() === "/custom-tests", { label: "the ?ask=1 link ends on the plain hub", timeout: WAIT });
    await hubReady();
    assert(!D(), "no window");
    const b = await direct("studentB", valid);
    eq([b.status, b.reply?.code], [403, "off"], "the function refuses a non-tester");
    owe("refused:not_tester");
  } finally {
    await world.setAskTester("studentA", false);
  }
  // Off.
  await world.setAsk({ mode: "off" });
  openPage("studentA", "/custom-tests", { storage: { "ct-hub-cat": MTS } });
  await hubReady();
  assert(!askButton(), "Off: no button");
  const off = await direct("studentA", valid);
  eq([off.status, off.reply?.code], [403, "off"], "Off: refused");
  owe("refused:off");
  await closePage();
  // A creator, with the switch on.
  await world.setAsk({ mode: "on" });
  openPage("creator", "/custom-tests");
  await ui.waitFor(() => ui.text().includes("Custom tests are for student accounts."), { label: "the creator's line", timeout: WAIT });
  await sleep(600);
  assert(!askButton(), "a creator: no button");
  const cr = await direct("creator", valid);
  eq([cr.status, cr.reply?.code], [403, "off"], "a creator: refused");
  owe("refused:off");
  await books("J6", []);
});

// ═════════════════════════════════════════════════════════════════════════════
await leg("[J7] switched Off with the window open: refused, read on the phone, nothing broken; the reload has no button", async () => {
  openPage("studentA", "/custom-tests", { storage: { "ct-hub-cat": MTS } });
  await hubReady();
  await tapButton();
  eq(under(), "ai", "AI may read");
  await world.setAsk({ mode: "off" });
  await say(`arithmetic ke 10 sawal ${MAST}`, () => legRecords().length === 1);
  eq([legRecords()[0].status, legRecords()[0].reply?.code], [403, "off"], "the function refuses");
  owe("refused:off");
  assert(soFar() === C.soFarLine({ exam: "SSC MTS", topics: "Arithmetic", questions: 10, minutes: undefined }), `read on the phone: ${soFar()}`);
  await ui.waitFor(() => under() === "phone", { label: "the line under the box: on the phone", timeout: WAIT });
  const broken = [C.failBusy(true, null), C.failFailed(true, null), C.failSignedOut(true, null), C.failSiteLimit(true, null)];
  assert(!lastLines().some((l) => broken.includes(l)), `no failure line: ${JSON.stringify(lastLines())}`);
  eq(question(), C.askTime, "the next question");
  await closePage();
  openPage("studentA", "/custom-tests", { storage: { "ct-hub-cat": MTS } });
  await hubReady();
  assert(!askButton(), "after a reload the button is gone");
  // The refused message's words the phone could not read; sent while Off, so ct_ask_note refuses it ([J14]).
  await books("J7", [["studentA", ["phone:not_understood"]]]);
});

// ═════════════════════════════════════════════════════════════════════════════
await leg("[J8] Google in trouble through the real function: busy, not JSON, blocked, no answer", async () => {
  openPage("studentA", "/custom-tests", { storage: { "ct-hub-cat": MTS } });
  await hubReady();
  await tapButton();
  // Every key 429.
  script(() => ({ status: 429, body: { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "quota" } } }));
  await say(`arithmetic ke 10 sawal ${MAST}`, () => legRecords().length === 1);
  const busy = legRecords()[0];
  eq([busy.status, busy.reply?.code], [502, "ai_busy"], "every key 429 → ai_busy");
  eq(busy.seenTo - busy.seenFrom, 2, "both keys asked");
  owe("fail:google_refused");
  assert(lastLines().includes(C.failBusy(true, null)), `the busy line: ${JSON.stringify(lastLines())}`);
  eq(soFar(), C.soFarLine({ exam: "SSC MTS", topics: "Arithmetic", questions: 10, minutes: undefined }), "the phone's own reading applied");
  eq(under(), "ai", "AI may still read");
  // The next message works again.
  script(pick("Algebra", "add"));
  await say(`algebra bhi ${MAST}`, () => legRecords().length === 2);
  eq(legRecords()[1].status, 200, "the next message is read");
  owe("ok");
  assert(!lastLines().includes(C.failBusy(true, null)), "no busy line");
  assert(soFar()?.includes("Algebra"), `the AI's reading: ${soFar()}`);
  // A reply that is not JSON.
  script(() => ({ body: geminiBody("Sure! Here is your test: twenty questions.") }));
  await say(`grammar ke 5 sawal ${MAST}`, () => legRecords().length === 3);
  eq([legRecords()[2].status, legRecords()[2].reply?.code], [502, "ai_failed"], "not JSON → ai_failed");
  owe("fail:bad_reply");
  assert(lastLines().includes(C.failFailed(true, null)), `the failed line: ${JSON.stringify(lastLines())}`);
  // A blocked reply.
  script(() => ({ body: { promptFeedback: { blockReason: "SAFETY" } } }));
  await say(`algebra ke 6 sawal ${MAST}`, () => legRecords().length === 4);
  eq([legRecords()[3].status, legRecords()[3].reply?.code], [502, "ai_failed"], "blocked → ai_failed");
  owe("fail:blocked");
  assert(lastLines().includes(C.failFailed(true, null)), `the failed line: ${JSON.stringify(lastLines())}`);
  // An answer that never comes: the function's own budget ends it.
  script(() => ({ hang: true }));
  const t0 = Date.now();
  const before = replies().length;
  lastSaid = `arithmetic ke 8 sawal ${MAST}`;
  ui.type(box(), lastSaid);
  ui.press("Enter", box());
  await ui.waitFor(() => idle() && replies().length > before && legRecords().length === 5 && legRecords()[4].status, { label: "the budget ends it", timeout: 30000 });
  const slow = legRecords()[4];
  const took = Date.now() - t0;
  assert(took >= 7000 && took < 12000, `ended by the function's budget (about 8 s), not the phone's 12 s: ${took} ms`);
  eq(slow.status, 502, "a 502");
  assert(/fail:too_slow/.test(fnLog.slice(slow.logFrom, slow.logTo).join("\n")), `logged too_slow: ${fnLog.slice(slow.logFrom, slow.logTo)}`);
  owe("fail:too_slow");
  // (review) Exact, not "busy or failed": too_slow is not a busy class and the budget leaves no time for a
  // second key, so it is one key tried and ai_failed (contract 4.3: "too slow" is ai_failed).
  eq([slow.reply?.code, slow.seenTo - slow.seenFrom], ["ai_failed", 1], "the budget's ending: ai_failed, one key tried");
  const spent = Number(/ ms=(\d+)/.exec(fnLog.slice(slow.logFrom, slow.logTo).find((l) => / fail:too_slow /.test(l)) ?? "")?.[1]);
  assert(spent >= 7500 && spent < 11000, `the function's own clock: about its 8 s budget, ${spent} ms`);
  assert(lastLines().includes(C.failFailed(true, null)), `the failed line: ${JSON.stringify(lastLines())}`);
  // The four failed messages, each with words the phone could not read; the good reading counts nothing on the phone.
  await books("J8", [["studentA", ["phone:not_understood", "phone:not_understood", "phone:not_understood", "phone:not_understood"]]]);
});

// ═════════════════════════════════════════════════════════════════════════════
await leg("[J9] nothing personal leaves the phone: a phone number, a distress message", async () => {
  openPage("studentA", "/custom-tests", { storage: { "ct-hub-cat": MTS } });
  await hubReady();
  await tapButton();
  await say("mera number 98765 43210 hai, algebra ke sawal", () => true, "the personal message");
  const personalFirst = C.endingPersonal(null).split(". ")[0];
  assert(lastLines().some((l) => l.startsWith(personalFirst)), `the personal-details line: ${JSON.stringify(lastLines())}`);
  await sleep(300);
  for (const digits of ["98765", "43210"]) assert(!ui.allText().includes(digits) && !ui.document.body.innerHTML.includes(digits), `"${digits}" is nowhere on the page`);
  eq(box().value, "", "the box is empty");
  // (review) Nor anywhere it could leave from: the phone's storage, any database call, any function call.
  const leaked = (where, v) => {
    for (const digits of ["98765", "43210"]) assert(!JSON.stringify(v ?? null).includes(digits), `"${digits}" is in ${where}`);
  };
  leaked("localStorage", storageOf(ui.window.localStorage));
  leaked("sessionStorage", storageOf(ui.window.sessionStorage));
  leaked("a database call's arguments", client.calls.map((k) => [k.name, k.args]));
  leaked("a function call", world.functions.calls);
  await say("jeena nahi chahta, test banao", () => true, "the distress message");
  assert(lastLines().includes(C.endingDistress), `the helpline line: ${JSON.stringify(lastLines())}`);
  assert(lastReply().querySelector(`a[href="tel:${C.HELPLINE_NUMBER}"]`), "a link to call 14416");
  eq(question(), null, "no question");
  eq(answers(), [], "nothing to tap: no exams, no answers");
  eq(legRecords().length, 0, "no call");
  await books("J9", [["studentA", ["phone:personal", "phone:distress"]]]);
});

// ═════════════════════════════════════════════════════════════════════════════
await leg("[J10] signed out part way: signed_out, Log in, the plain hub's return link, the window once after", async () => {
  openPage("studentA", "/custom-tests", { storage: { "ct-hub-cat": MTS } });
  await hubReady();
  await tapButton();
  swapTokenNext = world.anonKey;
  await say(`arithmetic ke 10 sawal ${MAST}`, () => legRecords().length === 1);
  eq([legRecords()[0].status, legRecords()[0].reply?.code], [401, "signed_out"], "the function: signed_out");
  assert(lastLines().includes(C.failSignedOut(true, null)), `the line: ${JSON.stringify(lastLines())}`);
  const login = inWindow(C.linkLogin);
  assert(login, '"Log in" shows');
  ui.click(login);
  await ui.waitFor(() => ui.route()?.pattern === "/student-auth", { label: "the login page", timeout: WAIT });
  eq(ui.location(), "/student-auth?returnTo=%2Fcustom-tests", "the return link is the plain hub, never ?ask=1");
  assert(ui.window.sessionStorage.getItem(T.ASK_OPEN_NOTE_KEY), "the one-time note");
  // Signed in again: the login page sends the student to the return link. ("Log in" ended the session this
  // phone held first, so the login page's sign-in is done here: (loose ends 2, M-1).)
  assert((await client.auth.getSession()).data.session === null, '"Log in" ended the session this phone held');
  await client.auth.signInAs("studentA");
  ui.navigate("/custom-tests");
  const reopenedAt = client.calls.length;
  await ui.waitFor(() => D() && ui.location() === "/custom-tests?ask=1", { label: "the window opens once", timeout: WAIT });
  await opened();
  // (review) A new window: nothing of the signed-out one (its thread, its "signed out" memory) came along.
  eq([replies().length, box().value], [0, ""], "an empty thread after the login page");
  await statusIn(reopenedAt);
  eq(under(), "ai", "AI may read again");
  ui.navigate(-1);
  await ui.waitFor(() => !D() && ui.location() === "/custom-tests", { label: "Back: the hub", timeout: WAIT });
  ui.navigate("/custom-tests");
  await hubReady();
  assert(!D(), "not twice");
  eq(ui.window.sessionStorage.getItem(T.ASK_OPEN_NOTE_KEY), null, "the note is used up");
  // The signed-out message's count is not sent while signed out, and the window it lived in is gone after the login page.
  await books("J10", []);
});

// ═════════════════════════════════════════════════════════════════════════════
await leg("[J13] the day's test limit: drawn off at the limit; reached with the window open → the builder's limit line at Start", async () => {
  if ((await builtToday("studentA")) === 0) assert((await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 5, name: "Earlier" }) })).ok, "a test built earlier today");
  const built = await builtToday("studentA");
  await world.setSettings({ max_tests_per_day: built });
  openPage("studentA", "/custom-tests", { storage: { "ct-hub-cat": MTS } });
  await hubReady();
  await ui.waitFor(() => ui.text().includes(limitLine(built)), { label: "the amber line", timeout: WAIT });
  const off = await ui.waitFor(() => askButton(), { label: "the button, drawn off", timeout: WAIT });
  assert(off.disabled, "the button is off");
  ui.click(off);
  await sleep(500);
  eq([ui.location(), !!D()], ["/custom-tests", false], "its tap does nothing");
  await closePage();

  await world.setSettings({ max_tests_per_day: built + 1 });
  openPage("studentA", "/custom-tests", { storage: { "ct-hub-cat": MTS } });
  await hubReady();
  await tapButton();
  // Another phone takes the last test of the day.
  const t = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 5, name: "Other phone" }) });
  assert(t.ok, `create: ${JSON.stringify(t)}`);
  await say("Algebra ke 6 sawal, 10 minute", () => !!summary(), "the summary");
  await seeYourTest("J13", (x) => x.n === 6);
  await start("J13");
  await ui.waitFor(() => ui.text().includes(limitLine(built + 1)), { label: "the builder's own limit line", timeout: WAIT });
  assert(!RUNNER_PATH.test(ui.location()), "no runner");
  eq(legRecords().length, 0, "no call");
  await books("J13", [["studentA", ["phone:phone_only", "phone:handoff"]]]);
});

// ═════════════════════════════════════════════════════════════════════════════
// (review) Three seams no leg above crosses.
await leg("[J15] (review) a shared phone: B's stop does not follow the phone to A; B's note goes in B's name", async () => {
  const usedA = (await usage("studentA")).calls;
  const usedB = (await usage("studentB")).calls;
  assert(usedA + 1 < 20, `A has readings left at the raised limit (${usedA} used)`);
  await world.setAsk({ mode: "on", per_student: usedB + 1, per_day: 500 });
  // One page, one client, as on a real phone: the client service.ts watches, signed in as B.
  const phone = watchedClient ?? world.supabase("studentB");
  await phone.auth.signInAs("studentB");
  let entry = clients.find((c) => c.client === phone);
  if (!entry) clients.push((entry = { client: phone, user: "studentB", leg: current, seen: phone.calls.length }));
  entry.user = "studentB";
  Service.forgetAskStop(); // a fresh page load
  client = phone;
  ui = mountScreen(bundle, { supabase: phone, url: "/custom-tests", routes: ROUTES, width: 360, storage: { "ct-hub-cat": MTS } });
  await hubReady();
  let from = phone.calls.length;
  await tapButton();
  await statusIn(from);
  eq(under(), "ai", "B: AI may read");
  script(pick("Arithmetic"));
  await say(`arithmetic ke 10 sawal ${MAST}`, () => legRecords().length === 1, "B's last AI reading");
  eq([legRecords()[0].userKey, legRecords()[0].status, legRecords()[0].reply?.stop], ["studentB", 200, "daily_limit"], "B's last AI reading of the day");
  owe("ok");
  await ui.waitFor(() => under() === "phone", { label: "B: the line under the box on the phone", timeout: WAIT });
  await say(`algebra ke 6 sawal ${MAST}`, () => true, "B's next message");
  eq(legRecords().length, 1, "B: no second call");
  await escape();
  await notesLanded();
  eq(takeNotes().map((n) => [n.user, n.keys, n.ok]), [["studentB", ["phone:not_understood", "phone:held_back"], true]], "B's note, sent as B before anyone else signs in");

  // B signs out; the admin raises the limit (the page's memory is not the database's); A signs in on the same page.
  await world.setAsk({ mode: "on", per_student: 20, per_day: 500 });
  await phone.auth.signInAs("guest");
  await ui.waitFor(() => ui.text().includes("Log in to build a test"), { label: "the hub, signed out", timeout: WAIT });
  entry.user = "studentA";
  await phone.auth.signInAs("studentA");
  await ui.waitFor(() => !ui.text().includes("Log in to build a test") && ui.text().includes(MATHS), { label: "the hub, A signed in", timeout: WAIT });
  await sleep(400);
  from = phone.calls.length;
  await tapButton();
  eq([replies().length, box().value], [0, ""], "A's window holds nothing of B's");
  await statusIn(from);
  eq(under(), "ai", "A: AI may read (B's stop stayed with B)");
  script(pick("Arithmetic"));
  await say(`arithmetic ke 10 sawal ${MAST}`, () => true, "A's message");
  eq(legRecords().slice(1).map((r) => [r.userKey, r.token === world.tokenOf("studentA"), r.status]), [["studentA", true, 200]], "A's message reaches the function, as A");
  owe("ok");
  eq([(await usage("studentA")).calls, (await usage("studentB")).calls], [usedA + 1, usedB + 1], "one call each, each in their own name");
  await books("J15", []);
});

// ═════════════════════════════════════════════════════════════════════════════
await leg("[J16] (review) a link with ?ask=1 for an allowed student: the window over the plain hub, read by the AI, Close stays on the hub", async () => {
  openPage("studentA", "/custom-tests?ask=1", { storage: { "ct-hub-cat": MTS } });
  await ui.waitFor(() => D() && ui.location() === "/custom-tests?ask=1", { label: "the link opens the window", timeout: WAIT });
  await opened();
  eq([replies().length, box().value], [0, ""], "an empty thread");
  await statusIn(0);
  eq(under(), "ai", "AI may read");
  script(pick("Arithmetic"));
  await say(`arithmetic ke 10 sawal ${MAST}`, () => true, "the link's window reads");
  eq(legRecords().map((r) => [r.userKey, r.status]), [["studentA", 200]], "one request, as A, read by the AI");
  owe("ok");
  eq(soFar(), C.soFarLine({ exam: "SSC MTS", topics: "Arithmetic", questions: 10, minutes: undefined }), "the test so far");
  await escape();
  eq(ui.location(), "/custom-tests", "Close: the plain hub");
  await sleep(800);
  eq([ui.location(), !!D()], ["/custom-tests", false], "and it stays there, closed (the link's own entry was replaced, not left under the window)");
  await books("J16", []);
});

// ═════════════════════════════════════════════════════════════════════════════
await leg("[J17] (review) a reload after the day's AI readings are used: the status says stop, the phone reads alone, no call", async () => {
  const usedB = (await usage("studentB")).calls;
  await world.setAsk({ mode: "on", per_student: usedB, per_day: 500 });
  // A reload keeps the entry's router state: the marked ?ask=1 entry.
  openPage("studentB", { pathname: "/custom-tests", search: "?ask=1", state: { [T.ASK_ROUTER_STATE_KEY]: true } }, { storage: { "ct-hub-cat": MTS } });
  await ui.waitFor(() => D() && ui.location() === "/custom-tests?ask=1", { label: "the marked entry opens the window again", timeout: WAIT });
  await opened();
  eq([replies().length, box().value], [0, ""], "an empty thread");
  const st = await statusIn(0);
  eq([st?.on_for_me, st?.left, st?.stop], [true, 0, "daily_limit"], "ct_ask_status() itself says stop");
  await ui.waitFor(() => under() === "phone", { label: "the line under the box: on the phone", timeout: WAIT });
  await say(`arithmetic ke 10 sawal ${MAST}`, () => true, "a message after the day's readings");
  eq(legRecords().length, 0, "no call");
  assert(lastLines().includes(C.failDailyLimit(usedB, true, null)), `the daily-limit line: ${JSON.stringify(lastLines())}`);
  eq(soFar(), C.soFarLine({ exam: "SSC MTS", topics: "Arithmetic", questions: 10, minutes: undefined }), "read on the phone");
  await books("J17", [["studentB", ["phone:not_understood", "phone:held_back"]]]);
});

// ═════════════════════════════════════════════════════════════════════════════
await leg("[J9 · the whole file] no logged line holds a typed word; Google got the tidied text; every token the student's own; every request passes checkRequest", async () => {
  assert(!ONLY, "the whole file only");
  const viaWindow = records.filter((r) => !r.direct);
  assert(viaWindow.length >= 10, `requests through the window: ${viaWindow.length}`);
  // (review) Exact, leg by leg: a request too many (a resend) or too few (a held one) shows here.
  const perLeg = {};
  for (const r of viaWindow) add(perLeg, /^\[[^\]]*\]/.exec(r.leg)[0]);
  eq(sortedEntries(perLeg), sortedEntries({ "[J1 · J11a]": 1, "[J5]": 3, "[J6]": 1, "[J7]": 1, "[J8]": 5, "[J10]": 1, "[J15]": 2, "[J16]": 1 }), "the window's requests, leg by leg");
  // Typed words (5 letters or more), never in a logged line.
  const typed = new Set();
  for (const r of viaWindow) for (const w of String(r.said ?? "").toLowerCase().match(/[a-z]{5,}/g) ?? []) typed.add(w);
  for (const line of fnLog) {
    const text = line.slice("[custom-test-ask]".length).toLowerCase();
    for (const w of typed) assert(!text.includes(w), `a logged line holds "${w}": ${line}`);
  }
  for (const r of viaWindow) {
    eq(r.token, world.tokenOf(r.userKey), `${r.leg}: the student's own token`);
    eq(r.body?.message, Tidy.tidy(r.said).text, `${r.leg}: the request carried the tidied text`);
    assert(FnAsk.checkRequest(r.body), `${r.leg}: the request passes checkRequest`);
    assert(r.reply?.code !== "bad_request", `${r.leg}: refused as bad_request`);
    for (let i = r.seenFrom; i < r.seenTo; i++) eq(turnOf(fn.gemini.seen[i]).message, Tidy.tidy(r.said).text, `${r.leg}: Google got the tidied text`);
  }
  eq(unscripted, [], "no request reached Google unscripted");
});

// ═════════════════════════════════════════════════════════════════════════════
await leg("[J14] the books balance: tally, usage and state equal the hand count; the console held nothing unexpected", async () => {
  assert(!ONLY && failed === 0, "every leg ran and passed");
  takeNotes();
  const now = await tallyNow();
  const moved = {};
  for (const k of new Set([...Object.keys(now), ...Object.keys(TALLY0)])) if ((now[k] ?? 0) !== (TALLY0[k] ?? 0)) moved[k] = (now[k] ?? 0) - (TALLY0[k] ?? 0);
  eq(sortedEntries(moved), sortedEntries(want(true)), "the whole tally");
  for (const user of ["studentA", "studentB", "creator"]) {
    const calls = records.filter((r) => r.userKey === user && (r.status === 200 || r.status === 502)).length;
    const okNotes = notes.filter((n) => n.user === user && n.ok).length;
    const u = await usage(user);
    eq([Number(u.calls ?? 0), Number(u.notes ?? 0)], [calls, okNotes], `${user}'s usage row (calls, notes)`);
  }
  for (const n of notes.filter((x) => !x.ok)) assert(n.leg.startsWith("[J7]") && n.reason === "off", `a note refused outside [J7]'s Off: ${JSON.stringify(n)}`);
  const state = await one("select last_ok_model, last_fail_class from public.ct_ask_state");
  const lastFail = [...fnLog].reverse().map((l) => / fail:([a-z_]+)/.exec(l)?.[1]).find(Boolean);
  eq([state?.last_ok_model, state?.last_fail_class], [MODEL, lastFail], "the state row");
  // React Router's two v7 future-flag notices come from the test harness's MemoryRouter (printed once per process), not from a page.
  eq(consoleTrouble.filter((t) => !(t.kind === "warn" && t.text.startsWith("⚠️ React Router Future Flag Warning:"))), [], "the console");
});

// ═════════════════════════════════════════════════════════════════════════════
async function runMutants() {
  const names = Object.keys(MUTANTS);
  const results = {};
  const runOne = (name) =>
    new Promise((done) => {
      const child = spawn(process.execPath, [SELF], {
        cwd: ROOT,
        env: { ...process.env, CT_ASK_JOURNEY_MUTATE: name, CT_ASK_JOURNEY_ONLY: MUTANTS[name].legs },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let out = "";
      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (out += d));
      child.on("close", (code) => done((results[name] = { code, out })));
    });
  const queue = [...names];
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      while (queue.length) await runOne(queue.shift());
    }),
  );
  return results;
}
if (!MUTANT && !ONLY) {
  const results = await runMutants();
  for (const [name, m] of Object.entries(MUTANTS)) {
    await leg(`[M] ${name} is caught by ${m.caughtBy.trim()}`, async () => {
      const r = results[name];
      assert(r.code !== 0, `the mutant passed every leg (exit ${r.code}):\n${r.out.slice(-800)}`);
      assert(r.out.includes(`FAILED: ${m.caughtBy}`), `not caught by ${m.caughtBy}:\n${r.out.slice(-800)}`);
    });
  }
}

fn.close();
await world.close?.();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
