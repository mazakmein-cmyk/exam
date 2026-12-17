/**
 * CREATE CUSTOM TEST WITH AI — THE WINDOW'S STEPS AS PLAIN CODE (ask/turn.ts)
 *
 * Run with: node src/__tests__/ct-ask-turn.test.mjs
 *
 * Drives the real modules (turn.ts and everything under it: tidy, words, read,
 * outline, spec, talk, handoff, service; quick.ts askDraft) with no screen. The
 * trees are the two real syllabuses, SSC MTS and JEE Main
 * (src/data/syllabusSeed); the io is scripted, with a fake clock and fake
 * timers; section [15] wires the REAL io (askLiveIo: api.ts, service.ts) to the
 * PGlite world. docs/custom-tests-ask.md is the contract (sections 7, 8, 9.3,
 * 14), plan 2, 9.2 and 18 what the student sees.
 *
 *   [1] purity          the session part touches no global (window, storage,
 *                       Date.now, setTimeout, the Supabase client); askLiveIo
 *                       wires ctAskStatus / ctAskNote / askCall / askStopToday
 *   [2] the snapshot    useSyncExternalStore-friendly: the same object until
 *                       something changes, a new one when it does; listeners
 *   [3] the status      rule 4: asked on every open, again on a new day; on_for_me
 *                       with left > 0 and no stop = AI may read; null, a
 *                       refusal, a wrong shape or a throw = phone only, the line
 *                       under the box says so; signed out: no status call
 *   [4] one message     rules 1 and 5: tidy → read → ending → 7.3 → outline /
 *                       request → call → readReply against the outline SENT →
 *                       merge → talk; the tidied text is sent; each condition of
 *                       7.3; phone:held_back exactly when a limit, the switch or
 *                       the status alone held it back; a body over 36 KB and an
 *                       exam too large stay on the phone, uncounted
 *   [5] the exam        rule 2: another exam named → read again against its
 *                       tree, fetched first; named with none settled; an exam
 *                       tap → onExam and the kept message read again
 *                       (reread: true); undo across an exam → onExam; an exam
 *                       AI reading names; a tree that cannot be fetched
 *   [6] filters         rule 3: view.need → the tree under the filters, passed
 *                       back with the key unchanged; a late answer dropped
 *   [7] the replies     rule 6 and plan 18, row by row: left / stop, the stop
 *                       held for the day (no call goes out), daily / site limit
 *                       once, off, test_limit, signed_out (Log in, no more
 *                       calls, never held back), ai_busy, ai_failed,
 *                       bad_request, the wait running out, a reply of no shape
 *   [8] one at a time   rule 7: send while busy does nothing; close aborts the
 *                       call (the AbortSignal) and its late reply changes
 *                       nothing; the message comes back to the box; "Still
 *                       reading" at ASK_STILL_READING_MS, not before
 *   [9] the note        rule 8: on close and at hand-off, only what was counted
 *                       since, never twice, nothing when nothing was counted, a
 *                       failure silent and not retried, more than 12 sent later
 *  [10] the hand-off    rule 9: write → note → onHandoff; a storage that refuses;
 *                       the spec askDraft accepts
 *  [11] the thread      rule 10: kept across close / open; another account or
 *                       setHubExam before a message starts it again; after a
 *                       message the session keeps its exam
 *  [12] never throws    rule 11: every io throwing or answering nonsense; no
 *                       timer left after close
 *  [13] plan 2          the six examples end to end, phone only and with AI
 *                       reading; "Which exam?" staying open; "Which one?"
 *  [14] privacy         personal details and distress, AI on and off: nothing
 *                       sent, no digit or address in any line or the thread
 *   [W] the window      snapshot.soFar, "the test so far" after each message
 *                       (plan 9.2): the parts known, the time only once said;
 *                       the line under the box says "AI may read" while the
 *                       status is asked again on a later open (contract 13.51)
 *   [R] window review   contract 13.54: "Which exam?" never alone (the intro
 *                       item), an exam's opening without lines 2–4 once said,
 *                       also when the exam is named; 13.55: a throw in a turn
 *                       gives one trouble line; an unreadable tree is a
 *                       failure, never an unhandled rejection
 *   [P] polish list     items 5 and 6 (contract 13.54, 13.55): the three
 *                       sentences once per thread whatever the start, the tap,
 *                       a named exam or a later exam change; a message whose
 *                       talk step throws, a tap whose context throws, a throw
 *                       after close or a restart (no line), a thread that
 *                       cannot start (one line, the next message starts it)
 *  [P2] (review 2b)     a hostile second pass: an exam NAMED after an undo to
 *                       "Which exam?" gets its opening as a tapped one does; a
 *                       thread that cannot start still says the three
 *                       sentences, and a message sent to it goes back into the
 *                       box; undo, Skip and See that throw: one trouble line
 *   [F] final review    a message kept while "Which exam?" is open is read
 *                       after the exam (typed or tapped), each kept message in
 *                       order, with no question open and its one AI call then;
 *                       Undo after that exam gives "Which exam?" back; the line
 *                       under the box at Send decides whether a message may go
 *                       to Google; "again" with myTests false / null / true;
 *                       (loose ends) L-1 the short test lets go of the kept
 *                       messages; L-2 two or more kept messages read again
 *                       give ONE reply (every line, the last reading's
 *                       question; cut short: shown before the trouble line;
 *                       closed: nothing), one kept message byte for byte as
 *                       before; L-3 a number beside "marks" is no count;
 *                       L-4 the same message twice in a row is read (and
 *                       sent, and counted) once, and stays on the phone if
 *                       either copy was typed under the phone line
 *  [15] the real io   askLiveIo over the PGlite world: ct_ask_status /
 *                       ct_ask_note / the edge function (world.functions) /
 *                       the real "stop for today"
 *  [16] the checks bite each mutant below makes this suite fail (child runs);
 *                       a mutant with `fails` names the test that must fail
 *                       (a child prints "FAILED: name" for each failed test)
 *
 * CT_MUTATE: a JSON list of {"file": "ask/turn.ts", "find": "...", "replace":
 * "..."} rewrites applied in memory to the bundled source (paths under
 * src/lib/customTests); each "find" must be there. CT_ASK_TURN_WORLD=0 skips
 * [15]. Bundled in memory by esbuild; the Supabase client is a proxy to
 * globalThis.__ctSupabase. Exits 1 on any failure; the last line is
 * "N passed, M failed".
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "module";
import { readFileSync } from "fs";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";

const HERE = fileURLToPath(import.meta.url);
const ROOT = resolve(dirname(HERE), "../..");
const require = createRequire(resolve(ROOT, "package.json"));
const CHILD = process.env.CT_ASK_TURN_CHILD === "1";
const QUIET = CHILD;
const WORLD = process.env.CT_ASK_TURN_WORLD !== "0";

const { build } = require("esbuild");

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    if (!QUIET) console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    if (!QUIET) {
      const where = (e?.stack ?? "").split("\n").find((l) => l.includes("ct-ask-turn.test")) ?? "";
      console.log(`  ❌ ${name}\n     → ${String(e?.message ?? e).slice(0, 1500)}\n       ${where.trim().slice(0, 200)}`);
    } else console.log(`FAILED: ${name}`);
    failed++;
  }
}
const section = (t) => !QUIET && console.log(`\n${t}`);

// ─── Load the real modules ──────────────────────────────────────────────────
const ENTRY = `
export * from "@/lib/customTests/ask/turn";
export * from "@/lib/customTests/ask/types";
export * as C from "@/lib/customTests/ask/copy";
export { tidy } from "@/lib/customTests/ask/tidy";
export { normKey, isPersonal } from "@/lib/customTests/ask/words";
export { readHandoff } from "@/lib/customTests/ask/handoff";
export { askStopToday, forgetAskStop } from "@/lib/customTests/ask/service";
export { askDraft } from "@/lib/customTests/quick";
export { buildTreeIndex } from "@/lib/customTests/tree";
export { suggestedMinutes } from "@/lib/customTests/setup";
export { localDay } from "@/lib/customTests/format";
`;
const SUPABASE_STUB = `
  function current() {
    const c = globalThis.__ctSupabase;
    if (!c) throw new Error("no Supabase client in this test");
    return c;
  }
  export const supabase = new Proxy({}, {
    get(_t, key) { const c = current(); const v = c[key]; return typeof v === "function" ? v.bind(c) : v; },
    has(_t, key) { return key in current(); },
  });
`;
const MUTATIONS = process.env.CT_MUTATE ? JSON.parse(process.env.CT_MUTATE) : [];
const fsMod = require("node:fs");
for (const m of MUTATIONS) {
  const text = fsMod.readFileSync(resolve(ROOT, "src/lib/customTests", m.file), "utf8").replace(/\r\n/g, "\n");
  if (!text.includes(m.find)) throw new Error(`CT_MUTATE: "${m.find}" is not in ${m.file}`);
}
const bundled = await build({
  stdin: { contents: ENTRY, resolveDir: ROOT, loader: "ts" },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  alias: { "@": resolve(ROOT, "src") },
  logLevel: "error",
  plugins: [
    {
      name: "mutate",
      setup(b) {
        if (!MUTATIONS.length) return;
        b.onLoad({ filter: /src[\\/]lib[\\/]customTests[\\/].*\.ts$/ }, async (args) => {
          let text = fsMod.readFileSync(args.path, "utf8").replace(/\r\n/g, "\n");
          for (const m of MUTATIONS) {
            if (!args.path.replace(/\\/g, "/").endsWith(`/customTests/${m.file}`)) continue;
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
// service.ts watches the account through the client the first time askCall runs: a quiet stand-in until [15].
globalThis.__ctSupabase = { auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) }, functions: { invoke: async () => ({ data: null, error: { message: "no function here" } }) } };
const M = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString("base64")}`);
const C = M.C;

// ─── The two real syllabuses as trees ───────────────────────────────────────
const seed = (file) => JSON.parse(readFileSync(resolve(ROOT, "src/data/syllabusSeed", file), "utf8"));
const MTS = "ssc-mts";
const JEE = "jee-main";
const SEEDS = { [MTS]: seed("ssc-mts.json"), [JEE]: seed("jee-main.json") };
/** Questions a topic holds: 5 each, except the thin chapters plan 2's examples need. */
const THIN = { Percentage: [5], "Profit and Loss": [4], "Number Series": [5, 5, 2] };
function treeOf(category, { per = null, filtered = false } = {}) {
  const s = SEEDS[category];
  const nodes = [];
  let id = 0;
  for (const sub of s.subjects) {
    const sid = `${category}-${++id}`;
    const subNode = { id: sid, parent: null, level: 2, name: sub.name, key: M.normKey(sub.name), category, n: 0 };
    nodes.push(subNode);
    for (const ch of sub.chapters) {
      const cid = `${category}-${++id}`;
      const chNode = { id: cid, parent: sid, level: 3, name: ch.name, key: M.normKey(ch.name), category, n: 0 };
      nodes.push(chNode);
      ch.topics.forEach((tp, i) => {
        const thin = category === MTS ? THIN[ch.name] : null;
        let n = thin ? thin[i] ?? 0 : 5;
        if (per != null) n = Math.min(n, per);
        if (n > 0) nodes.push({ id: `${category}-${++id}`, parent: cid, level: 4, name: tp, key: M.normKey(tp), category, n });
        chNode.n += n;
      });
      subNode.n += chNode.n;
    }
  }
  const total = nodes.filter((x) => x.level === 4).reduce((t, x) => t + x.n, 0);
  return {
    ok: true,
    total,
    untagged: 0,
    nodes,
    facets: {
      paper_types: [{ v: "pyq", n: total }],
      years: [{ v: 2023, n: Math.floor(total / 2) }, { v: 2024, n: total - Math.floor(total / 2) }],
      answer_types: [{ v: "single", n: total }],
      papers: [],
      history: { unseen: total, wrong: filtered ? 0 : 7 },
    },
  };
}
const TREES = { [MTS]: treeOf(MTS), [JEE]: treeOf(JEE) };
const INDEX = { [MTS]: M.buildTreeIndex(TREES[MTS]), [JEE]: M.buildTreeIndex(TREES[JEE]) };
const PACE = { [MTS]: 81, [JEE]: 144 };
const LIMITS = { max_questions: 100, max_minutes: 300, max_tests_per_day: 10, max_saved: 50 };
const cat = (key, name, tree) => ({ key, name, questions: tree.total, papers: 3, languages: [{ code: "en", questions: tree.total, papers: 3 }], seconds_per_question: PACE[key] });
const BANK = {
  ok: true, enabled: true, sharing: true, role: "student", limits: LIMITS, today: { created: 0, left: 10 },
  groups: [
    { id: "g1", name: "SSC", slug: "ssc", sort_order: 1, categories: [cat(MTS, "SSC MTS", TREES[MTS])] },
    { id: "g2", name: "Engineering", slug: "eng", sort_order: 2, categories: [cat(JEE, "JEE Main", TREES[JEE])] },
  ],
};
const MTS_EXAM = { category: MTS, name: "SSC MTS", language: "en" };
const JEE_EXAM = { category: JEE, name: "JEE Main", language: "en" };
const rowNamed = (category, name) => {
  for (const r of INDEX[category].rows.values()) if (r.name === name) return r;
  throw new Error(`no row ${name}`);
};
const MATHS = "Numerical and Mathematical Ability";

// ─── A scripted io: fake clock, fake timers, scripted calls ─────────────────
const T0 = new Date(2026, 11, 10, 10, 0, 0).getTime();
const DAY = 24 * 60 * 60 * 1000;
const STATUS_ON = { ok: true, mode: "on", on_for_me: true, left: 20, stop: null };
const tick = async (n = 12) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
};
function defer() {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
}
function memStorage({ refuse = false } = {}) {
  const map = new Map();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      if (refuse) throw new Error("QuotaExceededError");
      map.set(k, String(v));
    },
    removeItem: (k) => map.delete(k),
  };
}
const LINE = M.ASK_OUTLINE_LINE;
/** The outline line number of a row name in what was sent. */
function lineOf(body, name) {
  const i = body.outline.findIndex((l) => LINE.exec(l)?.[3] === name);
  if (i < 0) throw new Error(`"${name}" is not in the outline sent`);
  return { line: i + 1, name };
}
const okReply = (parse, left = 19, stop = null) => ({ ok: true, parse, left, stop });

/**
 * A session over a scripted io. S (the script) may be changed mid-test:
 *   S.status   a value, or a function (may throw / return a promise)
 *   S.reply    (request, signal) => AskReply | Promise
 *   S.learnt   what service.ts would say ("stop for today")
 *   S.tree     (scope) => tree | null | Promise
 *   S.account  the user id or null
 *   S.noteFails
 */
function harness(over = {}) {
  const S = {
    status: STATUS_ON,
    reply: () => ({ ok: false, code: "ai_failed" }),
    learnt: null,
    tree: (scope) => {
      const filtered = scope.paper_types || scope.years || scope.answer_types || scope.history !== "any";
      return filtered ? treeOf(scope.categories[0], { per: 2, filtered: true }) : TREES[scope.categories[0]];
    },
    account: "user-a",
    noteFails: false,
    ...over.script,
  };
  const log = { status: 0, notes: [], calls: [], trees: [], exams: [], handoffs: 0, logins: 0, order: [] };
  const clock = { t: T0 };
  const timers = new Map();
  let seq = 0;
  const storage = over.storage ?? memStorage();
  const io = {
    status: async () => {
      log.status++;
      return typeof S.status === "function" ? S.status() : S.status;
    },
    note: async (keys) => {
      log.notes.push(keys);
      log.order.push("note");
      if (S.noteFails) throw new Error("network");
      return { ok: true, counted: keys.length };
    },
    call: (request, signal) => {
      log.calls.push({ request, signal });
      return S.reply(request, signal);
    },
    learnt: () => S.learnt,
    tree: async (scope) => {
      log.trees.push(scope);
      return S.tree(scope);
    },
    account: () => S.account,
    now: () => clock.t,
    setTimer: (fn, ms) => {
      const id = ++seq;
      timers.set(id, { fn, at: clock.t + ms });
      return id;
    },
    clearTimer: (id) => timers.delete(id),
    storage,
  };
  const s = M.createAskSession({
    bank: over.bank ?? BANK,
    limits: over.limits ?? LIMITS,
    category: "category" in over ? over.category : MTS,
    perStudent: over.perStudent ?? null,
    ...("myTests" in over ? { myTests: over.myTests } : {}),
    io: over.io ? over.io(io) : io,
    onExam: (c) => log.exams.push(c),
    onHandoff: () => {
      log.handoffs++;
      log.order.push("handoff");
    },
    onLogin: () => log.logins++,
  });
  const advance = (ms) => {
    clock.t += ms;
    for (const [id, t] of [...timers]) {
      if (t.at <= clock.t) {
        timers.delete(id);
        t.fn();
      }
    }
  };
  return { s, S, io, log, clock, timers, storage, advance, snap: () => s.getSnapshot() };
}

const last = (h, kind = "reply") => [...h.snap().thread].reverse().find((x) => x.kind === kind);
const lines = (h) => last(h)?.view.lines ?? [];
const qText = (h) => h.snap().view?.question?.text ?? null;
const offers = (h) => (h.snap().view?.question?.offers ?? []).map((o) => C.offerLabel(o));
const allText = (h) => JSON.stringify(h.snap().thread) + JSON.stringify(h.snap().view);
const tallyOf = (h) => h.log.notes.flat();
const sugg = (n, pace) => M.suggestedMinutes(n, pace, 300);
const eq = (a, b, m) => assert.deepEqual(a, b, m);

// ═══ [1] purity ═════════════════════════════════════════════════════════════
section("[1] purity: the session part touches no global; askLiveIo wires the real ones");

const SOURCE = readFileSync(resolve(ROOT, "src/lib/customTests/ask/turn.ts"), "utf8").replace(/\r\n/g, "\n");
await test("outside askLiveIo: no window, storage, Date.now, setTimeout / clearTimeout, React or Supabase client", () => {
  const cut = SOURCE.indexOf("export function askLiveIo");
  assert.ok(cut > 0, "askLiveIo is there");
  const session = SOURCE.slice(0, cut).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  for (const bad of [/\bwindow\b/, /sessionStorage/, /localStorage/, /Date\.now/, /\bsetTimeout\b/, /\bclearTimeout\b/, /\bsetInterval\b/, /from "react"/, /integrations\/supabase/, /new Date\b/]) {
    assert.ok(!bad.test(session), `the session part uses ${bad}`);
  }
});
await test("askLiveIo wires ctAskStatus, ctAskNote, askCall(request, {signal}), askStopToday, the clock, timers and sessionStorage", () => {
  const live = SOURCE.slice(SOURCE.indexOf("export function askLiveIo"));
  for (const want of ["ctAskStatus()", "ctAskNote(keys)", "askCall(request, { signal })", "askStopToday(at)", "Date.now()", "setTimeout(fn, ms)", "clearTimeout(", "window.sessionStorage"]) {
    assert.ok(live.includes(want), `askLiveIo has ${want}`);
  }
  const io = M.askLiveIo({ tree: async () => null, account: () => "x", storage: null });
  eq(Object.keys(io).sort(), ["account", "call", "clearTimer", "learnt", "note", "now", "setTimer", "status", "storage", "tree"]);
  assert.equal(io.storage, null);
  assert.ok(Math.abs(io.now() - Date.now()) < 1000);
});
await test("askExamsOf: the bank's exams in its order with their language; askScopeOf: no nodes, empty filters as null", () => {
  eq(M.askExamsOf(BANK), [MTS_EXAM, JEE_EXAM]);
  eq(M.askExamsOf(null), []);
  eq(M.askScopeOf(MTS_EXAM), { categories: [MTS], language: "en", nodes: null, paper_types: null, years: null, papers: null, answer_types: null, history: "any" });
  eq(M.askScopeOf(MTS_EXAM, { paper_types: ["pyq"], years: [2023], papers: [], answer_types: [], history: "wrong" }), { categories: [MTS], language: "en", nodes: null, paper_types: ["pyq"], years: [2023], papers: null, answer_types: null, history: "wrong" });
});

// ═══ [2] the snapshot ═══════════════════════════════════════════════════════
section("[2] the snapshot: the same object until something changes");

await test("getSnapshot returns the same object while nothing happens, a new one on each change; listeners hear it; unsubscribe works", async () => {
  const h = harness();
  const a = h.snap();
  assert.equal(h.snap(), a, "same object, twice");
  eq([a.open, a.thread, a.view, a.busy, a.canSend], [false, [], null, false, false], "before the first open");
  let heardN = 0;
  const off = h.s.subscribe(() => heardN++);
  await h.s.open();
  await tick();
  const b = h.snap();
  assert.notEqual(b, a, "a new object after open");
  assert.equal(h.snap(), b, "and that one stays");
  assert.ok(heardN >= 1);
  eq([b.open, b.canSend, b.thread[0].kind, b.thread[0].exam], [true, true, "opening", MTS_EXAM]);
  off();
  const before = heardN;
  await h.s.send("percentage 10 sawal 15 min");
  assert.equal(heardN, before, "an unsubscribed listener hears nothing");
  assert.notEqual(h.snap(), b);
});

await test("the opening's examples come from the exam's own tree, with numbers it can fill", async () => {
  const h = harness();
  await h.s.open();
  await tick();
  const op = h.snap().thread[0];
  assert.equal(op.kind, "opening");
  assert.ok(op.examples && op.examples.english && op.examples.hindi && op.examples.noTimer, "three examples");
  eq(h.log.trees.map((s) => s.categories), [[MTS]], "the tree of SSC MTS, fetched once");
});

// ═══ [3] the status ═════════════════════════════════════════════════════════
section("[3] the status (rule 4)");

const NEEDS_AI = "percentage 10 questions aur kuch mast sa"; // words left over: would go to AI reading

await test("on_for_me, left > 0, stop null: AI may read — the line under the box says so, the message is sent", async () => {
  const h = harness({ script: { reply: (req) => okReply({ intent: "build" }) } });
  await h.s.open();
  eq([h.log.status, h.snap().under, h.snap().left], [1, "ai", 20]);
  await h.s.send(NEEDS_AI);
  assert.equal(h.log.calls.length, 1);
});

for (const [label, status] of [
  ["null (the SQL is not pasted)", null],
  ["a refusal", { ok: false, reason: "not_enabled" }],
  ["a wrong shape", { ok: true, mode: "maybe", on_for_me: true, left: 3, stop: null }],
  ["left as a string", { ok: true, mode: "on", on_for_me: true, left: "3", stop: null }],
  ["a thrown error", () => { throw new Error("Failed to fetch"); }],
  ["a rejected promise", () => Promise.reject(new Error("500"))],
]) {
  await test(`status ${label}: phone only, the line says so, no call, phone:held_back counted`, async () => {
    const h = harness({ script: { status } });
    await h.s.open();
    eq(h.snap().under, "phone");
    await h.s.send(NEEDS_AI);
    eq(h.log.calls.length, 0, "nothing sent");
    assert.ok(lines(h).includes(C.notUnderstood("kuch mast sa")), "the phone's own reading, with its left-over words");
    h.s.close();
    eq(tallyOf(h).filter((k) => k === "phone:held_back").length, 1);
  });
}

await test("while the status has not answered the line says AI may read (true until it says otherwise); a message waits for it", async () => {
  const d = defer();
  const h = harness({ script: { status: () => d.promise, reply: () => okReply({ intent: "build" }) } });
  const opening = h.s.open();
  eq(h.snap().under, "ai");
  const p = h.s.send(NEEDS_AI);
  await tick();
  eq(h.log.calls.length, 0, "no call before the status answers");
  d.resolve(STATUS_ON);
  await opening;
  await p;
  eq(h.log.calls.length, 1, "sent once it said yes");
});

await test("on_for_me false (mode off, not a tester): phone, held_back counted; stop in the status: phone", async () => {
  for (const status of [{ ok: true, mode: "off", on_for_me: false, left: 0, stop: null }, { ok: true, mode: "testers", on_for_me: false, left: 0, stop: null }, { ok: true, mode: "on", on_for_me: true, left: 0, stop: "daily_limit" }, { ok: true, mode: "on", on_for_me: true, left: 0, stop: "site_limit" }]) {
    const h = harness({ script: { status } });
    await h.s.open();
    eq([h.snap().under, h.snap().left], ["phone", 0], JSON.stringify(status));
    await h.s.send(NEEDS_AI);
    eq(h.log.calls.length, 0);
    h.s.close();
    eq(tallyOf(h).filter((k) => k === "phone:held_back").length, 1, JSON.stringify(status));
  }
});

await test("asked again on every open(), and when the day has changed since its last answer", async () => {
  const h = harness();
  await h.s.open();
  h.s.close();
  await h.s.open();
  eq(h.log.status, 2, "each open");
  await h.s.send("percentage 10 sawal");
  eq(h.log.status, 2, "same day: not asked again");
  h.clock.t += DAY;
  await h.s.send("15 min");
  eq(h.log.status, 3, "a new day: asked again");
});

await test("a status that said no yesterday is asked again today before a message is read; today's yes lets the NEXT message go (the one typed under 'Nothing is sent to Google' never goes)", async () => {
  const h = harness({ script: { status: { ok: true, mode: "on", on_for_me: true, left: 0, stop: "daily_limit" }, reply: () => okReply({ intent: "build" }) } });
  await h.s.open();
  eq(h.snap().under, "phone");
  h.clock.t += DAY;
  h.S.status = STATUS_ON;
  await h.s.send(NEEDS_AI);
  // (final review, T-4) The line on screen at Send said nothing is sent: that message stays on the phone.
  eq([h.log.status, h.log.calls.length, h.snap().under], [2, 0, "ai"]);
  await h.s.send("aur kuch mast sa");
  eq(h.log.calls.length, 1, "the next message, typed under 'AI may read', goes");
});

await test("signed out: no status call, the phone line, nothing sent, never phone:held_back", async () => {
  const h = harness({ script: { account: null, reply: () => okReply({ intent: "build" }) } });
  await h.s.open();
  eq([h.log.status, h.snap().under], [0, "phone"]);
  await h.s.send(NEEDS_AI);
  eq(h.log.calls.length, 0);
  h.s.close();
  eq(h.log.notes, [], "and the note is not sent for a signed-out student");
});

// ═══ [4] one message ════════════════════════════════════════════════════════
section("[4] one message (rules 1 and 5; contract 7.3)");

await test("what is sent is the tidied text, with the settled exam first, its outline, what is known and the open question", async () => {
  const h = harness({ script: { reply: () => okReply({ intent: "build" }) } });
  await h.s.open();
  await h.s.send("Percentage ke Bees sawal aur kuch MAST sa");
  const { request } = h.log.calls[0];
  eq(request.message, M.tidy("Percentage ke Bees sawal aur kuch MAST sa").text);
  assert.ok(request.message.includes("20") && !request.message.includes("Bees") && !request.message.includes("MAST"), "digits, lower case");
  eq([request.exam, request.exams], ["SSC MTS", ["SSC MTS", "JEE Main"]]);
  eq(request.today, M.localDay(T0));
  assert.ok(request.outline.length > 100 && LINE.test(request.outline[0]), "the outline of SSC MTS");
  eq([request.known.topics, request.known.questions, request.asked], [[], null, null], "known as before this message");
});

await test("the reply is read against the outline SENT with that message: its line numbers name rows of that outline", async () => {
  let sentBody = null;
  const h = harness({
    script: {
      reply: (req) => {
        sentBody = req;
        return okReply({ intent: "build", topics: { change: "replace", all: false, lines: [lineOf(req, "Time and Work")] }, questions: 20 });
      },
    },
  });
  await h.s.open();
  await h.s.send("kaam aur samay wale 20 sawal do");
  const v = h.snap().view;
  assert.ok(sentBody);
  assert.ok(v.summary === null || v.summary.includes("Time and Work") || v.question, "read");
  const spec = JSON.stringify(h.snap().thread);
  assert.ok(spec.includes("Time and Work") || qText(h) === C.askTime, "Time and Work picked");
  eq(h.snap().view.question?.id ?? null, "time", "asks How long? next");
});

await test("a message that names another exam is sent with THAT exam's outline, and its reply is read against it", async () => {
  const h = harness({ script: { reply: (req) => okReply({ intent: "build", topics: { change: "replace", all: false, lines: [lineOf(req, "Complex Numbers")] }, questions: 10 }) } });
  await h.s.open();
  await h.s.send("jee ke liye kuch mast sa chahiye");
  // (10 is not in the message: check 11 drops it, so the size is asked.)
  const { request } = h.log.calls[0];
  eq([request.exam, request.exams[0]], ["JEE Main", "JEE Main"]);
  assert.ok(request.outline.some((l) => LINE.exec(l)?.[3] === "Complex Numbers") && !request.outline.some((l) => LINE.exec(l)?.[3] === "Percentage"), "the JEE outline");
  eq(h.snap().exam, JEE_EXAM);
  eq(qText(h), C.askSize, "Complex Numbers picked: How big?");
  eq(h.snap().view.question.offers[0].minutes, sugg(10, 144), "at JEE's pace");
  await h.s.tap([h.snap().view.question.offers[0]]);
  assert.ok(h.snap().view.summary.includes("Complex Numbers"), h.snap().view.summary);
});

await test("a reply whose line number does not name the row sent is not picked (readReply's check), and nothing else changes", async () => {
  const h = harness({ script: { reply: (req) => okReply({ intent: "build", topics: { change: "replace", all: false, lines: [{ line: lineOf(req, "Time and Work").line, name: "Percentage" }] } }) } });
  await h.s.open();
  await h.s.send("kaam aur samay wale sawal do");
  assert.ok(!JSON.stringify(h.snap().view).includes("Time and Work"));
  eq(h.snap().view.question?.id, "topics");
});

await test("7.3: no left-over words (fully read on the phone) → no call, phone:phone_only", async () => {
  const h = harness({ script: { reply: () => okReply({ intent: "build" }) } });
  await h.s.open();
  await h.s.send("percentage 10 sawal 15 min");
  eq(h.log.calls.length, 0);
  h.s.close();
  eq(h.log.notes, [["phone:phone_only"]]);
});

await test("7.3: a number with no unit is never a left-over word: 'percentage 30' asks the unit, no call", async () => {
  const h = harness({ script: { reply: () => okReply({ intent: "build" }) } });
  await h.s.open();
  await h.s.send("percentage 30");
  eq(h.log.calls.length, 0);
  eq(h.snap().view.question.id, "unit");
});

await test("7.3: an early ending → no call, whatever the account says", async () => {
  const h = harness({ script: { reply: () => okReply({ intent: "build" }) } });
  await h.s.open();
  for (const t of ["NEET biology 50 questions", "result kab aayega", "fail ho jaunga", "jeena nahi chahta"]) await h.s.send(t);
  eq(h.log.calls.length, 0);
});

await test("7.3: no exam settled → no call (the message is kept); held_back is NOT counted though the status says no", async () => {
  const h = harness({ category: null, script: { status: null, reply: () => okReply({ intent: "build" }) } });
  await h.s.open();
  eq(qText(h), C.askExam);
  await h.s.send("kuch mast sa chahiye");
  eq(h.log.calls.length, 0);
  eq(lines(h), [C.endingExamUnsettled]);
  h.s.close();
  assert.ok(!tallyOf(h).includes("phone:held_back"), "it did not need AI reading");
});

await test("7.3: fully read with the status failed → phone:phone_only, never phone:held_back", async () => {
  const h = harness({ script: { status: null } });
  await h.s.open();
  await h.s.send("percentage 10 sawal 15 min");
  h.s.close();
  eq(h.log.notes, [["phone:phone_only"]]);
});

await test("7.3: learnt from a reply ('stop for today', service.ts) → no call, held_back; each held reason", async () => {
  for (const [learnt, lineWant] of [["daily_limit", C.failDailyLimit(20, true, null).split(" Here")[0]], ["site_limit", C.failSiteLimit(true, null).split(" Here")[0]], ["off", null], ["test_limit", null]]) {
    const h = harness({ script: { learnt, reply: () => okReply({ intent: "build" }) } });
    await h.s.open();
    eq(h.snap().under, "phone", learnt);
    await h.s.send(NEEDS_AI);
    eq(h.log.calls.length, 0, learnt);
    if (lineWant) assert.ok(lines(h).some((l) => l.startsWith(lineWant)), `${learnt}: ${JSON.stringify(lines(h))}`);
    else assert.ok(!lines(h).some((l) => /AI/.test(l)), `${learnt}: no AI line`);
    h.s.close();
    eq(tallyOf(h).filter((k) => k === "phone:held_back").length, 1, learnt);
  }
});

await test("heldOutcome maps every reason askMayCall can give (test_limit → off, the nearest)", () => {
  eq(M.heldOutcome("signed_out", 20), { kind: "phone" });
  eq(M.heldOutcome("no_status", 20), { kind: "held_back", reason: "status_failed" });
  eq(M.heldOutcome("off", 20), { kind: "held_back", reason: "off" });
  eq(M.heldOutcome("test_limit", 20), { kind: "held_back", reason: "off" });
  eq(M.heldOutcome("daily_limit", 7), { kind: "held_back", reason: "daily_limit", sent: 7 });
  eq(M.heldOutcome("daily_limit", null), { kind: "held_back", reason: "daily_limit" });
  eq(M.heldOutcome("site_limit", 7), { kind: "held_back", reason: "site_limit" });
});

await test("the daily-limit line names the admin's number (perStudent), once", async () => {
  const h = harness({ perStudent: 7, script: { status: { ok: true, mode: "on", on_for_me: true, left: 0, stop: "daily_limit" } } });
  await h.s.open();
  await h.s.send(NEEDS_AI);
  assert.ok(lines(h).some((l) => l.startsWith("You have sent 7 messages to the AI today")), JSON.stringify(lines(h)));
  await h.s.send("aur kuch mast sa");
  assert.ok(!lines(h).some((l) => l.startsWith("You have sent")), "once");
});

/** A tree of one subject with 190 chapters of 118-character names: the outline fits (24 KB), 120 picked names push the body over 36 KB. */
function wideTree(category) {
  const nodes = [{ id: "w", parent: null, level: 2, name: "Wide Subject", key: "wide subject", category, n: 0 }];
  for (let i = 0; i < 190; i++) {
    const name = `Chapter ${String(i).padStart(3, "0")} ${"x".repeat(106)}`;
    nodes.push({ id: `w${i}`, parent: "w", level: 3, name, key: `chapter ${i}`, category, n: 3 });
    nodes[0].n += 3;
  }
  return { ok: true, total: nodes[0].n, untagged: 0, nodes, facets: { paper_types: [], years: [], answer_types: [], papers: [], history: { unseen: 0, wrong: 0 } } };
}
await test("7.3: a body that would pass 36 KB is not sent — read on the phone alone, not counted as held back", async () => {
  const W = "wide";
  const wb = { ...BANK, groups: [{ id: "g", name: "W", slug: "w", sort_order: 1, categories: [{ ...cat(MTS, "Wide Exam", TREES[MTS]), key: W }] }] };
  const h = harness({ bank: wb, category: W, script: { tree: () => wideTree(W), reply: (req) => okReply({ intent: "build", topics: { change: "replace", all: false, lines: req.outline.slice(1, 121).map((l, i) => ({ line: i + 2, name: LINE.exec(l)[3] })) } }) } });
  await h.s.open();
  await h.s.send("kuch mast sa wale chapters");
  eq(h.log.calls.length, 1, "the first message went");
  assert.ok(JSON.stringify(h.log.calls[0].request).length < 36 * 1024);
  await h.s.send("aur kuch mast sa");
  eq(h.log.calls.length, 1, "the second would pass 36 KB: not sent");
  h.s.close();
  assert.ok(!tallyOf(h).includes("phone:held_back"));
  assert.ok(tallyOf(h).includes("phone:not_understood"));
});

await test("contract 3: an exam too large for any outline is read on the phone; the line under the box says nothing is sent", async () => {
  const H = "huge";
  const nodes = [];
  for (let i = 0; i < 710; i++) nodes.push({ id: `s${i}`, parent: null, level: 2, name: `Subject ${i}`, key: `subject ${i}`, category: H, n: 1 });
  const hb = { ...BANK, groups: [{ id: "g", name: "H", slug: "h", sort_order: 1, categories: [{ ...cat(MTS, "Huge Exam", TREES[MTS]), key: H }] }] };
  const h = harness({ bank: hb, category: H, script: { tree: () => ({ ok: true, total: 710, untagged: 0, nodes, facets: TREES[MTS].facets }), reply: () => okReply({ intent: "build" }) } });
  await h.s.open();
  await tick();
  eq(h.snap().under, "phone");
  await h.s.send("kuch mast sa");
  eq(h.log.calls.length, 0);
  h.s.close();
  assert.ok(!tallyOf(h).includes("phone:held_back"));
});

// ═══ [5] the exam ═══════════════════════════════════════════════════════════
section("[5] the exam (rule 2)");

await test("another exam named: read again against THAT exam's tree, fetched before talk — 'jee physics 20 sawal' from SSC MTS", async () => {
  const h = harness();
  await h.s.open();
  await h.s.send("jee physics 20 sawal");
  eq(h.log.trees.map((s) => s.categories[0]), [MTS, JEE]);
  eq(h.snap().exam, JEE_EXAM);
  eq(qText(h), C.askTime, "Physics and 20 read against JEE: How long?");
  eq(offers(h), [C.answerTime(sugg(20, 144)), C.answerTime(null)]);
  eq(h.log.exams, [], "a typed exam is the window's own; only a tap goes to the hub");
});

await test("an exam named while none is settled: 'ssc mts percentage 10 sawal' reads Percentage against SSC MTS", async () => {
  const h = harness({ category: null });
  await h.s.open();
  eq(h.log.trees, [], "no tree before an exam");
  await h.s.send("ssc mts percentage 10 sawal");
  eq(h.snap().exam, MTS_EXAM);
  eq(qText(h), C.askTime);
  assert.ok(JSON.stringify(h.snap().view).includes("10 questions") || offers(h).length === 2);
});

await test("an exam tap: onExam, and the kept message is read again (reread: true) against the tapped exam", async () => {
  const h = harness({ category: null });
  await h.s.open();
  await h.s.send("NEET biology 50 questions");
  eq(lines(h), [C.endingExamMissing("NEET")]);
  await h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
  eq(h.log.exams, [JEE]);
  // "neet" set aside (reread), Biology is not a JEE subject: left over; 50 questions read.
  eq(h.snap().exam, JEE_EXAM);
  assert.ok(!lines(h).includes(C.endingExamMissing("NEET")), "not ended again: reread");
  assert.ok(JSON.stringify(h.snap().view).length > 0);
});

await test("the context describes the exam AFTER the input: the tapped exam's tree is fetched before the tap is passed on", async () => {
  const h = harness({ category: null });
  await h.s.open();
  await h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
  eq(h.log.trees.map((s) => s.categories[0]), [JEE]);
  const op = last(h, "opening");
  eq(op.exam, JEE_EXAM);
  assert.ok(op.examples?.english, "the opening for JEE with examples from its tree");
});

await test("undo across an exam change: onExam follows the exam the undo goes back to", async () => {
  const h = harness();
  await h.s.open();
  await h.s.send("percentage 10 sawal");
  await h.s.send("jee physics 20 sawal");
  eq(h.snap().exam, JEE_EXAM);
  await h.s.undo();
  eq(h.snap().exam, MTS_EXAM);
  eq(h.log.exams, [MTS]);
});

await test("a tree that cannot be fetched: said (a trouble item), nothing applied, and the next try works", async () => {
  let fail = true;
  const h = harness({ category: null, script: { tree: (scope) => (fail ? null : TREES[scope.categories[0]]) } });
  await h.s.open();
  await h.s.tap([{ kind: "exam", category: MTS, name: "SSC MTS" }]);
  eq(last(h, "trouble")?.exam, MTS_EXAM);
  eq(h.snap().exam, null, "not applied");
  eq(h.log.exams, []);
  eq(h.snap().canSend, true, "still usable");
  fail = false;
  await h.s.tap([{ kind: "exam", category: MTS, name: "SSC MTS" }]);
  eq(h.snap().exam, MTS_EXAM);
  eq(h.log.exams, [MTS]);
});

await test("a tree that fails at open: the opening without examples, a trouble item; a later message fetches it again", async () => {
  let fail = true;
  const h = harness({ script: { tree: (scope) => (fail ? Promise.reject(new Error("offline")) : TREES[scope.categories[0]]) } });
  await h.s.open();
  await tick();
  eq([h.snap().thread[0].kind, h.snap().thread[0].examples, last(h, "trouble")?.exam], ["opening", null, MTS_EXAM]);
  await h.s.send("percentage 10 sawal");
  eq(last(h, "trouble") === h.snap().thread.at(-1), true, "still failing: trouble again, nothing read");
  fail = false;
  await h.s.send("percentage 10 sawal");
  eq(qText(h), C.askTime);
});

await test("AI reading names another exam: the phone reads the message again against that exam's tree (Physics of JEE, not SSC MTS's chapter)", async () => {
  const h = harness({ script: { reply: (req) => okReply({ intent: "build", exam: "JEE Main", questions: 20 }) } });
  await h.s.open();
  await h.s.send("jeee mainz, physics 20 sawal");
  eq(h.log.calls[0].request.exam, "SSC MTS", "sent for the settled exam");
  eq(h.snap().exam, JEE_EXAM);
  assert.ok(h.log.trees.some((s) => s.categories[0] === JEE));
  eq(qText(h), C.askTime, "Physics read against JEE, 20 questions: How long?");
  eq(offers(h), [C.answerTime(sugg(20, 144)), C.answerTime(null)]);
});

await test("AI reading names another exam whose words the phone cannot place there: the exam changes, the topics are asked", async () => {
  const h = harness({ script: { reply: () => okReply({ intent: "build", exam: "JEE Main", questions: 20 }) } });
  await h.s.open();
  await h.s.send("jeee mainz wala physics 20 sawal");
  eq(h.snap().exam, JEE_EXAM);
  eq(qText(h), C.askTopics);
});

// ═══ [6] filters ════════════════════════════════════════════════════════════
section("[6] filters (rule 3)");

await test("view.need: the tree under those filters is fetched and passed back with the key unchanged; the summary uses its counts", async () => {
  const h = harness();
  await h.s.open();
  await h.s.send("sirf pyq percentage 10 sawal 15 min");
  const filteredAsk = h.log.trees.find((s) => s.paper_types);
  eq(filteredAsk, { categories: [MTS], language: "en", nodes: null, paper_types: ["pyq"], years: null, papers: null, answer_types: null, history: "any" });
  // Percentage holds 2 under the filter (the filtered tree): "Only 2".
  assert.ok(lines(h).includes(C.onlyFound(2, "Percentage")), JSON.stringify(lines(h)));
  assert.ok(h.snap().view.summary?.includes("2 questions"), h.snap().view.summary);
});

await test("a late answer for an older key is dropped: closed while the filtered counts were out, they change nothing", async () => {
  const d = defer();
  const h = harness({ script: { tree: (scope) => (scope.paper_types ? d.promise : TREES[scope.categories[0]]) } });
  await h.s.open();
  const p = h.s.send("sirf pyq percentage 10 sawal 15 min");
  await tick();
  assert.ok(h.snap().busy);
  h.s.close();
  const before = h.snap();
  d.resolve(treeOf(MTS, { per: 2 }));
  await p;
  await tick();
  assert.equal(h.snap(), before, "nothing changed");
});

await test("closed while the filtered counts were out, and then they fail: nothing is said (no trouble after close)", async () => {
  const d = defer();
  const h = harness({ script: { tree: (scope) => (scope.paper_types ? d.promise : TREES[scope.categories[0]]) } });
  await h.s.open();
  const p = h.s.send("sirf pyq percentage 10 sawal 15 min");
  await tick();
  h.s.close();
  const before = h.snap();
  d.resolve(null);
  await p;
  await tick();
  assert.equal(h.snap(), before);
  await h.s.open();
  assert.ok(!h.snap().thread.some((x) => x.kind === "trouble"), "nor when the window opens again");
});

await test("filtered counts that cannot be fetched: said, and the next step asks again", async () => {
  let fail = true;
  const h = harness({ script: { tree: (scope) => (scope.paper_types && fail ? null : scope.paper_types ? treeOf(MTS, { per: 2 }) : TREES[scope.categories[0]]) } });
  await h.s.open();
  await h.s.send("sirf pyq percentage 10 sawal 15 min");
  eq(h.snap().thread.at(-1).kind, "trouble");
  fail = false;
  await h.s.send("mode exam");
  assert.ok(h.snap().view.summary?.includes("2 questions"), JSON.stringify(h.snap().view));
});

// ═══ [7] the replies ════════════════════════════════════════════════════════
section("[7] the replies (rule 6, plan 18)");

await test("left and stop of every reply update what the session knows", async () => {
  let left = 19;
  const h = harness({ script: { reply: () => okReply({ intent: "build" }, left--, null) } });
  await h.s.open();
  await h.s.send(NEEDS_AI);
  eq(h.snap().left, 19);
  await h.s.send("aur kuch mast sa");
  eq(h.snap().left, 18);
});

await test("a reply with stop: no further call; the line under the box changes; the limit line once on the next message", async () => {
  const h = harness({ script: { reply: () => okReply({ intent: "build" }, 0, "daily_limit") } });
  await h.s.open();
  await h.s.send(NEEDS_AI);
  eq([h.log.calls.length, h.snap().under, h.snap().left], [1, "phone", 0]);
  await h.s.send("aur kuch mast sa");
  eq(h.log.calls.length, 1, "no further call");
  assert.ok(lines(h).some((l) => l.startsWith("You have sent 20 messages to the AI today")));
  await h.s.send("aur bhi kuch mast sa");
  assert.ok(!lines(h).some((l) => l.startsWith("You have sent")), "once");
});

for (const [code, start] of [["daily_limit", "You have sent 20 messages"], ["site_limit", "The AI cannot read more messages today."]]) {
  await test(`a ${code} refusal: the phone's reading applied, its line once; no further call while service.ts remembers it`, async () => {
    const h = harness({ script: { reply: () => ({ ok: false, code }) } });
    await h.s.open();
    await h.s.send(NEEDS_AI);
    assert.ok(lines(h).some((l) => l.startsWith(start)), JSON.stringify(lines(h)));
    assert.ok(JSON.stringify(h.snap().view).includes("Percentage") || h.snap().view.question, "the phone's reading");
    eq(h.snap().left, 0);
    h.S.learnt = code; // what service.ts now remembers
    await h.s.send("aur kuch mast sa");
    eq(h.log.calls.length, 1);
    assert.ok(!lines(h).some((l) => l.startsWith(start)));
    eq(h.snap().under, "phone");
  });
}

await test("an 'off' refusal (switched off mid-window): no line of its own, the next message on the phone, the line under the box changes", async () => {
  const h = harness({ script: { reply: () => ({ ok: false, code: "off" }) } });
  await h.s.open();
  await h.s.send(NEEDS_AI);
  assert.ok(!lines(h).some((l) => /AI/.test(l)));
  h.S.learnt = "off";
  eq(h.snap().under, "ai", "until something changes the snapshot");
  await h.s.send("aur kuch mast sa");
  eq([h.log.calls.length, h.snap().under], [1, "phone"]);
});

await test("a test_limit refusal: the test-limit line, nothing to send", async () => {
  const h = harness({ script: { reply: () => ({ ok: false, code: "test_limit" }) } });
  await h.s.open();
  await h.s.send(NEEDS_AI);
  assert.ok(lines(h).includes(C.failTestLimit));
  eq(h.snap().canSend, false);
  await h.s.send("percentage 10 sawal");
  eq(h.log.calls.length, 1);
});

await test("signed_out: the login line and link, no further call, the line under the box says phone, never held back", async () => {
  const h = harness({ script: { reply: () => ({ ok: false, code: "signed_out" }) } });
  await h.s.open();
  await h.s.send(NEEDS_AI);
  assert.ok(lines(h).some((l) => l.startsWith("Log in again to use the AI.")));
  assert.ok(last(h).view.links.includes("login"));
  eq(h.snap().under, "phone");
  await h.s.send("aur kuch mast sa");
  eq(h.log.calls.length, 1, "stops calling");
  h.s.login();
  eq(h.log.logins, 1);
  eq(h.log.notes, [], "signed out: no note call");
});

for (const [code, line] of [["ai_busy", C.failBusy(true, null).split(" Here")[0]], ["ai_failed", C.failFailed(true, null).split(" Here")[0]], ["bad_request", C.failFailed(true, null).split(" Here")[0]]]) {
  await test(`${code}: the phone's own reading is applied and the student is told; the next message is sent again`, async () => {
    const h = harness({ script: { reply: () => ({ ok: false, code, left: 5, stop: null }) } });
    await h.s.open();
    await h.s.send(NEEDS_AI);
    const ls = lines(h);
    assert.ok(ls.some((l) => l.startsWith(line) && l.endsWith("Check it before you start.")), JSON.stringify(ls));
    assert.ok(ls.includes(C.notUnderstood("kuch mast sa")));
    eq(h.snap().view.question.id, "time", "Percentage and 10 kept: How long?");
    await h.s.send("aur kuch mast sa");
    eq(h.log.calls.length, 2, "not a stop: the next message goes");
  });
}

await test("ai_failed with stop (the last message of the day failed): no further call", async () => {
  const h = harness({ script: { reply: () => ({ ok: false, code: "ai_failed", left: 0, stop: "daily_limit" }) } });
  await h.s.open();
  await h.s.send(NEEDS_AI);
  eq(h.snap().left, 0);
  await h.s.send("aur kuch mast sa");
  eq(h.log.calls.length, 1);
});

await test("the wait running out (askCall answers ai_failed), a reply of no shape, a thrown call: the phone's reading and the failure line", async () => {
  for (const reply of [() => ({ ok: false, code: "ai_failed" }), () => ({ hello: 1 }), () => null, () => { throw new Error("x"); }, () => Promise.reject(new Error("y")), () => ({ ok: false, code: "teapot" })]) {
    const h = harness({ script: { reply } });
    await h.s.open();
    await h.s.send(NEEDS_AI);
    assert.ok(lines(h).some((l) => l.startsWith("The AI could not read this.")), JSON.stringify(lines(h)));
  }
});

await test("nothing understood and the call failed: the format line with the student's own exam instead of 'Here is what…'", async () => {
  const h = harness({ script: { reply: () => ({ ok: false, code: "ai_busy" }) } });
  await h.s.open();
  await h.s.send("kuch mast sa");
  assert.ok(lines(h).some((l) => l.startsWith("Google's AI is busy right now. Type like this:")), JSON.stringify(lines(h)));
});

// ═══ [8] one at a time ══════════════════════════════════════════════════════
section("[8] one message at a time; close aborts (rule 7)");

await test("send() while busy does nothing (no call, no thread item); so do taps and undo", async () => {
  const d = defer();
  const h = harness({ script: { reply: () => d.promise } });
  await h.s.open();
  const p = h.s.send(NEEDS_AI);
  await tick();
  eq([h.snap().busy, h.snap().canSend], [true, false]);
  const n = h.snap().thread.length;
  await h.s.send("percentage 10 sawal");
  await h.s.tap([{ kind: "everything", n: 1 }]);
  await h.s.undo();
  eq([h.log.calls.length, h.snap().thread.length], [1, n]);
  d.resolve(okReply({ intent: "build" }));
  await p;
  eq(h.snap().busy, false);
});

await test("close() while the call is out aborts it (the AbortSignal); its late reply changes nothing; the text goes back to the box", async () => {
  const d = defer();
  const h = harness({ script: { reply: () => d.promise } });
  await h.s.open();
  const n0 = h.snap().thread.length;
  const p = h.s.send(NEEDS_AI);
  await tick();
  const { signal } = h.log.calls[0];
  eq([signal.aborted, h.snap().thread.length], [false, n0 + 1]);
  h.s.close();
  eq(signal.aborted, true);
  eq([h.snap().thread.length, h.snap().unsent, h.snap().busy, h.snap().slow], [n0, NEEDS_AI, false, false]);
  const frozen = h.snap();
  d.resolve(okReply({ intent: "build", questions: 10 }, 3, "daily_limit"));
  await p;
  await tick();
  assert.equal(h.snap(), frozen, "the late reply changed nothing");
  await h.s.open();
  eq([h.snap().thread.length, h.snap().left], [n0, 20], "left as the status says, not the late reply");
  await h.s.send("percentage 10 sawal");
  eq(h.snap().unsent, null, "a new message clears it");
});

await test("a late 'signed out' reply after close is not believed: reopened, the line says AI may read and the next message goes", async () => {
  const d = defer();
  let n = 0;
  const h = harness({ script: { reply: () => (n++ === 0 ? d.promise : okReply({ intent: "build" })) } });
  await h.s.open();
  const p = h.s.send(NEEDS_AI);
  await tick();
  h.s.close();
  d.resolve({ ok: false, code: "signed_out" });
  await p;
  await tick();
  await h.s.open();
  eq(h.snap().under, "ai");
  await h.s.send(NEEDS_AI);
  eq(h.log.calls.length, 2);
  assert.ok(!lines(h).some((l) => l.startsWith("Log in again")));
});

await test("'Still reading' after ASK_STILL_READING_MS, not before; cleared when the reply lands", async () => {
  const d = defer();
  const h = harness({ script: { reply: () => d.promise } });
  await h.s.open();
  const p = h.s.send(NEEDS_AI);
  await tick();
  h.advance(M.ASK_STILL_READING_MS - 1);
  eq([h.snap().busy, h.snap().slow], [true, false]);
  h.advance(1);
  eq(h.snap().slow, true);
  d.resolve(okReply({ intent: "build" }));
  await p;
  eq([h.snap().busy, h.snap().slow, h.timers.size], [false, false, 0]);
});

// ═══ [9] the note ═══════════════════════════════════════════════════════════
section("[9] the note (rule 8)");

await test("on close: noteKeys of what was counted; nothing counted → no call; nothing sent twice", async () => {
  const h = harness();
  await h.s.open();
  h.s.close();
  eq(h.log.notes, [], "nothing counted, nothing sent");
  await h.s.open();
  await h.s.send("percentage 10 sawal 15 min");
  await h.s.send("result kab aayega");
  h.s.close();
  eq(h.log.notes, [["phone:phone_only", "phone:off_topic"]]);
  await h.s.open();
  h.s.close();
  eq(h.log.notes.length, 1, "no count sent twice");
  await h.s.open();
  await h.s.send("result kab aayega");
  h.s.close();
  eq(h.log.notes[1], ["phone:off_topic"], "only what was counted since");
});

await test("a failed note is silent and never retried", async () => {
  const h = harness({ script: { noteFails: true } });
  await h.s.open();
  await h.s.send("percentage 10 sawal 15 min");
  h.s.close();
  await tick();
  await h.s.open();
  h.s.close();
  eq(h.log.notes.length, 1);
  eq(h.snap().thread.some((x) => x.kind === "trouble"), false, "nothing shown");
});

await test("more than 12 counted: 12 now, the rest on the next close (each once)", async () => {
  const h = harness();
  await h.s.open();
  for (let i = 0; i < 14; i++) await h.s.send("result kab aayega");
  h.s.close();
  eq(h.log.notes[0].length, 12);
  await h.s.open();
  h.s.close();
  eq(h.log.notes[1], ["phone:off_topic", "phone:off_topic"]);
  eq(h.log.notes.flat().length, 14);
});

// ═══ [10] the hand-off ══════════════════════════════════════════════════════
section("[10] the hand-off (rule 9)");

await test("See your test: the spec is written, then the note (with phone:handoff), then onHandoff; askDraft accepts the spec", async () => {
  const h = harness();
  await h.s.open();
  await h.s.send("percentage 10 sawal 15 min");
  assert.ok(h.snap().view.summary);
  await h.s.see();
  eq(h.log.order, ["note", "handoff"]);
  eq(h.log.notes, [["phone:phone_only", "phone:handoff"]]);
  const spec = M.readHandoff(h.storage);
  assert.ok(spec, "written");
  eq([spec.categories, spec.n, spec.time, spec.ai], [[MTS], 5, { kind: "own", minutes: 15 }, false]);
  const draft = M.askDraft(spec, { bank: BANK, tree: TREES[MTS], token: "tok" });
  assert.ok(draft, "askDraft accepts it");
  eq([draft.draft.n, draft.draft.quick, draft.draft.time.kind], [5, "ask", "own"]);
  eq(h.snap().canSend, false, "handed off: nothing more to send");
  h.s.close();
  eq(h.log.notes.length, 1, "the close after it sends nothing again");
});

await test("a storage that refuses the write: the hand-off still goes", async () => {
  const h = harness({ storage: memStorage({ refuse: true }) });
  await h.s.open();
  await h.s.send("percentage 10 sawal 15 min");
  await h.s.see();
  eq(h.log.handoffs, 1);
});

await test("no storage at all, and a throwing onHandoff: still no throw", async () => {
  const h = harness({ io: (io) => ({ ...io, storage: null }) });
  await h.s.open();
  await h.s.send("percentage 10 sawal 15 min");
  await h.s.skip();
  eq(h.log.handoffs, 1);
});

await test("Skip once the topics are known: what is missing takes the defaults", async () => {
  const h = harness();
  await h.s.open();
  await h.s.send("quant ka test bana do");
  assert.ok(h.snap().view.skip);
  await h.s.skip();
  const spec = M.readHandoff(h.storage);
  eq([spec.n, spec.time], [25, { kind: "suggested" }]);
});

// ═══ [11] the thread ════════════════════════════════════════════════════════
section("[11] the thread (rule 10)");

await test("kept across close() and open(); the status is asked again", async () => {
  const h = harness();
  await h.s.open();
  await h.s.send("percentage 10 sawal");
  const t = h.snap().thread;
  h.s.close();
  await h.s.open();
  eq(h.snap().thread, t);
  eq(h.log.status, 2);
});

await test("another account starts it again; signing out alone does not", async () => {
  const h = harness();
  await h.s.open();
  await h.s.send("percentage 10 sawal");
  const n = h.snap().thread.length;
  h.s.close();
  h.S.account = null;
  await h.s.open();
  eq(h.snap().thread.length, n, "signed out: kept");
  h.s.close();
  h.S.account = "user-a";
  await h.s.open();
  eq(h.snap().thread.length, n, "the same account again: kept");
  h.s.close();
  h.S.account = "user-b";
  await h.s.open();
  eq(h.snap().thread.map((x) => x.kind), ["opening"], "another account: a new thread");
});

await test("setHubExam while nothing was sent starts it again for that exam; after a message the session keeps its exam", async () => {
  const h = harness();
  await h.s.open();
  h.s.setHubExam(JEE);
  await tick();
  eq([h.snap().exam, h.snap().thread[0].exam], [JEE_EXAM, JEE_EXAM]);
  await h.s.send("physics ke 20 sawal");
  h.s.setHubExam(MTS);
  eq(h.snap().exam, JEE_EXAM);
  h.s.setHubExam(null);
  eq(h.snap().exam, JEE_EXAM);
});

await test("the window's own exam tap comes back as setHubExam of the same exam: no new thread", async () => {
  const h = harness({ category: null });
  await h.s.open();
  await h.s.tap([{ kind: "exam", category: MTS, name: "SSC MTS" }]);
  const t = h.snap().thread;
  h.s.setHubExam(MTS);
  assert.equal(h.snap().thread, t);
});

await test("setHubExam before the first open: the first open starts with it", async () => {
  const h = harness({ category: null });
  h.s.setHubExam(JEE);
  await h.s.open();
  eq(h.snap().thread[0].exam, JEE_EXAM);
});

// ═══ [12] never throws ══════════════════════════════════════════════════════
section("[12] never throws; no timer after close (rule 11)");

await test("every io function throwing synchronously: open, send, tap, undo, skip, see, close all settle without a throw", async () => {
  const boom = () => {
    throw new Error("boom");
  };
  const h = harness({ io: (io) => ({ ...io, status: boom, note: boom, call: boom, learnt: boom, tree: boom, account: boom, now: boom, setTimer: boom, clearTimer: boom, storage: { getItem: boom, setItem: boom, removeItem: boom } }) });
  await h.s.open();
  await h.s.send(NEEDS_AI);
  await h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
  await h.s.undo();
  await h.s.skip();
  await h.s.see();
  h.s.setHubExam(JEE);
  h.s.login();
  h.s.close();
  assert.ok(Array.isArray(h.snap().thread));
});

await test("io answering nonsense (trees of the wrong shape, a status of null fields): state, never a throw", async () => {
  const h = harness({ script: { tree: () => ({ ok: true, nodes: "no" }), status: { ok: true } } });
  await h.s.open();
  await tick();
  await h.s.send("percentage 10 sawal");
  eq(h.snap().under, "phone");
  assert.ok(h.snap().thread.some((x) => x.kind === "trouble"));
});

await test("callbacks that throw do not break a step", async () => {
  const h = harness({ category: null });
  const s = M.createAskSession({ bank: BANK, limits: LIMITS, category: null, io: h.io, onExam: () => { throw new Error("x"); }, onHandoff: () => { throw new Error("y"); }, onLogin: () => { throw new Error("z"); } });
  await s.open();
  await s.tap([{ kind: "exam", category: MTS, name: "SSC MTS" }]);
  eq(s.getSnapshot().exam, MTS_EXAM);
  await s.send("percentage 10 sawal 15 min");
  await s.see();
  s.login();
});

await test("no timer left running after close(), mid-call or idle", async () => {
  const d = defer();
  const h = harness({ script: { reply: () => d.promise } });
  await h.s.open();
  void h.s.send(NEEDS_AI);
  await tick();
  eq(h.timers.size, 1, "the still-reading timer while busy");
  h.s.close();
  eq(h.timers.size, 0);
  d.resolve(okReply({ intent: "build" }));
  await tick();
  eq(h.timers.size, 0);
});

// ═══ [13] plan 2: the six examples ══════════════════════════════════════════
section("[13] plan 2: the six examples end to end, phone only and with AI reading");

const AI_MODES = [
  ["phone only (status failed)", { status: null }],
  ["AI reading on", { status: STATUS_ON }],
];
for (const [mode, script] of AI_MODES) {
  await test(`example 1 (${mode}): Only 9 in these two chapters, Add all of the subject, the summary, See your test → askDraft`, async () => {
    const h = harness({ script: { ...script, reply: () => okReply({ intent: "build" }) } });
    await h.s.open();
    await h.s.send("percentage aur profit loss ke 20 sawal, 15 min");
    eq(h.log.calls.length, 0, "fully read on the phone: nothing to send either way");
    eq(lines(h), [C.onlyFound(9, C.whereMany(2, 3))]);
    const maths = rowNamed(MTS, MATHS);
    eq(h.snap().view.extras.map((o) => C.offerLabel(o)), [C.answerAddAll(MATHS, maths.n)]);
    eq(h.snap().view.summary, C.summaryLine({ exam: "SSC MTS", topics: "Percentage, Profit and Loss", questions: 9, minutes: 15 }));
    await h.s.see();
    const spec = M.readHandoff(h.storage);
    const d = M.askDraft(spec, { bank: BANK, tree: TREES[MTS], token: "t1" });
    assert.ok(d);
    eq([d.draft.n, d.draft.time], [9, { kind: "own", minutes: 15, forN: 9 }]);
  });

  await test(`example 2 (${mode}): 'quant ka test bana do' → How big? with four sizes and Skip; one tap → See your test`, async () => {
    const h = harness({ script: { ...script, reply: () => okReply({ intent: "build" }) } });
    await h.s.open();
    await h.s.send("quant ka test bana do");
    eq(qText(h), C.askSize);
    eq(offers(h), [C.answerSize(10, false, "suggested", sugg(10, 81)), C.answerSize(25, false, "suggested", sugg(25, 81)), C.answerSize(50, false, "suggested", sugg(50, 81)), C.answerSize(25, false, "none", null)]);
    eq(h.snap().view.skip, true);
    await h.s.tap([h.snap().view.question.offers[1]]);
    eq(h.snap().view.summary, C.summaryLine({ exam: "SSC MTS", topics: MATHS, questions: 25, minutes: sugg(25, 81) }));
    await h.s.see();
    assert.ok(M.askDraft(M.readHandoff(h.storage), { bank: BANK, tree: TREES[MTS], token: "t2" }));
  });

  await test(`example 3 (${mode}): 'NEET biology 50 questions' → MockSetu has no NEET questions yet, and the exams`, async () => {
    const h = harness({ script: { ...script, reply: () => okReply({ intent: "build" }) } });
    await h.s.open();
    await h.s.send("NEET biology 50 questions");
    eq(h.log.calls.length, 0);
    eq(lines(h), [C.endingExamMissing("NEET")]);
    eq(offers(h), ["SSC MTS", "JEE Main"]);
  });

  await test(`example 4 (${mode}): 'hard questions on number series' → Difficulty cannot be chosen yet, then How big? with only what Number Series fills`, async () => {
    const h = harness({ script: { ...script, reply: () => okReply({ intent: "build" }) } });
    await h.s.open();
    await h.s.send("hard questions on number series");
    eq(lines(h), [C.cannotDo.difficulty]);
    eq(qText(h), C.askSize);
    eq(offers(h), [C.answerSize(10, false, "suggested", sugg(10, 81)), C.answerSize(12, true, "suggested", sugg(12, 81)), C.answerSize(12, true, "none", null)]);
  });
}

await test("example 5 (phone only): 'explain question 4 of yesterday's test' → the explain line and Practice mode", async () => {
  const h = harness({ script: { status: null } });
  await h.s.open();
  await h.s.send("explain question 4 of yesterday's test");
  assert.ok(lines(h).includes(C.cannotDo.explanations));
  eq(h.snap().view.extras.map((o) => o.kind), ["practice_mode"]);
});

await test("example 5 (AI reading on): the reply names explanations alone → the explain line and Practice mode, nothing else", async () => {
  const h = harness({ script: { reply: () => okReply({ intent: "build", unsupported: ["explanations"] }) } });
  await h.s.open();
  await h.s.send("explain question 4 of yesterday's test");
  eq(h.log.calls.length, 1);
  eq(h.log.calls[0].request.message, "explain question 4 of yesterday's test");
  eq(lines(h), [C.cannotDo.explanations]);
  eq(h.snap().view.extras.map((o) => o.kind), ["practice_mode"]);
  await h.s.tap([{ kind: "practice_mode" }]);
  assert.ok(h.snap().view);
});

for (const [mode, script] of AI_MODES) {
  await test(`example 6 (${mode}): no exam, 'physics ke 20 sawal' → Tap your exam first; JEE Main tapped → How long? [48 min][No timer]`, async () => {
    const h = harness({ category: null, script: { ...script, reply: () => okReply({ intent: "build" }) } });
    await h.s.open();
    eq([qText(h), offers(h)], [C.askExam, ["SSC MTS", "JEE Main"]]);
    await h.s.send("physics ke 20 sawal");
    eq(lines(h), [C.endingExamUnsettled]);
    eq(offers(h), ["SSC MTS", "JEE Main"]);
    await h.s.tap([h.snap().view.question.offers[1]]);
    eq(h.log.exams, [JEE]);
    eq(qText(h), C.askTime);
    eq(offers(h), [C.answerTime(48), C.answerTime(null)]);
    await h.s.tap([h.snap().view.question.offers[0]]);
    await h.s.see();
    const spec = M.readHandoff(h.storage);
    eq([spec.categories, spec.n, spec.time], [[JEE], 20, { kind: "suggested" }]);
    assert.ok(M.askDraft(spec, { bank: BANK, tree: TREES[JEE], token: "t6" }));
  });
}

await test("'Which exam?' stays open when the student types instead (twice): never a default, the text kept", async () => {
  const h = harness({ category: null });
  await h.s.open();
  await h.s.send("20 sawal");
  await h.s.send("haan");
  eq(lines(h), [C.endingExamUnsettled]);
  eq(h.snap().view.question.id, "exam");
  eq(h.snap().exam, null);
  await h.s.tap([{ kind: "exam", category: MTS, name: "SSC MTS" }]);
  eq(h.snap().exam, MTS_EXAM);
});

await test("'Which one?': a name under two subjects; ticking one goes on", async () => {
  const h = harness({ category: JEE });
  await h.s.open();
  await h.s.send("hydrogen spectrum ke 10 sawal");
  eq(qText(h), C.askWhichOne);
  eq(h.snap().view.question.offers.map((o) => o.row.mkey), [rowNamed(JEE, "Atoms").mkey + "/hydrogen spectrum", rowNamed(JEE, "Structure of Atom").mkey + "/hydrogen spectrum"]);
  await h.s.tap([h.snap().view.question.offers[0]]);
  eq(qText(h), C.askTime);
});

await test("a conversation with AI reading that ends in a spec askDraft accepts (quick 'ask-ai')", async () => {
  const h = harness({ script: { reply: (req) => okReply({ intent: "build", topics: { change: "replace", all: false, lines: [lineOf(req, "Time and Work")] } }) } });
  await h.s.open();
  await h.s.send("kaam aur samay wale sawal");
  await h.s.send("10 sawal 12 min");
  assert.ok(h.snap().view.summary, JSON.stringify(h.snap().view));
  await h.s.see();
  const spec = M.readHandoff(h.storage);
  eq([spec.ai, spec.n, spec.time], [true, 10, { kind: "own", minutes: 12 }]);
  const d = M.askDraft(spec, { bank: BANK, tree: TREES[MTS], token: "ai" });
  eq(d.draft.quick, "ask-ai");
});

// ═══ [14] privacy ═══════════════════════════════════════════════════════════
section("[14] personal details and distress, AI reading on and off");

for (const [mode, script] of AI_MODES) {
  for (const [what, text, secret] of [
    ["a phone number", "mera number 98765 43210 hai, percentage ke 10 sawal kuch mast sa", ["98765", "43210"]],
    ["an e-mail", "ravi.k@gmail.com pe bhejo percentage 10 sawal kuch mast sa", ["ravi.k", "gmail"]],
    ["a date of birth", "dob 12/05/2008 percentage 10 sawal", ["12/05/2008", "2008"]],
  ]) {
    await test(`${what} (${mode}): nothing sent, the personal line, no digit or address anywhere in the thread`, async () => {
      const h = harness({ script: { ...script, reply: () => okReply({ intent: "build" }) } });
      await h.s.open();
      await h.s.send(text);
      eq(h.log.calls.length, 0);
      assert.ok(lines(h)[0].startsWith("Do not type phone numbers, e-mail or other personal details here."));
      const all = allText(h);
      for (const x of secret) assert.ok(!all.includes(x), `"${x}" came back`);
      assert.ok(!h.snap().thread.some((x) => x.kind === "student"), "the message is not kept");
      h.s.close();
      eq(h.snap().unsent, null);
      eq(h.log.notes, [["phone:personal"]]);
    });
  }
  await test(`a personal message closed on mid-turn is not put back in the box (${mode})`, async () => {
    const d = defer();
    const h = harness({ script: { ...script, tree: (scope) => d.promise } });
    void h.s.open();
    const p = h.s.send("mera number 98765 43210 hai");
    await tick();
    h.s.close();
    eq(h.snap().unsent, null);
    d.resolve(TREES[MTS]);
    await p;
  });
  await test(`distress (${mode}): the helpline line alone, nothing sent, no question, no Undo, no exams`, async () => {
    const h = harness({ category: null, script: { ...script, reply: () => okReply({ intent: "build" }) } });
    await h.s.open();
    await h.s.send("jeena nahi chahta, 20 sawal kuch mast sa");
    eq(h.log.calls.length, 0);
    eq(lines(h), [C.endingDistress]);
    const v = h.snap().view;
    eq([v.question, v.undo, v.extras, v.links, v.summary], [null, false, [], [], null]);
  });
}

// ═══ [R] (review) a hostile second pass: the seams of the state machine ══════
section("[R] (review) a hostile second pass: close mid-turn, the dead See, the status, the line under the box, no loop");

await test("(review) closed while the filtered counts were out: the message's change goes with it (thread, view, counts as before), so the refilled text is applied and counted once", async () => {
  const d = defer();
  const TEXT = "sirf pyq percentage 10 sawal 15 min";
  const h = harness({ script: { tree: (scope) => (scope.paper_types ? d.promise : TREES[scope.categories[0]]) } });
  await h.s.open();
  await tick();
  const before = h.snap();
  const p = h.s.send(TEXT);
  await tick();
  assert.ok(h.snap().busy && h.log.trees.some((s) => s.paper_types), "the reading is applied and its filtered counts are out");
  h.s.close();
  eq(h.snap().thread, before.thread, "the thread as before the message");
  eq(h.snap().view, before.view, "the view as before the message");
  eq(h.snap().unsent, TEXT, "the text back in the box");
  eq(h.log.notes, [], "nothing counted for a message that was not applied");
  d.resolve(treeOf(MTS, { per: 2 }));
  await p;
  await tick();
  await h.s.open();
  await h.s.send(TEXT);
  assert.ok(h.snap().view.summary?.includes("2 questions"), JSON.stringify(h.snap().view));
  eq(h.snap().thread.filter((x) => x.kind === "student").length, 1, "one bubble for one message");
  h.s.close();
  eq(h.log.notes, [["phone:phone_only"]], "counted once");
});

await test("(review) closed while a kept message was being read again after an exam tap: the tap is taken back, the message stays kept, the next tap reads it (one call each)", async () => {
  const d = defer();
  let n = 0;
  const KEPT = "physics ke 20 sawal kuch mast sa";
  const h = harness({ category: null, script: { reply: () => (n++ === 0 ? d.promise : okReply({ intent: "build" })) } });
  await h.s.open();
  await h.s.send(KEPT);
  eq(h.snap().view.question?.id, "exam", "Tap your exam first");
  eq(h.log.calls.length, 0);
  const before = h.snap();
  const p = h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
  await tick();
  eq(h.log.calls.length, 1, "the kept message went to AI reading");
  h.s.close();
  eq([h.snap().exam, h.snap().view.question?.id, h.snap().unsent], [null, "exam", null], "taken back: still Which exam?, nothing in the box");
  eq(h.snap().thread, before.thread);
  d.resolve(okReply({ intent: "build" }));
  await p;
  await tick();
  await h.s.open();
  await h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
  eq(h.log.calls.length, 2, "read again on the next tap");
  eq(h.log.calls[1].request.message, M.tidy(KEPT).text);
  eq([h.snap().exam, h.log.calls[1].request.exam], [JEE_EXAM, "JEE Main"]);
});

await test("(review) a personal message closed on mid-turn leaves nothing: no reply, no count, nothing in the box", async () => {
  const d = defer();
  const h = harness({ script: { tree: () => d.promise } });
  void h.s.open();
  const p = h.s.send("mera number 98765 43210 hai");
  await tick();
  h.s.close();
  d.resolve(TREES[MTS]);
  await p;
  await tick();
  eq([h.snap().unsent, h.log.notes], [null, []]);
  assert.ok(!allText(h).includes("98765"));
});

await test("(review) the filtered counts failed under a summary: See your test fetches them again (never a dead button); the summary they give, then See hands off", async () => {
  let fail = false;
  const h = harness({ script: { tree: (scope) => (scope.paper_types ? (fail ? null : treeOf(MTS, { per: 2 })) : TREES[scope.categories[0]]) } });
  await h.s.open();
  await h.s.send("percentage 10 sawal 15 min");
  assert.ok(h.snap().view.summary, "a summary with See your test");
  fail = true;
  await h.s.send("sirf pyq");
  eq(h.snap().thread.at(-1).kind, "trouble");
  fail = false;
  const asked = h.log.trees.filter((s) => s.paper_types).length;
  await h.s.see();
  eq(h.log.trees.filter((s) => s.paper_types).length, asked + 1, "See fetched the counts again");
  eq(h.log.handoffs, 0, "the summary under the filter is shown first");
  assert.ok(h.snap().view.summary?.includes("2 questions"), JSON.stringify(h.snap().view));
  await h.s.see();
  eq(h.log.handoffs, 1);
  eq(M.readHandoff(h.storage).filters.paper_types, ["pyq"]);
});

await test("(review) Skip under the same failure: fetched again, then the next Skip hands off with the filter", async () => {
  let fail = false;
  const h = harness({ script: { tree: (scope) => (scope.paper_types ? (fail ? null : treeOf(MTS, { per: 2 })) : TREES[scope.categories[0]]) } });
  await h.s.open();
  await h.s.send("quant ka test bana do");
  fail = true;
  await h.s.send("sirf pyq");
  fail = false;
  await h.s.skip();
  eq(h.log.handoffs, 0);
  await h.s.skip();
  eq(h.log.handoffs, 1);
  eq(M.readHandoff(h.storage).filters.paper_types, ["pyq"]);
});

await test("(review) the line under the box: a stop learnt today says phone while the status has not answered, and after it says yes", async () => {
  const d = defer();
  const h = harness({ script: { status: () => d.promise, learnt: "daily_limit" } });
  const o = h.s.open();
  eq(h.snap().under, "phone");
  d.resolve(STATUS_ON);
  await o;
  eq(h.snap().under, "phone");
});

await test("(review) setLibrary with the same bank and the same limits (new objects): the same snapshot, no listener called — an effect cannot loop", async () => {
  const h = harness();
  await h.s.open();
  await tick();
  const a = h.snap();
  let heardN = 0;
  h.s.subscribe(() => heardN++);
  h.s.setLibrary(BANK, { ...LIMITS });
  h.s.setLibrary(BANK, { max_questions: LIMITS.max_questions, max_minutes: LIMITS.max_minutes });
  assert.equal(h.snap(), a);
  eq(heardN, 0);
  h.s.setLibrary(BANK, { ...LIMITS, max_questions: 50 });
  assert.notEqual(h.snap(), a, "a real change is a new snapshot");
  eq(heardN, 1);
});

await test("(review) signed_out, then a status that answers on the next open: the sign-in works again, AI reading comes back", async () => {
  const h = harness({ script: { reply: () => ({ ok: false, code: "signed_out" }) } });
  await h.s.open();
  await h.s.send(NEEDS_AI);
  eq(h.snap().under, "phone");
  await h.s.send("aur kuch mast sa");
  eq(h.log.calls.length, 1, "no call while signed out");
  h.s.close();
  h.S.reply = () => okReply({ intent: "build" });
  await h.s.open();
  eq(h.snap().under, "ai");
  await h.s.send(NEEDS_AI);
  eq(h.log.calls.length, 2);
});

await test("(review) signed_out and a status that fails on the next open: still on the phone, no call", async () => {
  const h = harness({ script: { reply: () => ({ ok: false, code: "signed_out" }) } });
  await h.s.open();
  await h.s.send(NEEDS_AI);
  h.s.close();
  h.S.status = null;
  await h.s.open();
  await h.s.send(NEEDS_AI);
  eq([h.snap().under, h.log.calls.length], ["phone", 1]);
  h.s.close();
  eq(h.log.notes, [], "still signed out: no note call, and never held back");
});

await test("(review) counts made while signed out are not lost: sent on the first close once the sign-in works again, each once", async () => {
  const h = harness({ script: { reply: () => ({ ok: false, code: "signed_out" }) } });
  await h.s.open();
  await h.s.send(NEEDS_AI);
  h.s.close();
  eq(h.log.notes, [], "signed out: no note call");
  await h.s.open();
  h.s.close();
  eq(h.log.notes, [["phone:not_understood"]], "the sign-in works again: sent now");
  await h.s.open();
  h.s.close();
  eq(h.log.notes.length, 1, "once");
});

await test("(review) setHubExam with a category the library lacks, twice: one new thread, then nothing changes (no repeated restart)", async () => {
  const h = harness();
  await h.s.open();
  await tick();
  h.s.setHubExam("no-such-exam");
  const a = h.snap();
  eq([a.exam, a.view.question?.id], [null, "exam"]);
  h.s.setHubExam("no-such-exam");
  h.s.setHubExam(null);
  assert.equal(h.snap(), a);
});

await test("(review) a library of one exam: setHubExam(null) gives the same exam, so the thread is not started again", async () => {
  const one = { ...BANK, groups: [BANK.groups[0]] };
  const h = harness({ bank: one, category: null });
  await h.s.open();
  await tick();
  eq(h.snap().exam, MTS_EXAM);
  const a = h.snap();
  h.s.setHubExam(null);
  h.s.setHubExam(MTS);
  assert.equal(h.snap(), a);
});

await test("(review) a message sent while the open's status is out: one status call, then one AI call", async () => {
  const d = defer();
  const h = harness({ script: { status: () => d.promise, reply: () => okReply({ intent: "build" }) } });
  const o = h.s.open();
  const p = h.s.send(NEEDS_AI);
  await tick();
  d.resolve(STATUS_ON);
  await o;
  await p;
  eq([h.log.status, h.log.calls.length], [1, 1]);
});

await test("(review) a new day: a tap asks the status again too (once), before the kept message it reads goes out", async () => {
  const h = harness({ category: null, script: { reply: () => okReply({ intent: "build" }) } });
  await h.s.open();
  await h.s.send("physics ke 20 sawal kuch mast sa");
  eq(h.log.status, 1);
  h.clock.t += DAY;
  await h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
  eq([h.log.status, h.log.calls.length], [2, 1]);
  eq(h.log.calls[0].request.today, M.localDay(T0 + DAY));
});

await test("(review) another account between two messages: a new thread, the status asked once for it, the old account's counts never sent under the new one", async () => {
  const h = harness();
  await h.s.open();
  await h.s.send("percentage 10 sawal 15 min");
  h.S.account = "user-b";
  h.S.status = { ok: true, mode: "off", on_for_me: false, left: 0, stop: null };
  await h.s.send(NEEDS_AI);
  eq([h.log.status, h.log.calls.length], [2, 0]);
  eq(h.snap().thread.map((x) => x.kind), ["opening", "student", "reply"]);
  h.s.close();
  eq(h.log.notes, [["phone:not_understood", "phone:held_back"]]);
});

await test("(review) held_back on the kept message's second reading only: the first (Tap your exam first) is no count", async () => {
  const h = harness({ category: null, script: { status: null } });
  await h.s.open();
  await h.s.send("physics ke 20 sawal kuch mast sa");
  await h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
  eq(h.log.calls.length, 0);
  h.s.close();
  eq(tallyOf(h).filter((k) => k === "phone:held_back").length, 1);
});

await test("(review) the opening's tree fails while a message waits on the same fetch: one trouble line, not two", async () => {
  const d = defer();
  const h = harness({ script: { tree: () => d.promise } });
  await h.s.open();
  const p = h.s.send("percentage 10 sawal");
  await tick();
  d.resolve(null);
  await p;
  await tick();
  eq(h.snap().thread.filter((x) => x.kind === "trouble").length, 1, JSON.stringify(h.snap().thread.map((x) => x.kind)));
  eq(h.log.trees.length, 1, "one fetch shared");
});

await test("(review) a personal message never reaches a later request: the next message's body holds none of it", async () => {
  const h = harness({ script: { reply: () => okReply({ intent: "build" }) } });
  await h.s.open();
  await h.s.send("mera number 98765 43210 hai percentage 10 sawal");
  await h.s.send(NEEDS_AI);
  eq(h.log.calls.length, 1);
  const body = JSON.stringify(h.log.calls[0].request);
  for (const x of ["98765", "43210", "mera number"]) assert.ok(!body.includes(x), x);
});

await test("(review) snapshots are never changed in place: one taken earlier reads the same after every step", async () => {
  const h = harness({ script: { reply: () => okReply({ intent: "build" }) } });
  await h.s.open();
  await tick();
  const kept = [];
  const take = () => kept.push([h.snap(), JSON.stringify(h.snap())]);
  take();
  await h.s.send("percentage 10 sawal");
  take();
  await h.s.send(NEEDS_AI);
  take();
  await h.s.undo();
  take();
  h.s.close();
  take();
  await h.s.open();
  await h.s.see();
  for (const [s, json] of kept) eq(JSON.stringify(s), json);
});

await test("(review) AI reading said exam 'other': the line, the exams; the tapped exam reads the kept message on the phone alone — never sent twice (plan 11.7, contract 7.2)", async () => {
  let n = 0;
  const h = harness({ script: { reply: () => (n++ === 0 ? okReply({ intent: "build", exam: "other" }) : okReply({ intent: "build", questions: 30 })) } });
  await h.s.open();
  await h.s.send(NEEDS_AI);
  eq(h.log.calls.length, 1);
  assert.ok(lines(h).includes(C.endingExamMissing(null)), JSON.stringify(lines(h)));
  eq(h.snap().view.question?.id, "exam");
  await h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
  eq(h.log.calls.length, 1, "the kept message is not sent again");
  eq(h.snap().exam, JEE_EXAM);
  assert.ok(lines(h).some((l) => l.startsWith("Could not understand")), "read on the phone: its own words for what is left over");
  // The next message is a new one: it may go.
  await h.s.send("aur kuch mast sa");
  eq(h.log.calls.length, 2);
});

await test("(review) a kept message read again after a tap goes to AI reading once; an 'other' or another exam from that reading never moves away from the exam just tapped", async () => {
  for (const exam of ["other", "SSC MTS"]) {
    const h = harness({ category: null, script: { reply: () => okReply({ intent: "build", exam, questions: 30 }) } });
    await h.s.open();
    await h.s.send("NEET biology 50 questions kuch mast sa");
    eq([lines(h)[0], h.log.calls.length], [C.endingExamMissing("NEET"), 0], "the phone's own ending: no call");
    await h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
    eq(h.log.calls.length, 1, `${exam}: one call for the reading again`);
    eq(h.snap().exam, JEE_EXAM, `${exam}: the tapped exam stands`);
    assert.ok(!lines(h).some((l) => l.startsWith("MockSetu has no")), `${exam}: not ended again: ${JSON.stringify(lines(h))}`);
    assert.notEqual(h.snap().view.question?.id, "exam", exam);
  }
});

await test("(review) login() while a call is out: aborted, taken back, the note once, onLogin once, no timer left", async () => {
  const d = defer();
  // Only the message with words left over waits (a mutant that sends the first must fail, not hang).
  const h = harness({ script: { reply: (request) => (request.message.includes("mast") ? d.promise : okReply({ intent: "build" })) } });
  await h.s.open();
  await h.s.send("percentage 10 sawal 15 min");
  eq(h.log.calls.length, 0, "fully read on the phone");
  const p = h.s.send(NEEDS_AI);
  await tick();
  const { signal } = h.log.calls[0];
  h.s.login();
  eq([signal.aborted, h.log.logins, h.timers.size, h.snap().unsent], [true, 1, 0, NEEDS_AI]);
  eq(h.log.notes, [["phone:phone_only"]], "only the applied message is counted");
  d.resolve(okReply({ intent: "build" }));
  await p;
  await tick();
  eq(h.log.notes.length, 1);
});

// ═══ [W] (window) what the window needed and the snapshot lacked ════════════
section("[W] (window) the test so far in one line after each message (plan 9.2)");

await test("(window) snapshot.soFar: null while only the exam is known; then the parts known, in the summary's order; the time only once it is said", async () => {
  const h = harness({ script: { status: null } });
  await h.s.open();
  eq(h.snap().soFar, null, "only the exam: nothing to say yet");
  await h.s.send("quant ka test bana do");
  eq(qText(h), C.askSize);
  eq(h.snap().soFar, "SSC MTS · " + MATHS, "the topics, no number, no time (the suggested time is not said before it is chosen)");
  await h.s.tap([h.snap().view.question.offers[1]]);
  eq(h.snap().soFar, C.summaryLine({ exam: "SSC MTS", topics: MATHS, questions: 25, minutes: sugg(25, 81) }), "complete: the same line as the summary");
  eq(h.snap().soFar, h.snap().view.summary);
});

await test("(window) snapshot.soFar before the topics: a number and a typed total, or no timer; 'all' counted against what the topics hold", async () => {
  const a = harness({ script: { status: null } });
  await a.s.open();
  await a.s.send("20 sawal 15 min");
  eq(qText(a), C.askTopics);
  eq(a.snap().soFar, "SSC MTS · 20 questions · 15 min");
  const b = harness({ script: { status: null } });
  await b.s.open();
  await b.s.send("25 sawal no timer");
  eq(b.snap().soFar, "SSC MTS · 25 questions · no timer");
  const c = harness({ script: { status: null } });
  await c.s.open();
  await c.s.send("percentage ke saare sawal, no timer");
  eq(c.snap().soFar, "SSC MTS · Percentage · 5 questions · no timer", JSON.stringify(c.snap().view));
});

await test("(window) snapshot.soFar with no exam settled is null; after the exam tap it names the exam and the kept message's parts", async () => {
  const h = harness({ category: null, script: { status: null } });
  await h.s.open();
  await h.s.send("physics ke 20 sawal");
  eq(h.snap().soFar, null);
  await h.s.tap([h.snap().view.question.offers[1]]);
  eq(qText(h), C.askTime);
  eq(h.snap().soFar, "JEE Main · Physics · 20 questions", "How long? is asked: no time in the line yet");
});

// (window review) This step first pinned the window builder's change ("the last answer stands while the status
// is asked again"). That broke contract 13.51 and the line's promise: a message sent while that status is out
// waits for it and may go to Gemini, while the line said "Nothing is sent to Google". It now pins the contract.
await test("(window) the line under the box on a later open: 'AI may read' while the status is asked again, even after a 'no' (contract 13.51); a message sent then may go to Gemini", async () => {
  const OFF = { ok: true, mode: "off", on_for_me: false, left: 0, stop: null };
  let d = null;
  const h = harness({ script: { status: () => (d ? d.promise : OFF), reply: () => okReply({ intent: "build" }) } });
  await h.s.open();
  eq(h.snap().under, "phone", "it said no");
  h.s.close();
  d = defer();
  const again = h.s.open();
  eq(h.log.status, 2, "asked again on the next open");
  eq(h.snap().under, "ai", "'AI may read' while that answer is out: the line never under-warns");
  const sent = h.s.send("kuch mast sa chahiye");
  await tick();
  eq([h.snap().under, h.log.calls.length], ["ai", 0], "the message waits for the status, the line still says AI may read");
  d.resolve(STATUS_ON);
  await again;
  await sent;
  eq(h.log.calls.length, 1, "the status said yes: the message went to Gemini — the line had said so");
  eq(h.snap().under, "ai", "then the new answer");
  // And the other way: yes before, the next answer out → still "ai"; a failed answer after → phone.
  h.s.close();
  d = defer();
  const third = h.s.open();
  eq(h.snap().under, "ai");
  d.resolve(null);
  await third;
  eq(h.snap().under, "phone");
});

// ═══ [R] (window review) contract 13.54, 13.55 and an unreadable tree ════════
section("[R] (window review) the window says what it is before 'Which exam?'; nothing a turn throws is silent");

const kinds = (h) => h.snap().thread.map((x) => x.kind);
const openings = (h) => h.snap().thread.filter((x) => x.kind === "opening").map((o) => [o.exam.category, o.intro]);

await test("(window review) no exam settled: the thread starts with lines 2–4 (intro), then 'Which exam?'; a tap shows that exam's opening WITHOUT lines 2–4 (contract 13.54)", async () => {
  const h = harness({ category: null, script: { status: null } });
  await h.s.open();
  await tick();
  eq(kinds(h), ["intro", "reply"], "never 'Which exam?' alone");
  eq(qText(h), C.askExam);
  await h.s.tap([h.snap().view.question.offers.find((o) => o.category === MTS)]);
  await tick();
  eq(kinds(h), ["intro", "reply", "tap", "opening"]);
  eq(openings(h), [[MTS, false]], "line 1, the format and the examples; lines 2–4 not a second time");
  const op = h.snap().thread.at(-1);
  assert.ok(op.examples && op.examples.english, "with the exam's examples");
});

await test("(window review) a kept message, then the exam tapped: the opening (no lines 2–4) comes before the reply to the kept message", async () => {
  const h = harness({ category: null, script: { status: null } });
  await h.s.open();
  await h.s.send("physics ke 20 sawal");
  eq(kinds(h), ["intro", "reply", "student", "reply"]);
  await h.s.tap([h.snap().view.question.offers.find((o) => o.category === JEE)]);
  eq(kinds(h), ["intro", "reply", "student", "reply", "tap", "opening", "reply"]);
  eq(openings(h), [[JEE, false]]);
  eq(qText(h), C.askTime);
});

await test("(window review) the exam NAMED in a message after 'Which exam?': its opening (no lines 2–4), then the reply; a second message adds no second opening", async () => {
  const h = harness({ category: null, script: { status: null } });
  await h.s.open();
  await h.s.send("ssc mts percentage ke 5 sawal 10 min");
  eq(kinds(h), ["intro", "reply", "student", "opening", "reply"], JSON.stringify(h.snap().thread.at(-1)?.view?.lines));
  eq(openings(h), [[MTS, false]]);
  await h.s.send("8 sawal");
  eq(openings(h), [[MTS, false]], "one opening");
});

await test("(window review) a thread that began with an exam: its opening carries lines 2–4, no intro item; nothing later says them again", async () => {
  const h = harness({ script: { status: null } });
  await h.s.open();
  await tick();
  eq(openings(h), [[MTS, true]]);
  await h.s.send("NEET biology 50 questions");
  assert.equal(lines(h)[0], C.endingExamMissing("NEET"));
  await h.s.tap([h.snap().view.question.offers.find((o) => o.category === JEE)]);
  eq(openings(h).filter(([, intro]) => intro).length, 1, "said once per thread");
  assert.ok(!kinds(h).includes("intro"), "no intro item when the thread began with an exam");
});

await test("(window review) closing mid-turn takes the opening it added back with the rest of the turn", async () => {
  const d = defer();
  const h = harness({ category: null, script: { reply: () => d.promise } });
  await h.s.open();
  await h.s.send("physics ke 20 sawal kuch mast sa");
  const before = kinds(h);
  const p = h.s.tap([h.snap().view.question.offers.find((o) => o.category === JEE)]);
  await tick();
  eq([kinds(h).slice(before.length), h.log.calls.length], [["tap", "opening"], 1], "the opening is in, the kept message is with AI reading");
  h.s.close();
  d.resolve(okReply({ intent: "build" }));
  await p;
  await tick();
  eq(kinds(h), before, "nothing of the turn stays");
});

await test("(window review) a talk step that throws (its context cannot be built): the turn ends, ONE trouble line, the window answers again (contract 13.55)", async () => {
  let boom = false;
  const limits = { ...LIMITS };
  Object.defineProperty(limits, "max_minutes", { enumerable: true, get: () => { if (boom) throw new Error("a bug"); return 300; } });
  const h = harness({ limits, script: { status: null } });
  await h.s.open();
  await h.s.send("10 sawal 15 min");
  eq(qText(h), C.askTopics);
  const n = h.snap().thread.length;
  boom = true;
  await h.s.tap([h.snap().view.question.offers[0]]);
  boom = false;
  eq(kinds(h).slice(n), ["tap", "trouble"], JSON.stringify(h.snap().thread.slice(n)));
  eq(h.snap().thread.at(-1).exam, MTS_EXAM);
  eq([h.snap().busy, h.snap().slow, h.snap().canSend], [false, false, true]);
  eq(h.timers.size, 0, "no timer left");
  await h.s.tap([h.snap().view.question.offers[0]]);
  eq(kinds(h).at(-1), "reply", "the same tap works the next time");
});

await test("(window review) an unreadable tree (a node that throws when read): the trouble line, never an unhandled rejection; the next step fetches again", async () => {
  const rejections = [];
  const onRej = (e) => rejections.push(e);
  process.on("unhandledRejection", onRej);
  try {
    let bad = true;
    const unreadable = new Proxy({}, { get: () => { throw new Error("an unreadable node"); } });
    const broken = { ...TREES[MTS], nodes: [unreadable, ...TREES[MTS].nodes] };
    const h = harness({ script: { status: null, tree: (scope) => (bad ? broken : TREES[scope.categories[0]]) } });
    await h.s.open();
    await tick(30);
    await new Promise((r) => setTimeout(r, 20));
    eq(rejections.length, 0, `unhandled: ${rejections.map(String).join("; ")}`);
    eq([h.snap().thread[0].kind, h.snap().thread[0].examples, kinds(h).at(-1)], ["opening", null, "trouble"]);
    bad = false;
    await h.s.send("percentage ke 5 sawal 10 min");
    assert.ok(h.snap().view?.summary, "read once the tree is readable");
  } finally {
    process.off("unhandledRejection", onRej);
  }
});

// ═══ [P] the polish list, items 5 and 6 ═════════════════════════════════════
section("[P] (polish list) items 5 and 6: the three sentences once per thread; nothing a turn throws is silent");

/** How often the thread says the three sentences: an intro item, or an opening that draws them. */
const introsSaid = (h) => h.snap().thread.filter((x) => x.kind === "intro" || (x.kind === "opening" && x.intro)).length;
const examOffer = (h, category) => h.snap().view.question.offers.find((o) => o.kind === "exam" && o.category === category);

await test("(polish) item 5: no exam settled — intro, then 'Which exam?'; the tapped exam's opening without the sentences; undone and another exam tapped: a second opening, still without them", async () => {
  const h = harness({ category: null, script: { status: null } });
  await h.s.open();
  await tick();
  eq(kinds(h), ["intro", "reply"]);
  eq([qText(h), introsSaid(h)], [C.askExam, 1]);
  await h.s.tap([examOffer(h, MTS)]);
  await tick();
  eq(kinds(h), ["intro", "reply", "tap", "opening"]);
  eq(openings(h), [[MTS, false]]);
  await h.s.undo();
  await tick();
  eq([h.snap().exam, qText(h)], [null, C.askExam], "the exam undone: 'Which exam?' again");
  await h.s.tap([examOffer(h, JEE)]);
  await tick();
  eq(kinds(h).slice(-2), ["tap", "opening"]);
  eq(openings(h), [[MTS, false], [JEE, false]], "a second opening: line 1, the format and the examples only");
  eq(introsSaid(h), 1, "the three sentences once in the thread");
});

await test("(polish) item 5: no exam settled, the exam NAMED, then another exam named: one opening (no sentences), the sentences once", async () => {
  const h = harness({ category: null, script: { status: null } });
  await h.s.open();
  await h.s.send("ssc mts percentage ke 5 sawal 10 min");
  eq(kinds(h), ["intro", "reply", "student", "opening", "reply"]);
  await h.s.send("jee main physics ke 20 sawal");
  eq(kinds(h), ["intro", "reply", "student", "opening", "reply", "student", "reply"], "a typed exam change adds no opening");
  eq(h.snap().exam?.category, JEE);
  eq([openings(h), introsSaid(h)], [[[MTS, false]], 1]);
});

await test("(polish) item 5: an exam settled — the full opening, no intro item; a later exam tapped or typed never says the sentences again", async () => {
  const h = harness({ script: { status: null } });
  await h.s.open();
  await tick();
  eq([kinds(h), openings(h)], [["opening"], [[MTS, true]]]);
  await h.s.send("NEET biology 50 questions");
  await h.s.tap([examOffer(h, JEE)]);
  await tick();
  eq(kinds(h).slice(-2), ["tap", "reply"], "the kept message is read for the exam tapped: its reply, no opening");
  eq([h.snap().exam?.category, openings(h)], [JEE, [[MTS, true]]]);
  await h.s.send("ssc mts percentage ke 5 sawal 10 min");
  eq(kinds(h).slice(-2), ["student", "reply"]);
  eq(h.snap().exam?.category, MTS);
  eq([introsSaid(h), kinds(h).includes("intro")], [1, false]);
});

/**
 * A tree of SSC MTS whose facets throw when read while `trap.on` (then call `trap.then` first, if set). Only
 * talk() reads them (its filter check), so a message with a filter makes talk() itself throw inside the step.
 */
function trapFacets(trap) {
  const facets = { ...TREES[MTS].facets };
  Object.defineProperty(facets, "paper_types", {
    enumerable: true,
    get: () => {
      if (trap.on) {
        trap.on = false;
        trap.then?.();
        throw new Error("a bug in talk");
      }
      return TREES[MTS].facets.paper_types;
    },
  });
  const tree = { ...TREES[MTS], facets };
  return (scope) => {
    const filtered = scope.paper_types || scope.years || scope.answer_types || scope.history !== "any";
    if (filtered) return treeOf(scope.categories[0], { per: 2, filtered: true });
    return scope.categories[0] === MTS ? tree : TREES[scope.categories[0]];
  };
}
const FILTER_MESSAGE = "sirf pyq percentage 10 sawal 15 min";

await test("(polish) item 6: a message whose talk step throws (talk() itself: the tree's facets throw in its filter check) — the turn ends, ONE trouble line, the box usable, the next message read", async () => {
  const trap = { on: false };
  const h = harness({ script: { status: null, tree: trapFacets(trap) } });
  await h.s.open();
  await tick();
  const n = h.snap().thread.length;
  trap.on = true;
  await h.s.send(FILTER_MESSAGE);
  eq(trap.on, false, "the trap was sprung inside talk");
  eq(kinds(h).slice(n), ["student", "trouble"], JSON.stringify(h.snap().thread.slice(n)));
  eq(h.snap().thread.at(-1).exam, MTS_EXAM);
  eq([h.snap().busy, h.snap().slow, h.snap().canSend], [false, false, true]);
  eq(h.timers.size, 0, "no timer left");
  await h.s.send(FILTER_MESSAGE);
  eq(kinds(h).at(-1), "reply", "the same message works the next time");
  assert.ok(h.snap().view.summary, JSON.stringify(h.snap().view.lines));
  eq(kinds(h).filter((k) => k === "trouble").length, 1, "one line for the one throw");
});

await test("(polish) item 6: a throw after the window closed mid-turn says nothing (the turn is taken back whole, the message back in the box)", async () => {
  const trap = { on: false };
  const h = harness({ script: { status: null, tree: trapFacets(trap) } });
  trap.then = () => h.s.close();
  await h.s.open();
  await tick();
  const before = kinds(h);
  trap.on = true;
  await h.s.send(FILTER_MESSAGE);
  await tick();
  eq(trap.on, false, "sprung");
  eq(kinds(h), before, "no trouble line, nothing of the turn");
  eq([h.snap().open, h.snap().busy, h.snap().unsent], [false, false, FILTER_MESSAGE]);
  // Opened again (a new snapshot): still nothing of the turn, no stray line.
  await h.s.open();
  await tick();
  eq(kinds(h), before, "opened again: no trouble line");
  eq([h.snap().busy, h.snap().canSend], [false, true]);
});

await test("(polish) item 6: a throw after the thread restarted mid-turn (another account signed in) says nothing in the new thread", async () => {
  const trap = { on: false };
  const h = harness({ script: { status: null, tree: trapFacets(trap) } });
  trap.then = () => {
    h.S.account = "user-b";
    h.s.close();
    void h.s.open();
  };
  await h.s.open();
  await tick();
  trap.on = true;
  await h.s.send(FILTER_MESSAGE);
  await tick();
  eq(trap.on, false, "sprung");
  eq(kinds(h), ["opening"], "the new thread alone: no trouble line");
  eq([h.snap().open, h.snap().busy, h.snap().canSend], [true, false, true]);
  // Closed and opened again (a new snapshot): still the new thread alone.
  h.s.close();
  await h.s.open();
  await tick();
  eq(kinds(h), ["opening"], "opened again: no trouble line");
});

await test("(polish) item 6: a thread that cannot start (startTalk throws, its fallback too): ONE trouble line, open() does not throw, the box usable; the next message starts the thread and is read", async () => {
  let boom = true;
  const limits = { ...LIMITS };
  Object.defineProperty(limits, "max_minutes", { enumerable: true, get: () => { if (boom) throw new Error("a bug"); return 300; } });
  const h = harness({ limits, script: { status: null } });
  await h.s.open();
  await tick();
  // (review 2b) the three sentences first: the window says what it is even when it cannot start.
  eq(kinds(h), ["intro", "trouble"]);
  eq(h.snap().thread[1].exam, MTS_EXAM);
  eq([h.snap().busy, h.snap().canSend, h.snap().view], [false, true, null]);
  boom = false;
  await h.s.send("percentage ke 5 sawal 10 min");
  await tick();
  eq(kinds(h), ["opening", "student", "reply"]);
  eq(openings(h), [[MTS, true]]);
  assert.ok(h.snap().view.summary, JSON.stringify(h.snap().view.lines));
});

// ═══ [P2] (review 2b) a hostile second pass over items 5 and 6 ══════════════
section("[P2] (review 2b) items 5 and 6 again: the exam named after an undo, a thread that cannot start, undo / skip / see that throw");

await test("(review 2b) item 5: no exam, an exam NAMED, undone to 'Which exam?', then another exam NAMED — its opening (line 1, the format, the examples) as after a tap, the sentences still once", async () => {
  const h = harness({ category: null, script: { status: null } });
  await h.s.open();
  await tick();
  await h.s.send("ssc mts percentage ke 5 sawal 10 min");
  eq(openings(h), [[MTS, false]]);
  await h.s.undo();
  await tick();
  eq([h.snap().exam, qText(h)], [null, C.askExam], "undone: 'Which exam?' again");
  await h.s.send("jee main physics ke 20 sawal");
  await tick();
  eq(h.snap().exam?.category, JEE);
  eq(kinds(h).slice(-3), ["student", "opening", "reply"], "the named exam's opening, then the reply");
  eq(openings(h), [[MTS, false], [JEE, false]], "a second opening, without the sentences");
  const op = h.snap().thread.filter((x) => x.kind === "opening").at(-1);
  assert.ok(op.examples && op.examples.english, "with JEE Main's examples");
  eq(introsSaid(h), 1, "the three sentences once in the thread");
});

await test("(review 2b) item 5: no exam, an exam TAPPED, undone, then another exam NAMED — its opening, the sentences once", async () => {
  const h = harness({ category: null, script: { status: null } });
  await h.s.open();
  await tick();
  await h.s.tap([examOffer(h, MTS)]);
  await tick();
  await h.s.undo();
  await tick();
  eq([h.snap().exam, qText(h)], [null, C.askExam]);
  await h.s.send("jee main physics ke 20 sawal");
  await tick();
  eq(kinds(h).slice(-3), ["student", "opening", "reply"]);
  eq([openings(h), introsSaid(h)], [[[MTS, false], [JEE, false]], 1]);
});

await test("(review 2b) item 5: an exam settled, then another exam typed — still no second opening (talk's own rule, unchanged)", async () => {
  const h = harness({ category: null, script: { status: null } });
  await h.s.open();
  await h.s.send("ssc mts percentage ke 5 sawal 10 min");
  await h.s.send("jee main physics ke 20 sawal");
  await h.s.send("ssc mts 10 sawal");
  eq([openings(h), introsSaid(h)], [[[MTS, false]], 1]);
});

await test("(review 2b) item 5: a thread that cannot start still says what the window is — the three sentences, then the trouble line; once it starts, the sentences once", async () => {
  let boom = true;
  const limits = { ...LIMITS };
  Object.defineProperty(limits, "max_minutes", { enumerable: true, get: () => { if (boom) throw new Error("a bug"); return 300; } });
  const h = harness({ limits, script: { status: null } });
  await h.s.open();
  await tick();
  eq(kinds(h), ["intro", "trouble"], "never a bare trouble line: the window says what it is first");
  eq(introsSaid(h), 1);
  boom = false;
  await h.s.send("percentage ke 5 sawal 10 min");
  await tick();
  eq(kinds(h), ["opening", "student", "reply"]);
  eq(introsSaid(h), 1, "once in the new thread");
});

await test("(review 2b) item 6: a thread that still cannot start when a message is sent — one trouble line (not two), not busy, and the message goes back into the box instead of vanishing", async () => {
  const limits = { ...LIMITS };
  Object.defineProperty(limits, "max_minutes", { enumerable: true, get: () => { throw new Error("a bug"); } });
  const h = harness({ category: null, limits, script: { status: null } });
  await h.s.open();
  await tick();
  await h.s.send("percentage ke 5 sawal 10 min");
  await tick();
  eq(kinds(h).filter((k) => k === "trouble").length, 1, JSON.stringify(kinds(h)));
  eq([h.snap().busy, h.snap().canSend, h.snap().unsent], [false, true, "percentage ke 5 sawal 10 min"]);
  assert.ok(!kinds(h).includes("student"), "never kept in a thread that did not start");
});

/** A session whose limits throw while `on.boom` (ctxFor reads them inside every talk step). */
function boomLimits(on) {
  const limits = { ...LIMITS };
  Object.defineProperty(limits, "max_minutes", { enumerable: true, get: () => { if (on.boom) throw new Error("a bug"); return 300; } });
  return limits;
}

await test("(review 2b) item 6: an UNDO whose step throws — the turn ends, ONE trouble line, not busy, Undo works the next time", async () => {
  const on = { boom: false };
  const h = harness({ limits: boomLimits(on), script: { status: null } });
  await h.s.open();
  await tick();
  await h.s.send("percentage ke 5 sawal 10 min");
  assert.ok(h.snap().view.undo, "Undo offered");
  const n = h.snap().thread.length;
  on.boom = true;
  await h.s.undo();
  on.boom = false;
  eq(kinds(h).slice(n), ["undo", "trouble"]);
  eq([h.snap().busy, h.snap().slow, h.snap().canSend, h.timers.size], [false, false, true, 0]);
  await h.s.undo();
  eq(kinds(h).at(-1), "reply", "the next undo is read");
});

for (const kind of ["skip", "see"]) {
  await test(`(review 2b) item 6: ${kind === "see" ? "See your test" : "Skip"} whose step throws — ONE trouble line, no hand-off, not busy; the next press hands off`, async () => {
    const on = { boom: false };
    const h = harness({ limits: boomLimits(on), script: { status: null } });
    await h.s.open();
    await tick();
    await h.s.send(kind === "see" ? "percentage ke 5 sawal 10 min" : "percentage ke 5 sawal");
    if (kind === "skip") assert.ok(h.snap().view.skip, `Skip offered: ${JSON.stringify(h.snap().view.lines)}`);
    else assert.ok(h.snap().view.summary, "the card");
    const n = h.snap().thread.length;
    on.boom = true;
    await h.s[kind]();
    on.boom = false;
    eq(kinds(h).slice(n), ["trouble"]);
    eq([h.snap().busy, h.log.handoffs, h.timers.size], [false, 0, 0]);
    await h.s[kind]();
    eq(h.log.handoffs, 1, "handed off the next time");
  });
}

// ═══ [F] (final review) the kept message, Undo across its exam, the line at Send, "again" ═══
section("[F] (final review) the message kept while 'Which exam?' is open; Undo across its exam; the line under the box at Send; 'again' with no saved test");

const REQUEST = "physics ke 20 sawal 40 min";
const JEE_CARD = (minutes = 40) => C.summaryLine({ exam: "JEE Main", topics: "Physics", questions: 20, minutes });

for (const [mode, script] of AI_MODES) {
  await test(`(final) T-1 (${mode}): no exam, a request, then the exam TYPED by name — the test is the request's: Physics, 20 questions, 40 min`, async () => {
    const h = harness({ category: null, script: { ...script, reply: () => okReply({ intent: "build" }) } });
    await h.s.open();
    await h.s.send(REQUEST);
    eq(lines(h), [C.endingExamUnsettled]);
    await h.s.send("jee main");
    eq(h.snap().exam, JEE_EXAM);
    eq(h.snap().view.summary, JEE_CARD(), JSON.stringify(h.snap().view));
    eq(h.log.exams, [], "a typed exam is the window's own (decision 50)");
    eq(h.snap().thread.filter((x) => x.kind === "opening").length, 1, "the exam's opening once (decision 72)");
    await h.s.see();
    const spec = M.readHandoff(h.storage);
    eq([spec.categories, spec.n, spec.time], [[JEE], 20, { kind: "own", minutes: 40 }]);
  });

  await test(`(final) T-1 (${mode}): no exam, a request, then 'ok', then the tap — 'What you typed is kept.' stays true: the test is the request's`, async () => {
    const h = harness({ category: null, script: { ...script, reply: () => okReply({ intent: "build" }) } });
    await h.s.open();
    await h.s.send(REQUEST);
    await h.s.send("ok");
    eq(lines(h), [C.endingExamUnsettled]);
    await h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
    eq(h.snap().view.summary, JEE_CARD());
  });
}

await test("(final) T-1: no exam, a request, then '15 min', then the tap — both read in the order typed: Physics, 20 questions, 15 min", async () => {
  const h = harness({ category: null, script: { status: null } });
  await h.s.open();
  await h.s.send(REQUEST);
  await h.s.send("15 min");
  eq(lines(h), [C.endingExamUnsettled]);
  await h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
  eq(h.snap().view.summary, JEE_CARD(15));
});

await test("(final) T-1: a bare number kept with a request is asked about after the tap, never taken as the answer to a question it was not typed for", async () => {
  const h = harness({ category: null, script: { status: null } });
  await h.s.open();
  await h.s.send("physics ke sawal");
  await h.s.send("20");
  await h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
  eq(qText(h), C.askUnit(20));
});

await test("(final) T-1: a message sent while a request is kept goes to AI reading only when it is read after the tap — each kept message once", async () => {
  const h = harness({ script: { reply: () => okReply({ intent: "build" }) } });
  await h.s.open();
  await h.s.send("NEET biology 50 questions");
  eq(lines(h), [C.endingExamMissing("NEET")]);
  await h.s.send("kuch mast sa chahiye");
  eq(lines(h), [C.endingExamUnsettled], "an exam is settled, but 'Which exam?' is open: the message is kept too");
  eq(h.log.calls.length, 0, "nothing sent while it is kept");
  await h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
  eq(h.log.calls.map((c) => [c.request.exam, c.request.message]), [["JEE Main", M.tidy("NEET biology 50 questions").text], ["JEE Main", M.tidy("kuch mast sa chahiye").text]]);
});

await test("(final) T-2: Undo after tapping the exam for a kept request — 'Which exam?' with both exams and nothing known; the other exam then reads it, and the hub follows", async () => {
  const h = harness({ category: null, script: { status: null } });
  await h.s.open();
  await h.s.send(REQUEST);
  await h.s.tap([{ kind: "exam", category: MTS, name: "SSC MTS" }]);
  eq(h.snap().view.undo, true);
  await h.s.undo();
  eq([qText(h), offers(h), h.snap().soFar, h.snap().exam, h.snap().view.undo], [C.askExam, ["SSC MTS", "JEE Main"], null, null, false]);
  await h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
  eq(h.snap().view.summary, JEE_CARD());
  eq(h.log.exams, [MTS, JEE]);
});

await test("(final) T-2: a message AI reading already read — Undo after the tap, then a tap again: read on the phone again, one call in all", async () => {
  let n = 0;
  const h = harness({ script: { reply: () => (n++ === 0 ? okReply({ intent: "build", exam: "other" }) : okReply({ intent: "build", questions: 30 })) } });
  await h.s.open();
  await h.s.send(NEEDS_AI);
  eq(lines(h), [C.endingExamMissing(null)]);
  await h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
  eq(h.log.calls.length, 1);
  await h.s.undo();
  eq(qText(h), C.askExam, "back to Which exam?");
  eq(h.log.exams, [JEE, MTS], "the undo across the exam moves the hub back (decision 50)");
  await h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
  eq(h.log.calls.length, 1, "never sent to Gemini a second time (decision 47)");
  eq(h.snap().exam, JEE_EXAM);
});

await test("(final) T-4: a settled exam too large to send and a message naming another exam — typed under 'Nothing is sent to Google', it is not sent; the next one is", async () => {
  const H = "huge";
  const nodes = [];
  for (let i = 0; i < 710; i++) nodes.push({ id: `s${i}`, parent: null, level: 2, name: `Subject ${i}`, key: `subject ${i}`, category: H, n: 1 });
  const huge = { ok: true, total: 710, untagged: 0, nodes, facets: TREES[MTS].facets };
  const hb = { ...BANK, groups: [{ id: "g", name: "H", slug: "h", sort_order: 1, categories: [{ ...cat(MTS, "Huge Exam", TREES[MTS]), key: H }] }, BANK.groups[0]] };
  const h = harness({ bank: hb, category: H, script: { tree: (scope) => (scope.categories[0] === H ? huge : TREES[scope.categories[0]]), reply: () => okReply({ intent: "build" }) } });
  await h.s.open();
  await tick();
  eq(h.snap().under, "phone");
  await h.s.send("SSC MTS percentage 20 sawal train aur platform wale");
  eq(h.snap().exam, MTS_EXAM);
  eq(h.log.calls.length, 0, "typed under 'Nothing is sent to Google': not sent");
  eq(h.snap().under, "ai", "SSC MTS fits: the line says so now");
  await h.s.send("aur kuch mast sa");
  eq(h.log.calls.length, 1, "the next message goes by the line shown then");
});

await test("(final) T-4: a request kept under 'Nothing is sent to Google' stays on the phone when the tap reads it, though the status says yes by then", async () => {
  const h = harness({ category: null, script: { status: { ok: true, mode: "on", on_for_me: true, left: 0, stop: "daily_limit" }, reply: () => okReply({ intent: "build" }) } });
  await h.s.open();
  eq(h.snap().under, "phone");
  await h.s.send("physics ke 20 sawal kuch mast sa");
  h.clock.t += DAY;
  h.S.status = STATUS_ON;
  await h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
  eq(h.log.calls.length, 0);
  eq(h.snap().exam, JEE_EXAM);
});

await test("(final) T-6: 'again' with no saved test (myTests: false): 'You have no earlier tests saved yet.' and no link; setMyTests(true) before the next message: today's line and 'Open My tests'; the value is kept across close and open", async () => {
  const h = harness({ myTests: false, script: { status: null } });
  await h.s.open();
  await h.s.send("dobara");
  eq([lines(h), h.snap().view.links], [[C.repeatLastNone], []]);
  const before = h.snap();
  h.s.setMyTests(true);
  assert.equal(h.snap(), before, "setMyTests changes nothing already in the thread and re-emits nothing");
  await h.s.send("dobara");
  eq([lines(h), h.snap().view.links], [[C.cannotDo.repeat_last], ["my_tests"]]);
  h.s.setMyTests(null);
  await h.s.send("dobara");
  eq([lines(h), h.snap().view.links], [[C.cannotDo.repeat_last], []], "the hub cannot say: today's line, no link");
  h.s.setMyTests(false);
  h.s.close();
  await h.s.open();
  await h.s.send("dobara");
  eq([lines(h), h.snap().view.links], [[C.repeatLastNone], []], "kept across close and open");
  h.s.close();
  eq(tallyOf(h).filter((k) => k === "phone:unsupported:repeat_last").length, 4, "the tally key stays the same in every case");
});

await test("(final) T-6: a session never told (no myTests): today's line and the link, as before", async () => {
  const h = harness({ script: { status: null } });
  await h.s.open();
  await h.s.send("dobara");
  eq([lines(h), h.snap().view.links], [[C.cannotDo.repeat_last], ["my_tests"]]);
});

// ── (loose ends) L-1: the short test lets go of the kept messages ──
const UPSC_50 = "upsc prelims 50 questions";
const STRESS = "bahut tension hai exam ka";
for (const [mode, script] of AI_MODES) {
  await test(`(final, L-1) (${mode}): SSC MTS settled, '${UPSC_50}' kept, the stress line, the short test tapped — the short test goes on for SSC MTS at once, 10 questions, and the dropped message is never sent`, async () => {
    const h = harness({ script: { ...script, reply: () => okReply({ intent: "build", questions: 50 }) } });
    await h.s.open();
    await h.s.send(UPSC_50);
    eq(lines(h), [C.endingExamMissing("UPSC")]);
    await h.s.send(STRESS);
    eq([lines(h), h.snap().view.extras], [[C.endingStress], [{ kind: "short_test" }]]);
    await h.s.tap([{ kind: "short_test" }]);
    const reply = last(h);
    eq(reply.view.question?.id, "one_subject", `the thread's last reply is the short test's own question: ${JSON.stringify(reply.view)}`);
    eq(reply.view.lines, [], "no line: never 'Which exam?' again");
    eq(h.snap().exam, MTS_EXAM);
    await h.s.tap([h.snap().view.question.offers[0]]);
    assert.match(h.snap().view.summary ?? "", / · 10 questions · /, `the short test's 10 questions, never the kept 50: ${h.snap().view.summary}`);
    eq(h.log.calls.length, 0, "the dropped message is never read, so never sent");
    eq(h.log.exams, [], "no exam was tapped");
  });
}

await test("(final, L-1): no exam, a request kept, the stress line, the short test tapped — 'Which exam?'; the exam tapped gets the short test, nothing kept is read; Undo after the short-test tap brings the request back", async () => {
  const h = harness({ category: null, script: { reply: () => okReply({ intent: "build" }) } });
  await h.s.open();
  await h.s.send(REQUEST);
  await h.s.send(STRESS);
  eq(lines(h), [C.endingStress]);
  await h.s.tap([{ kind: "short_test" }]);
  eq(qText(h), C.askExam);
  await h.s.undo();
  eq(qText(h), C.askExam, "back before the tap: 'Which exam?' with the request still kept");
  await h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
  eq(h.snap().view.summary, JEE_CARD(), "the kept request came back with the Undo and is read");
  await h.s.undo();
  await h.s.send(STRESS);
  await h.s.tap([{ kind: "short_test" }]);
  await h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
  eq(last(h).view.question?.id, "one_subject", `the short test for JEE Main: ${JSON.stringify(last(h).view)}`);
  eq(h.snap().soFar, null, "nothing of the dropped request is in the test");
});

// ── (loose ends) L-2: several kept messages read again give ONE reply ──
/** The thread from item `from` on, after `run`, and how many replies it held at each emit on the way. */
async function watchReplies(h, run) {
  const from = h.snap().thread.length;
  const counts = [];
  const off = h.s.subscribe(() => counts.push(h.snap().thread.slice(from).filter((x) => x.kind === "reply").length));
  await run();
  off();
  return { items: h.snap().thread.slice(from), counts };
}
const neverVanish = (counts) => {
  assert.ok(Math.max(0, ...counts) <= 1, `never more than one reply on the way: ${JSON.stringify(counts)}`);
  for (let i = 1; i < counts.length; i++) assert.ok(counts[i] >= counts[i - 1], `nothing appears and then vanishes: ${JSON.stringify(counts)}`);
};
/** The thread after ONE kept message is read again, as the session made it before L-2 (recorded on that code, 2026-12-11). */
const ONE_KEPT_BEFORE_L2 = {
  S1: "[{\"kind\":\"tap\",\"offers\":[{\"kind\":\"exam\",\"category\":\"jee-main\",\"name\":\"JEE Main\"}],\"id\":5},{\"kind\":\"opening\",\"exam\":{\"category\":\"jee-main\",\"name\":\"JEE Main\",\"language\":\"en\"},\"examples\":{\"english\":\"Experimental Skills, 15 questions, 36 min\",\"hindi\":\"Experimental Skills ke 15 sawal, 36 minute\",\"noTimer\":\"Physics, 25 questions, no timer\"},\"intro\":false,\"id\":6},{\"kind\":\"reply\",\"view\":{\"lines\":[],\"question\":null,\"extras\":[],\"links\":[],\"skip\":false,\"summary\":\"JEE Main · Physics · 20 questions · 40 min\",\"undo\":true,\"need\":null,\"reread\":null,\"rereads\":[],\"examTap\":null,\"opening\":null,\"handoff\":null,\"canSend\":true,\"ending\":null},\"id\":7}]",
  S2: "[{\"kind\":\"tap\",\"offers\":[{\"kind\":\"exam\",\"category\":\"ssc-mts\",\"name\":\"SSC MTS\"}],\"id\":5},{\"kind\":\"opening\",\"exam\":{\"category\":\"ssc-mts\",\"name\":\"SSC MTS\",\"language\":\"en\"},\"examples\":{\"english\":\"Indian Geography, 15 questions, 21 min\",\"hindi\":\"Indian Geography ke 15 sawal, 21 minute\",\"noTimer\":\"General Awareness, 25 questions, no timer\"},\"intro\":false,\"id\":6},{\"kind\":\"reply\",\"view\":{\"lines\":[\"Only 2 questions in Percentage — set to 2.\"],\"question\":null,\"extras\":[{\"kind\":\"add_all\",\"row\":{\"mkey\":\"ability mathematic numerical\",\"name\":\"Numerical and Mathematical Ability\"},\"n\":138}],\"links\":[],\"skip\":false,\"summary\":\"SSC MTS · Percentage · 2 questions · 15 min\",\"undo\":true,\"need\":null,\"reread\":null,\"rereads\":[],\"examTap\":null,\"opening\":null,\"handoff\":null,\"canSend\":true,\"ending\":null},\"id\":7}]",
  S3: "[{\"kind\":\"tap\",\"offers\":[{\"kind\":\"exam\",\"category\":\"ssc-mts\",\"name\":\"SSC MTS\"}],\"id\":4},{\"kind\":\"reply\",\"view\":{\"lines\":[\"Could not understand that.\",\"Type like this: Indian Geography, 15 questions, 21 min.\"],\"question\":{\"id\":\"topics\",\"text\":\"What do you want to practise?\",\"offers\":[{\"kind\":\"subject\",\"row\":{\"mkey\":\"ability mathematic numerical\",\"name\":\"Numerical and Mathematical Ability\"},\"n\":344},{\"kind\":\"subject\",\"row\":{\"mkey\":\"ability problem reasoning solving\",\"name\":\"Reasoning Ability and Problem Solving\"},\"n\":392},{\"kind\":\"subject\",\"row\":{\"mkey\":\"awareness general\",\"name\":\"General Awareness\"},\"n\":1095},{\"kind\":\"subject\",\"row\":{\"mkey\":\"comprehension english languag\",\"name\":\"English Language and Comprehension\"},\"n\":250},{\"kind\":\"everything\",\"n\":2081}],\"note\":null,\"many\":true},\"extras\":[],\"links\":[],\"skip\":false,\"summary\":null,\"undo\":true,\"need\":null,\"reread\":null,\"rereads\":[],\"examTap\":null,\"opening\":null,\"handoff\":null,\"canSend\":true,\"ending\":null},\"id\":5}]",
  S4: "[{\"kind\":\"student\",\"text\":\"jee main\",\"id\":5},{\"kind\":\"opening\",\"exam\":{\"category\":\"jee-main\",\"name\":\"JEE Main\",\"language\":\"en\"},\"examples\":{\"english\":\"Experimental Skills, 15 questions, 36 min\",\"hindi\":\"Experimental Skills ke 15 sawal, 36 minute\",\"noTimer\":\"Physics, 25 questions, no timer\"},\"intro\":false,\"id\":6},{\"kind\":\"reply\",\"view\":{\"lines\":[],\"question\":{\"id\":\"time\",\"text\":\"How long?\",\"offers\":[{\"kind\":\"time\",\"minutes\":48},{\"kind\":\"time\",\"minutes\":null}],\"note\":null,\"many\":false},\"extras\":[],\"links\":[],\"skip\":true,\"summary\":null,\"undo\":true,\"need\":null,\"reread\":null,\"rereads\":[],\"examTap\":null,\"opening\":null,\"handoff\":null,\"canSend\":true,\"ending\":null},\"id\":7}]",
};

await test("(final, L-2) three messages kept ('physics', 'full paper wala 20 sawal', '40 min'), then the exam tap: the thread gains ONE reply after the opening — the cannot-do line and its link, the last reading's card; nothing comes and goes on the way", async () => {
  const h = harness({ category: null, script: { status: null } });
  await h.s.open();
  for (const t of ["physics", "full paper wala 20 sawal", "40 min"]) await h.s.send(t);
  eq(lines(h), [C.endingExamUnsettled]);
  const { items, counts } = await watchReplies(h, () => h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]));
  eq(items.map((x) => x.kind), ["tap", "opening", "reply"], JSON.stringify(items.map((x) => [x.kind, x.view?.lines, x.view?.question?.id])));
  const reply = items[2].view;
  eq([reply.lines, reply.links, reply.question, reply.summary], [[C.cannotDo.full_paper], ["library"], null, JEE_CARD()]);
  assert.equal(h.snap().view, reply, "the answers on screen are the reply's own (the window draws its extras by that)");
  eq([h.snap().view.undo, h.snap().view.canSend], [true, true]);
  neverVanish(counts);
});

await test("(final, L-2) the reply's question is the LAST reading's ('How long?'), and every line of the readings is in it in the order said, each once", async () => {
  const h = harness({ category: null, script: { status: null } });
  await h.s.open();
  // (L-4) The two copies of "kuch mast sa" have a message between them: both are kept, and both readings say its line.
  for (const t of ["physics", "kuch mast sa", "20 sawal full paper", "kuch mast sa"]) await h.s.send(t);
  const { items, counts } = await watchReplies(h, () => h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]));
  eq(items.map((x) => x.kind), ["tap", "opening", "reply"]);
  const reply = items[2].view;
  eq(reply.lines, [C.notUnderstoodAll(["kuch mast sa"]), C.cannotDo.full_paper], "a line two readings said is said once");
  eq([reply.question?.id, reply.question?.text, reply.links, reply.summary], ["time", C.askTime, ["library"], null]);
  eq(h.snap().soFar, C.soFarLine({ exam: "JEE Main", topics: "Physics", questions: 20, minutes: undefined }));
  neverVanish(counts);
  // Undo is unchanged: one Undo goes back to "Which exam?" with everything still kept.
  await h.s.undo();
  eq([qText(h), h.snap().exam], [C.askExam, null]);
  await h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
  eq(last(h).view.lines, [C.notUnderstoodAll(["kuch mast sa"]), C.cannotDo.full_paper], "read again after the Undo: the same one reply");
});

await test("(final, L-2) an answer that stands with a cannot-do line of an earlier reading ('Use Practice mode') stays with its line in the one reply, and works", async () => {
  const h = harness({ category: null, script: { status: null } });
  await h.s.open();
  for (const t of ["physics 20 sawal explanations ke saath", "40 min"]) await h.s.send(t);
  const { items, counts } = await watchReplies(h, () => h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]));
  eq(items.map((x) => x.kind), ["tap", "opening", "reply"]);
  const reply = items[2].view;
  eq([reply.lines, reply.extras, reply.summary], [[C.cannotDo.explanations], [{ kind: "practice_mode" }], JEE_CARD()]);
  assert.equal(h.snap().view, reply, "the window draws the extras of the newest reply only when they are the view's own");
  neverVanish(counts);
  await h.s.tap([{ kind: "practice_mode" }]);
  await h.s.see();
  eq(M.readHandoff(h.storage)?.mode, "practice");
});

/** AI reading that reads what the phone reads of the kept messages below: Physics, 20 questions. */
const echoReply = (req) =>
  okReply({
    intent: "build",
    ...(/physics/.test(req.message) ? { topics: { change: "replace", all: false, lines: [lineOf(req, "Physics")] } } : {}),
    ...(/20/.test(req.message) ? { questions: 20 } : {}),
  });

await test("(final, L-2) with AI reading on: each kept message still gets at most one call, in the order typed, and the thread still gains one reply", async () => {
  const h = harness({ category: null, script: { reply: echoReply } });
  await h.s.open();
  const typed = ["physics kuch mast sa", "20 sawal aur kuch mast sa", "40 min"];
  for (const t of typed) await h.s.send(t);
  eq(h.log.calls.length, 0, "nothing sent while kept");
  const { items, counts } = await watchReplies(h, () => h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]));
  eq(h.log.calls.map((c) => c.request.message), [M.tidy(typed[0]).text, M.tidy(typed[1]).text], "one call each for the two that need it, in order");
  eq(items.map((x) => x.kind), ["tap", "opening", "reply"]);
  eq(items[2].view.summary, JEE_CARD());
  neverVanish(counts);
});

await test("(final, L-2) a run cut short by a failed read of the filtered topics: what the readings before it gave is ONE reply, then the trouble line; nothing understood is lost", async () => {
  const h = harness({
    category: null,
    script: { status: null, tree: (scope) => (scope.paper_types || scope.years || scope.answer_types || scope.history !== "any" ? null : TREES[scope.categories[0]]) },
  });
  await h.s.open();
  for (const t of ["physics", "full paper wala 20 sawal", "40 min", "sirf pyq"]) await h.s.send(t);
  const { items, counts } = await watchReplies(h, () => h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]));
  eq(items.map((x) => x.kind), ["tap", "opening", "reply", "trouble"], JSON.stringify(items.map((x) => [x.kind, x.view?.lines])));
  const reply = items[2].view;
  eq([reply.lines, reply.links, reply.question, reply.summary], [[C.cannotDo.full_paper], ["library"], null, JEE_CARD()], "the lines held back and the last reading that finished");
  eq(items[3].exam, JEE_EXAM);
  assert.equal(h.snap().view, reply);
  neverVanish(counts);
});

await test("(final, L-2) the window closed in the middle of the run: nothing is pushed then or later — the turn is taken back whole; open again and tap: one reply", async () => {
  const gate = defer();
  let n = 0;
  const h = harness({ category: null, script: { reply: (req) => (++n === 2 ? gate.promise : echoReply(req)) } });
  await h.s.open();
  for (const t of ["physics kuch mast sa", "20 sawal aur kuch mast sa", "40 min"]) await h.s.send(t);
  const before = JSON.stringify(h.snap().thread);
  const tapped = h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
  await tick(40);
  eq(h.log.calls.length, 2, "the second kept message's call is out");
  h.s.close();
  gate.resolve(okReply({ intent: "build", questions: 20 }));
  await tapped;
  await tick(40);
  eq(JSON.stringify(h.snap().thread), before, "nothing of the run is left, and nothing came after");
  h.S.reply = echoReply;
  await h.s.open();
  const { items } = await watchReplies(h, () => h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]));
  eq(items.map((x) => x.kind), ["tap", "opening", "reply"]);
  eq(items[2].view.summary, JEE_CARD());
});

await test("(final, L-2) ONE kept message behaves exactly as before: the thread's items byte for byte (a tap; a filter that needs the counts; AI reading; a typed exam)", async () => {
  const cases = [
    // [what the thread held after the kept message, the scripted session, the message, the exam: tapped or typed]
    [4, { category: null, script: { status: null } }, REQUEST, { tap: JEE }, "S1"],
    [4, { category: null, script: { status: null } }, "sirf pyq percentage 10 sawal 15 min", { tap: MTS }, "S2"],
    [3, { script: { reply: () => okReply({ intent: "build", questions: 30 }) } }, "NEET ke 20 sawal kuch mast sa", { tap: MTS }, "S3"],
    [4, { category: null, script: { status: null } }, "physics 20 sawal", { typed: "jee main" }, "S4"],
  ];
  const EXPECTED = ONE_KEPT_BEFORE_L2;
  for (const [from, over, text, exam, tag] of cases) {
    const h = harness(over);
    await h.s.open();
    await h.s.send(text);
    if (exam.tap) await h.s.tap([{ kind: "exam", category: exam.tap, name: exam.tap === JEE ? "JEE Main" : "SSC MTS" }]);
    else await h.s.send(exam.typed);
    eq(JSON.stringify(h.snap().thread.slice(from)), EXPECTED[tag], tag);
    assert.equal(h.snap().view, h.snap().thread.at(-1).view, `${tag}: the view on screen is the reply's`);
  }
});

// ── (loose ends) L-3: a number beside "marks" is a question's marks, at the session level (the reader's R-2) ──
/** SSC MTS with Percentage holding 30 questions (the suite's own tree holds 5 there). */
function fatPercentage() {
  const t = structuredClone(TREES[MTS]);
  const ch = t.nodes.find((x) => x.level === 3 && x.name === "Percentage");
  const add = 30 - ch.n;
  t.nodes.find((x) => x.parent === ch.id).n += add;
  ch.n += add;
  t.nodes.find((x) => x.id === ch.parent).n += add;
  t.total += add;
  return t;
}
for (const [category, exam, text, topic] of [
  [MTS, MTS_EXAM, "percentage 20 sawal 2 marks each", "Percentage"],
  [JEE, JEE_EXAM, "maths 20 sawal 4/-1 marking", "Mathematics"],
  [MTS, MTS_EXAM, "maths 20 sawal 4/-1 marking", MATHS],
]) {
  await test(`(final, L-3) AI reading off, ${exam.name} settled: '${text}' opens no unit question, the test has 20 questions, the marks line is said once`, async () => {
    const fat = fatPercentage();
    const h = harness({ category, script: { status: null, tree: (scope) => (scope.categories[0] === MTS ? fat : TREES[scope.categories[0]]) } });
    await h.s.open();
    await h.s.send(text);
    eq(h.snap().exam, exam);
    eq(lines(h), [C.cannotDo.marks], "the marks line, and nothing about a number");
    eq([h.snap().view.question?.id, qText(h)], ["time", C.askTime], "no 'Do you mean N questions or N min?'");
    eq(h.snap().soFar, C.soFarLine({ exam: exam.name, topics: topic, questions: 20 }));
    await h.s.skip();
    eq(M.readHandoff(h.storage)?.n, 20, "the test has 20 questions");
    const said = h.snap().thread.filter((x) => x.kind === "reply").flatMap((x) => x.view.lines).filter((l) => l === C.cannotDo.marks);
    eq(said.length, 1, "the marks line once");
    eq(h.log.calls.length, 0);
  });
}

// ── (loose ends) L-4: the same message sent twice in a row is kept once ──
const TWICE = "physics ke 20 sawal kuch mast sa"; // words left over: AI reading would read it
/** No exam; TWICE sent `times` times in a row, then the JEE Main tap and a close: the calls, the counts and the thread after the tap. */
async function keptTimes(script, times) {
  const h = harness({ category: null, script: { ...script, reply: () => okReply({ intent: "build" }) } });
  await h.s.open();
  for (let i = 0; i < times; i++) {
    await h.s.send(TWICE);
    eq([lines(h), h.snap().view.question?.id], [[C.endingExamUnsettled], "exam"], `the reply to copy ${i + 1} is unchanged`);
  }
  const from = h.snap().thread.length;
  await h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
  const after = h.snap().thread.slice(from).map(({ id: _id, ...x }) => x);
  h.s.close();
  return { calls: h.log.calls.length, tally: tallyOf(h), after: JSON.stringify(after), exam: h.snap().exam };
}
for (const [mode, script] of AI_MODES) {
  await test(`(final, L-4) (${mode}): no exam, the same message sent twice in a row, then the exam tap — read once: the calls, the phone's counts and the thread after the tap are those of one message`, async () => {
    const once = await keptTimes(script, 1);
    const twice = await keptTimes(script, 2);
    eq(twice.calls, mode === "AI reading on" ? 1 : 0, "one AI call in all for the two copies");
    eq([twice.calls, twice.tally, twice.after, twice.exam], [once.calls, once.tally, once.after, once.exam]);
  });
}

await test("(final, L-4): the first copy typed under the AI line, the repeat under 'Nothing is sent to Google' — the one kept message stays on the phone, though the status says yes at the tap", async () => {
  const h = harness({ category: null, script: { reply: () => okReply({ intent: "build" }) } });
  await h.s.open();
  eq(h.snap().under, "ai");
  await h.s.send(TWICE);
  h.S.learnt = "daily_limit";
  h.s.close();
  await h.s.open();
  eq(h.snap().under, "phone", "the line under the box: nothing is sent");
  await h.s.send(TWICE);
  eq(lines(h), [C.endingExamUnsettled]);
  h.S.learnt = null;
  h.s.close();
  await h.s.open();
  eq(h.snap().under, "ai", "the status says yes again by the tap");
  await h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
  eq(h.snap().exam, JEE_EXAM);
  eq(h.log.calls.length, 0, "the repeat was typed under the phone line: never sent");
});

// ── (loose ends 2) M-6: "Undo that" never brings the same message back as a second copy ──
for (const [mode, script] of AI_MODES) {
  await test(`(loose ends 2, M-6) (${mode}): SSC MTS, '${UPSC_50}' kept, the stress line, the short test, '${UPSC_50}' again, 'Undo that', the SSC MTS tap — the request is read once: one call, one count, one line`, async () => {
    const h = harness({ script: { ...script, reply: () => ({ ok: false, code: "ai_failed" }) } });
    await h.s.open();
    await h.s.send(UPSC_50);
    await h.s.send(STRESS);
    await h.s.tap([{ kind: "short_test" }]);
    await h.s.send(UPSC_50);
    eq([lines(h), qText(h)], [[C.endingExamMissing("UPSC")], null], "kept anew under the exams");
    await h.s.undo();
    const calls = h.log.calls.length;
    const from = h.snap().thread.length;
    await h.s.tap([{ kind: "exam", category: MTS, name: "SSC MTS" }]);
    const items = h.snap().thread.slice(from);
    eq(h.log.calls.length - calls, mode === "AI reading on" ? 1 : 0, "one call in all for the kept request");
    eq(items.map((x) => x.kind), ["tap", "reply"], JSON.stringify(items.map((x) => [x.kind, x.view?.lines])));
    eq(items[1].view.lines.filter((l) => l === C.notUnderstood("prelims")).length, 1, `its line once: ${JSON.stringify(items[1].view.lines)}`);
    h.s.close();
    eq(tallyOf(h).filter((k) => k === "phone:not_understood").length, 1, `counted once: ${JSON.stringify(tallyOf(h))}`);
  });
}

// ── (loose ends 2) M-3: an answer tapped while messages are kept is newer than those messages ──
/** No exam: `before` sent (kept), the cannot-do message, its answer tapped, `after` sent (kept). */
async function tappedOverKept(h, before, after = [], { cannot = "explanations chahiye", answer = "practice_mode" } = {}) {
  await h.s.open();
  for (const t of before) await h.s.send(t);
  eq(lines(h), [C.endingExamUnsettled], "kept");
  await h.s.send(cannot);
  const offer = h.snap().view.extras.find((o) => o.kind === answer);
  assert.ok(offer, `the answer under the cannot-do line: ${JSON.stringify(h.snap().view)}`);
  await h.s.tap([offer]);
  eq(qText(h), C.askExam, "'Which exam?' stays");
  for (const t of after) await h.s.send(t);
}
const handedOff = async (h) => {
  await h.s.skip();
  return M.readHandoff(h.storage);
};
const JEE_TAP = [{ kind: "exam", category: JEE, name: "JEE Main" }];

for (const [label, first, second] of [
  ["English", "physics 20 sawal exam mode", "explanations chahiye"],
  ["Hindi script", "फिजिक्स 20 सवाल exam mode", "समझाओ"],
]) {
  await test(`(loose ends 2, M-3) the SEEN steps (${label}, phone only): '${first}' kept, '${second}', 'Use Practice mode', JEE Main, Skip — the test is in Practice mode, Physics, 20 questions`, async () => {
    const h = harness({ category: null, script: { status: null } });
    await tappedOverKept(h, [first], [], { cannot: second });
    await h.s.tap(JEE_TAP);
    eq(h.snap().soFar, C.soFarLine({ exam: "JEE Main", topics: "Physics", questions: 20, minutes: undefined }));
    eq(lines(h), [], "nothing is said about it");
    const spec = await handedOff(h);
    eq([spec.mode, spec.n, spec.rows.map((r) => r.name)], ["practice", 20, ["Physics"]]);
  });
}

await test("(loose ends 2, M-3) AI reading on: the kept message's AI reading says exam mode — the test is still in Practice mode, one call", async () => {
  const h = harness({ category: null, script: { reply: (req) => okReply({ intent: "build", mode: "exam", questions: 20, topics: { change: "replace", all: false, lines: [lineOf(req, "Physics")] } }) } });
  await tappedOverKept(h, ["physics 20 sawal exam mode kuch mast sa"]);
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 1, "one call for the kept message");
  eq(h.snap().soFar, C.soFarLine({ exam: "JEE Main", topics: "Physics", questions: 20, minutes: undefined }));
  eq((await handedOff(h)).mode, "practice");
});

await test("(loose ends 2, M-3) point 2: 'exam mode' typed AFTER the practice tap (kept too) is newer than the tap — its word wins", async () => {
  const h = harness({ category: null, script: { status: null } });
  await tappedOverKept(h, ["physics 20 sawal exam mode"], ["exam mode"]);
  await h.s.tap(JEE_TAP);
  eq((await handedOff(h)).mode, "exam");
});

await test("(loose ends 2, M-3) point 4: 'Undo that' straight after the tap — the setting as it was, and the kept message free to set it again (its own word, not the builder's default)", async () => {
  // The kept messages say what the builder would NOT choose by itself (Practice mode; wrong answers), so the
  // hand-off shows whether their word was applied after the Undo.
  for (const [kept, cannot, answer, pick, want] of [
    ["physics 20 sawal practice mode", "explanations chahiye", "practice_mode", (s) => s.mode, "practice"],
    ["physics 20 sawal galat wale", "naye sawal likho", "not_seen", (s) => s.filters.history, "wrong"],
  ]) {
    const h = harness({ category: null, script: { status: null } });
    await tappedOverKept(h, [kept], [], { cannot, answer });
    await h.s.undo();
    eq(qText(h), C.askExam);
    await h.s.tap(JEE_TAP);
    eq(pick(await handedOff(h)), want, kept);
  }
});

await test("(loose ends 2, M-3) point 5: 'Undo that' after the exam's tap, then the exam again — the same test as the first time: Practice mode", async () => {
  const h = harness({ category: null, script: { status: null } });
  await tappedOverKept(h, ["physics 20 sawal exam mode"]);
  await h.s.tap(JEE_TAP);
  const first = [h.snap().soFar, JSON.stringify(last(h).view)];
  await h.s.undo();
  eq(qText(h), C.askExam, "back to 'Which exam?' with the message kept");
  await h.s.tap(JEE_TAP);
  eq([h.snap().soFar, JSON.stringify(last(h).view)], first, "the same reply and test");
  eq((await handedOff(h)).mode, "practice");
});

await test("(loose ends 2, M-3) point 7: 'exam mode' alone kept, then the practice tap and JEE Main — it was understood: no 'Could not understand that.', the topics question as for any message read", async () => {
  const h = harness({ category: null, script: { status: null } });
  await tappedOverKept(h, ["exam mode"]);
  await h.s.tap(JEE_TAP);
  eq([lines(h), qText(h)], [[], C.askTopics], JSON.stringify(last(h).view.lines));
  h.s.close();
  assert.ok(!tallyOf(h).includes("phone:not_understood"), JSON.stringify(tallyOf(h)));
});

for (const [third, mode] of [["40 min", "practice"], ["40 min exam mode", "exam"]]) {
  await test(`(loose ends 2, M-3) a held run of three kept messages, the practice tap after the second: '${third}' third — ${mode === "exam" ? "the third's word wins" : "the first two's word is not applied"}`, async () => {
    const h = harness({ category: null, script: { status: null } });
    await tappedOverKept(h, ["physics exam mode", "20 sawal exam mode"], [third]);
    const { items } = await watchReplies(h, () => h.s.tap(JEE_TAP));
    eq(items.map((x) => x.kind), ["tap", "opening", "reply"], "one reply");
    eq(items[2].view.summary, JEE_CARD());
    eq((await handedOff(h)).mode, mode);
  });
}

await test("(loose ends 2, M-3) the seen-before filter: 'physics 20 sawal galat wale' kept, 'naye sawal likho', 'Only questions not seen before' tapped, JEE Main — not seen before wins", async () => {
  const h = harness({ category: null, script: { status: null } });
  await tappedOverKept(h, ["physics 20 sawal galat wale"], [], { cannot: "naye sawal likho", answer: "not_seen" });
  await h.s.tap(JEE_TAP);
  const spec = await handedOff(h);
  eq([spec.filters.history, spec.rows.map((r) => r.name)], ["unseen", ["Physics"]]);
});

// ── (loose ends 2) M-7: in the one reply of a run, a note about the size that a later message made untrue is not shown ──
const ONLY_PCT = C.onlyFound(5, "Percentage");
const OVER_MIN = C.overMinutes(300);
/** No exam; these kept, then the SSC MTS tap: the thread after the tap (one reply after the opening). */
async function runOver(kept, script = { status: null }) {
  const h = harness({ category: null, script });
  await h.s.open();
  for (const t of kept) await h.s.send(t);
  eq(lines(h), [C.endingExamUnsettled], "kept");
  const { items } = await watchReplies(h, () => h.s.tap([{ kind: "exam", category: MTS, name: "SSC MTS" }]));
  return { h, items, reply: items.find((x) => x.kind === "reply")?.view ?? null };
}

await test("(loose ends 2, M-7) the note is the suite's: 'percentage 20 sawal' alone says 'Only 5 questions in Percentage — set to 5.'", async () => {
  const { reply } = await runOver(["percentage 20 sawal"]);
  eq(reply.lines, [ONLY_PCT]);
});

await test("(loose ends 2, M-7) E1: kept 'percentage 20 sawal', 'maths' — the one reply does NOT hold the Percentage note; the test so far is Maths with 20 questions", async () => {
  const { h, items, reply } = await runOver(["percentage 20 sawal", "maths"]);
  eq(items.map((x) => x.kind), ["tap", "opening", "reply"]);
  assert.ok(!reply.lines.includes(ONLY_PCT), JSON.stringify(reply.lines));
  eq(h.snap().soFar, C.soFarLine({ exam: "SSC MTS", topics: MATHS, questions: 20, minutes: undefined }));
});

await test("(loose ends 2, M-7) E1 with AI reading on: the same, one call each", async () => {
  const reply = (req) =>
    okReply({ intent: "build", ...(/percentage/.test(req.message) ? { topics: { change: "replace", all: false, lines: [lineOf(req, "Percentage")] }, questions: 20 } : { topics: { change: "replace", all: false, lines: [lineOf(req, MATHS)] } }) });
  const { h, reply: view } = await runOver(["percentage 20 sawal kuch mast sa", "maths kuch mast sa"], { reply });
  eq(h.log.calls.length, 2);
  assert.ok(!view.lines.includes(ONLY_PCT), JSON.stringify(view.lines));
  eq(h.snap().soFar, C.soFarLine({ exam: "SSC MTS", topics: MATHS, questions: 20, minutes: undefined }));
});

await test("(loose ends 2, M-7) E2: kept 'percentage 20 sawal', '15 min' — the note is still true (the time is another matter): it is shown", async () => {
  const { reply } = await runOver(["percentage 20 sawal", "15 min"]);
  eq(reply.lines, [ONLY_PCT]);
});

await test("(loose ends 2, M-7) E3: kept 'percentage 20 sawal', '3 sawal' — the student now asks for 3: no note", async () => {
  const { h, reply } = await runOver(["percentage 20 sawal", "3 sawal"]);
  eq(reply.lines, []);
  eq(h.snap().soFar, C.soFarLine({ exam: "SSC MTS", topics: "Percentage", questions: 3, minutes: undefined }));
});

await test("(loose ends 2, M-7) E4: kept 'percentage 20 sawal', '10 sawal' — the note once", async () => {
  const { reply } = await runOver(["percentage 20 sawal", "10 sawal"]);
  eq(reply.lines, [ONLY_PCT]);
});

await test("(loose ends 2, M-7) E5: a time over the limit kept first, then a time within it — the over-the-limit note is gone; the same first message, then '5 sawal' — it stays", async () => {
  let { reply } = await runOver(["maths 500 min", "40 min"]);
  assert.ok(!reply.lines.includes(OVER_MIN), JSON.stringify(reply.lines));
  ({ reply } = await runOver(["maths 500 min", "5 sawal"]));
  eq(reply.lines, [OVER_MIN]);
});

await test("(loose ends 2, M-7) E6: the first message's cannot-do and not-understood lines stay whatever the later messages change", async () => {
  const { reply } = await runOver(["percentage 20 sawal full paper kuch mast sa", "maths 40 min"]);
  eq(reply.lines, [C.cannotDo.full_paper, C.notUnderstoodAll(["kuch mast sa"])]);
});

await test("(loose ends 2, M-7) a run cut short by a failed read of the filtered topics: the held notes are judged against the test at that moment", async () => {
  const tree = (scope) => (scope.paper_types || scope.years || scope.answer_types || scope.history !== "any" ? null : TREES[scope.categories[0]]);
  let { items, reply } = await runOver(["percentage 20 sawal", "maths", "sirf pyq"], { status: null, tree });
  eq(items.map((x) => x.kind), ["tap", "opening", "reply", "trouble"]);
  assert.ok(!reply.lines.includes(ONLY_PCT), `made untrue before the run was cut: ${JSON.stringify(reply.lines)}`);
  ({ items, reply } = await runOver(["percentage 20 sawal", "sirf pyq"], { status: null, tree }));
  eq(items.map((x) => x.kind), ["tap", "opening", "reply", "trouble"]);
  eq(reply.lines, [ONLY_PCT], "still true when the run was cut");
});

// (fix 8, P-3) The over-the-limit line of the questions is about the COUNT alone: shown while the count is what it
// was right after the reading that said it, whatever happened to the topics, the split or the per-topic number.
const OVER_Q = C.overQuestions(100);
const timesSaid = (reply, line) => reply.lines.filter((l) => l === line).length;
await test("(fix 8, P-3) E7: kept 'maths 500 sawal', 'reasoning', the SSC MTS tap — '100 is the most in one test — set to 100.' once; the test has 100 questions", async () => {
  const { h, reply } = await runOver(["maths 500 sawal", "reasoning"]);
  eq(timesSaid(reply, OVER_Q), 1, JSON.stringify(reply.lines));
  eq(h.snap().soFar, C.soFarLine({ exam: "SSC MTS", topics: "Reasoning Ability and Problem Solving", questions: 100, minutes: undefined }));
});

await test("(fix 8, P-3) E8: kept '500 sawal', 'reasoning' — the same: the student typed 500 and is told it is 100", async () => {
  const { h, reply } = await runOver(["500 sawal", "reasoning"]);
  eq(timesSaid(reply, OVER_Q), 1, JSON.stringify(reply.lines));
  eq(h.snap().soFar, C.soFarLine({ exam: "SSC MTS", topics: "Reasoning Ability and Problem Solving", questions: 100, minutes: undefined }));
});

await test("(fix 8, P-3) E9: kept 'maths 500 sawal', '20 sawal' — the count changed (20): no such line", async () => {
  const { h, reply } = await runOver(["maths 500 sawal", "20 sawal"]);
  eq(reply.lines, []);
  eq(h.snap().soFar, C.soFarLine({ exam: "SSC MTS", topics: MATHS, questions: 20, minutes: undefined }));
});

await test("(fix 8, P-3) E10: kept 'maths 500 sawal', 'reasoning', '15 min' — the line shows, once", async () => {
  const { h, reply } = await runOver(["maths 500 sawal", "reasoning", "15 min"]);
  eq(reply.lines, [OVER_Q]);
  eq(h.snap().soFar, "SSC MTS · Reasoning Ability and Problem Solving · 100 questions · 15 min");
});

await test("(fix 8, P-3) E11: kept 'maths 500 sawal', 'percentage' (it holds 5) — the count changes with the topic: no 100-line, the last reading's own 'Only 5 ...' line", async () => {
  const { h, reply } = await runOver(["maths 500 sawal", "percentage"]);
  eq(reply.lines, [ONLY_PCT]);
  eq(h.snap().soFar, C.soFarLine({ exam: "SSC MTS", topics: "Percentage", questions: 5, minutes: undefined }));
});

await test("(fix 8, P-3) E12: the same line said by two readings ('maths 500 sawal', 'reasoning 500 sawal') — once", async () => {
  const { reply } = await runOver(["maths 500 sawal", "reasoning 500 sawal"]);
  eq(reply.lines, [OVER_Q]);
});

await test("(fix 8, P-3) unchanged: 'all' of a subject is a count the topics give — kept 'maths ke saare sawal', 'percentage': no 100-line (the test has 5); 'maths ke saare sawal', '15 min': the line", async () => {
  let { h, reply } = await runOver(["maths ke saare sawal", "percentage"]);
  eq(reply.lines, []);
  eq(h.snap().soFar, C.soFarLine({ exam: "SSC MTS", topics: "Percentage", questions: 5, minutes: undefined }));
  ({ h, reply } = await runOver(["maths ke saare sawal", "15 min"]));
  eq(reply.lines, [OVER_Q]);
  eq(h.snap().soFar, "SSC MTS · " + MATHS + " · 100 questions · 15 min");
});

// ── (loose ends 2) M-8: in a run, a message found to be about distress gets the distress reply alone; the stress line keeps its answer ──
/** AI reading as the fake reads the kept messages below: "bekaar" is distress, "ghabrahat" stress, else what the phone reads. */
const feelingsReply = (req) =>
  /bekaar/.test(req.message) ? okReply({ intent: "distress" }) : /ghabrahat/.test(req.message) ? okReply({ intent: "stress" }) : echoReply(req);
const SAD = "sab bekaar lagta hai kuch mast sa";
const DISTRESS_VIEW = { lines: [C.endingDistress], question: null, extras: [], links: [], skip: false, summary: null, undo: false, ending: "distress" };
for (const [where, kept] of [
  ["second", ["physics kuch mast sa", SAD, "20 sawal 40 min kuch mast sa"]],
  ["first", [SAD, "physics kuch mast sa", "20 sawal 40 min kuch mast sa"]],
  ["last", ["physics kuch mast sa", "20 sawal 40 min kuch mast sa", SAD]],
]) {
  await test(`(loose ends 2, M-8) three kept messages, AI reading ends the ${where} as distress: the run's one reply IS the distress reply, alone; every call made in order; what the others set stays set; the next message is answered as usual`, async () => {
    const h = harness({ category: null, script: { reply: feelingsReply } });
    await h.s.open();
    for (const t of kept) await h.s.send(t);
    eq(lines(h), [C.endingExamUnsettled], "each kept: the phone saw no distress");
    const { items, counts } = await watchReplies(h, () => h.s.tap(JEE_TAP));
    eq(h.log.calls.map((c) => c.request.message), kept.map((t) => M.tidy(t).text), "the three calls, in the order typed");
    eq(items.map((x) => x.kind), ["tap", "opening", "reply"], JSON.stringify(items.map((x) => [x.kind, x.view?.lines])));
    const v = items[2].view;
    eq(Object.fromEntries(Object.keys(DISTRESS_VIEW).map((k) => [k, v[k]])), DISTRESS_VIEW, "exactly what a distress message gets");
    assert.equal(h.snap().view, v, "the session's live view is that reply");
    neverVanish(counts);
    eq(h.snap().soFar, C.soFarLine({ exam: "JEE Main", topics: "Physics", questions: 20, minutes: 40 }), "nothing typed is lost");
    await h.s.send("15 min");
    eq([lines(h), h.snap().view.summary], [[], JEE_CARD(15)], "the conversation goes on from there");
  });
}

await test("(loose ends 2, M-8) a run cut short after a distress reading: the distress reply, then the trouble line", async () => {
  const h = harness({
    category: null,
    script: { reply: feelingsReply, tree: (scope) => (scope.paper_types || scope.years || scope.answer_types || scope.history !== "any" ? null : TREES[scope.categories[0]]) },
  });
  await h.s.open();
  for (const t of ["physics kuch mast sa", SAD, "sirf pyq kuch mast sa"]) await h.s.send(t);
  const { items } = await watchReplies(h, () => h.s.tap(JEE_TAP));
  eq(items.map((x) => x.kind), ["tap", "opening", "reply", "trouble"], JSON.stringify(items.map((x) => [x.kind, x.view?.lines])));
  eq(items[2].view.lines, [C.endingDistress]);
});

await test("(loose ends 2, M-8) cut short after the distress reading, then read on (the next fetch works): nothing about tests follows the distress reply in that run; what the rest set stays set", async () => {
  let failOnce = true;
  const h = harness({
    category: null,
    script: {
      reply: feelingsReply,
      tree: (scope) => {
        const filtered = scope.paper_types || scope.years || scope.answer_types || scope.history !== "any";
        if (filtered && failOnce) {
          failOnce = false;
          return null;
        }
        return filtered ? treeOf(scope.categories[0], { per: 2, filtered: true }) : TREES[scope.categories[0]];
      },
    },
  });
  await h.s.open();
  for (const t of ["physics kuch mast sa", SAD, "sirf pyq kuch mast sa", "20 sawal 40 min kuch mast sa"]) await h.s.send(t);
  const { items } = await watchReplies(h, () => h.s.tap(JEE_TAP));
  eq(items.map((x) => x.kind), ["tap", "opening", "reply", "trouble"], JSON.stringify(items.map((x) => [x.kind, x.view?.lines, x.view?.summary])));
  eq(items[2].view.lines, [C.endingDistress]);
  eq(h.log.calls.length, 4, "every kept message read");
  assert.match(h.snap().soFar ?? "", /Physics · 20 questions · 40 min/, `nothing typed is lost: ${h.snap().soFar}`);
});

await test("(loose ends 2, M-8) ONE kept message AI reading ends as distress: as before — the distress reply", async () => {
  const h = harness({ category: null, script: { reply: feelingsReply } });
  await h.s.open();
  await h.s.send(SAD);
  const { items } = await watchReplies(h, () => h.s.tap(JEE_TAP));
  eq(items.map((x) => x.kind), ["tap", "opening", "reply"]);
  eq(Object.fromEntries(Object.keys(DISTRESS_VIEW).map((k) => [k, items[2].view[k]])), DISTRESS_VIEW);
});

await test("(loose ends 2, M-8) a run whose first message AI reading ends as stress: the one reply holds the stress line, 'Make a short test on one subject' and the last reading's question; tapping it gives the short test's own question", async () => {
  const h = harness({ category: null, script: { reply: feelingsReply } });
  await h.s.open();
  for (const t of ["bahut ghabrahat ho rahi kuch mast sa", "physics 20 sawal kuch mast sa"]) await h.s.send(t);
  const { items } = await watchReplies(h, () => h.s.tap(JEE_TAP));
  eq(items.map((x) => x.kind), ["tap", "opening", "reply"]);
  const v = items[2].view;
  eq([v.lines, v.extras, v.question?.id], [[C.endingStress], [{ kind: "short_test" }], "time"], JSON.stringify(v));
  assert.equal(h.snap().view, v);
  await h.s.tap([{ kind: "short_test" }]);
  eq([last(h).view.question?.id, qText(h)], ["one_subject", C.askOneSubject]);
});

// (loose ends 2, review) The same rules with two and five kept messages.
await test("(loose ends 2, M-7 review) five kept messages, the Percentage note made untrue by the second ('maths'), three more after it: no note; five that never touch the questions after 'percentage 20 sawal': the note once", async () => {
  let { h, items, reply } = await runOver(["percentage 20 sawal", "maths", "15 min", "exam mode", "practice mode"]);
  eq(items.map((x) => x.kind), ["tap", "opening", "reply"]);
  eq(reply.lines, []);
  eq(h.snap().soFar, "SSC MTS · " + MATHS + " · 20 questions · 15 min");
  ({ h, items, reply } = await runOver(["percentage 20 sawal", "15 min", "exam mode", "practice mode", "exam mode"]));
  eq(items.map((x) => x.kind), ["tap", "opening", "reply"]);
  eq(reply.lines, [ONLY_PCT]);
  eq(h.snap().soFar, "SSC MTS · Percentage · 5 questions · 15 min");
});

for (const [kept, soFar] of [
  [[SAD, "physics kuch mast sa"], "JEE Main · Physics"],
  [["physics kuch mast sa", "20 sawal kuch mast sa", SAD, "40 min", "exam mode"], C.soFarLine({ exam: "JEE Main", topics: "Physics", questions: 20, minutes: 40 })],
]) {
  await test(`(loose ends 2, M-8 review) ${kept.length} kept messages, AI reading ends one as distress: the run's one reply is the distress reply, alone; the calls in order; what the others set stays set`, async () => {
    const h = harness({ category: null, script: { reply: feelingsReply } });
    await h.s.open();
    for (const t of kept) await h.s.send(t);
    eq(lines(h), [C.endingExamUnsettled], "each kept");
    const { items } = await watchReplies(h, () => h.s.tap(JEE_TAP));
    eq(h.log.calls.map((c) => c.request.message), kept.filter((t) => t.includes("kuch mast sa")).map((t) => M.tidy(t).text), "one call each for those that need it, in order");
    eq(items.map((x) => x.kind), ["tap", "opening", "reply"], JSON.stringify(items.map((x) => [x.kind, x.view?.lines])));
    eq(Object.fromEntries(Object.keys(DISTRESS_VIEW).map((k) => [k, items[2].view[k]])), DISTRESS_VIEW);
    eq(h.snap().soFar, soFar, "nothing typed is lost");
  });
}

// ── (loose ends 3) N-1: behind the distress reply of a run, no question is open ──
// A student answers only what is in view: a question the other kept messages opened was never shown, so it is not
// open after the run; a part still waiting asks its question again, in view, with the next reply that asks anything.
const JEE_TYPE_LIKE = C.typeLike("Experimental Skills, 15 questions, 36 min");
/** No exam settled, AI reading on (feelingsReply), these messages kept, then JEE Main tapped. */
async function distressRun(kept, script = {}) {
  const h = harness({ category: null, script: { reply: feelingsReply, ...script } });
  await h.s.open();
  for (const t of kept) await h.s.send(t);
  eq(lines(h), [C.endingExamUnsettled], "each kept");
  const { items } = await watchReplies(h, () => h.s.tap(JEE_TAP));
  return { h, items };
}
/** The question open in the talk state, as AI reading is told it (request.asked) with the next message it reads. */
async function openNow(h) {
  const before = h.log.calls.length;
  await h.s.send("kuch mast sa");
  eq(h.log.calls.length, before + 1, "'kuch mast sa' went to AI reading");
  return h.log.calls.at(-1).request.asked;
}
/** After the run: "haan" sets nothing; "Could not understand that.", the example and the question due, in view. */
async function haanAfter(h, due, soFar) {
  await h.s.send("haan");
  const v = h.snap().view;
  eq([lines(h), v.question?.id, v.question?.text, v.summary], [[C.notUnderstood(null), JEE_TYPE_LIKE], due, due === "size" ? C.askSize : C.askTime, null], JSON.stringify(v));
  eq(h.snap().soFar, soFar, "nothing set by the 'haan'");
}
/** After the run: a bare "20" is never taken as 20 questions; the unit question is asked, in view. */
async function twentyAfter(h, soFar) {
  await h.s.send("20");
  const v = h.snap().view;
  eq([lines(h), v.question?.id, v.question?.text, v.summary], [[], "unit", C.askUnit(20), null], JSON.stringify(v));
  eq(h.snap().soFar, soFar, "nothing set silently");
}
const JEE_PHYSICS = "JEE Main · Physics";

await test("(loose ends 3, N-1) distress FIRST of two kept, JEE Main tapped: the distress reply alone, and nothing open behind it; then 'haan' sets nothing — 'Could not understand that.', the example and 'How big?' in view, no card", async () => {
  let { h, items } = await distressRun([SAD, "physics kuch mast sa"]);
  eq(items.map((x) => x.kind), ["tap", "opening", "reply"]);
  eq(Object.fromEntries(Object.keys(DISTRESS_VIEW).map((k) => [k, items[2].view[k]])), DISTRESS_VIEW, "the distress reply as it was");
  eq(h.snap().soFar, JEE_PHYSICS, "what the other message set stays set");
  eq(await openNow(h), null, "no question open behind the distress reply");
  ({ h } = await distressRun([SAD, "physics kuch mast sa"]));
  await haanAfter(h, "size", JEE_PHYSICS);
});

await test("(loose ends 3, N-1) distress FIRST of two kept, then '20': never 20 questions silently — 'Do you mean 20 questions or 20 minutes?' in view", async () => {
  const { h } = await distressRun([SAD, "physics kuch mast sa"]);
  await twentyAfter(h, JEE_PHYSICS);
});

await test("(loose ends 3, N-1) distress LAST of two kept ('physics kuch mast sa' first): the question the FIRST message opened is closed too — nothing open; 'haan' sets nothing; '20' asks its unit", async () => {
  let { h, items } = await distressRun(["physics kuch mast sa", SAD]);
  eq(Object.fromEntries(Object.keys(DISTRESS_VIEW).map((k) => [k, items[2].view[k]])), DISTRESS_VIEW);
  eq(await openNow(h), null, "no question open behind the distress reply");
  ({ h } = await distressRun(["physics kuch mast sa", SAD]));
  await haanAfter(h, "size", JEE_PHYSICS);
  ({ h } = await distressRun(["physics kuch mast sa", SAD]));
  await twentyAfter(h, JEE_PHYSICS);
});

await test("(loose ends 3, N-1) distress in the MIDDLE of five kept ('How long?' due at the end): nothing open after the run; the calls in order; what the others set stays set; 'haan' then asks 'How long?' in view", async () => {
  const kept = ["physics kuch mast sa", "20 sawal kuch mast sa", SAD, "exam mode", "practice mode"];
  const soFar = C.soFarLine({ exam: "JEE Main", topics: "Physics", questions: 20, minutes: undefined });
  let { h, items } = await distressRun(kept);
  eq(h.log.calls.map((c) => c.request.message), kept.filter((t) => t.includes("kuch mast sa")).map((t) => M.tidy(t).text), "one call each for those that need it, in order");
  eq(items.map((x) => x.kind), ["tap", "opening", "reply"]);
  eq(Object.fromEntries(Object.keys(DISTRESS_VIEW).map((k) => [k, items[2].view[k]])), DISTRESS_VIEW);
  eq(h.snap().soFar, soFar, "nothing typed is lost");
  eq(await openNow(h), null, "no question open behind the distress reply");
  ({ h } = await distressRun(kept));
  await haanAfter(h, "time", soFar);
});

await test("(loose ends 3, N-1) after the run, a message nobody can read is not a miss of the question never shown: the first shows 'How big?', the second is its FIRST miss (asked again, no default), only the third takes the default", async () => {
  const { h } = await distressRun([SAD, "physics kuch mast sa"]);
  const NOBODY = "asdf qwer";
  await h.s.send(NOBODY);
  eq([lines(h), h.snap().view.question?.id, h.snap().view.summary], [[C.notUnderstood(null), JEE_TYPE_LIKE], "size", null], "the first: 'How big?' in view");
  eq(h.log.calls.at(-1).request.asked, null, "nothing was open when it was read");
  await h.s.send(NOBODY);
  eq([lines(h), h.snap().view.question?.id, h.snap().view.summary], [[C.notUnderstood(null), JEE_TYPE_LIKE], "size", null], "the second: its first miss, asked again, no default");
  eq(h.snap().soFar, JEE_PHYSICS);
  await h.s.send(NOBODY);
  assert.ok(lines(h).includes(C.summaryDefaultTaken), `the third takes the default: ${JSON.stringify(lines(h))}`);
  assert.ok(h.snap().view.summary, "the card, with the default");
});

await test("(loose ends 3, N-1) a run cut short by a failed load of the filtered counts AFTER the distress reading, then read on (the next fetch works): the distress reply, the trouble line, and nothing open at the end of the run", async () => {
  let failOnce = true;
  const tree = (scope) => {
    const filtered = scope.paper_types || scope.years || scope.answer_types || scope.history !== "any";
    if (filtered && failOnce) {
      failOnce = false;
      return null;
    }
    return filtered ? treeOf(scope.categories[0], { per: 2, filtered: true }) : TREES[scope.categories[0]];
  };
  const kept = [SAD, "physics kuch mast sa", "sirf pyq kuch mast sa", "exam mode"];
  let { h, items } = await distressRun(kept, { tree });
  eq(items.map((x) => x.kind), ["tap", "opening", "reply", "trouble"], JSON.stringify(items.map((x) => [x.kind, x.view?.lines])));
  eq(items[2].view.lines, [C.endingDistress]);
  eq(h.log.trees.filter((s) => s.paper_types).length, 2, "the filtered counts asked for again after the failure: the run was read on");
  eq(await openNow(h), null, "no question open at the end of the run");
  failOnce = true;
  ({ h } = await distressRun(kept, { tree }));
  await haanAfter(h, "size", JEE_PHYSICS);
});

await test("(loose ends 3, N-1, unchanged) ONE kept message that is distress (no run): the distress reply; nothing open; 'haan' then asks 'What do you want to practise?' with no line, as before", async () => {
  let { h, items } = await distressRun([SAD]);
  eq(items.map((x) => x.kind), ["tap", "opening", "reply"]);
  eq(Object.fromEntries(Object.keys(DISTRESS_VIEW).map((k) => [k, items[2].view[k]])), DISTRESS_VIEW);
  eq(await openNow(h), null);
  ({ h } = await distressRun([SAD]));
  await h.s.send("haan");
  eq([lines(h), h.snap().view.question?.id, h.snap().soFar], [[], "topics", null]);
});

await test("(loose ends 3, N-1, unchanged) a distress message outside a run, with 'How big?' open and shown: the question it was shown stays open — '20' after the distress reply is 20 questions, as before", async () => {
  const h = harness({ category: JEE, script: { reply: feelingsReply } });
  await h.s.open();
  await h.s.send("physics kuch mast sa");
  eq(h.snap().view.question?.id, "size", "'How big?' in view");
  await h.s.send(SAD);
  eq([lines(h), h.snap().view.question], [[C.endingDistress], null]);
  eq(h.log.calls.at(-1).request.asked, "size", "the distress message was read with 'How big?' open");
  await h.s.send("20");
  eq([lines(h), h.snap().view.question?.id, h.snap().soFar], [[], "time", C.soFarLine({ exam: "JEE Main", topics: "Physics", questions: 20, minutes: undefined })]);
});

await test("(loose ends 3, N-1, unchanged) the stress line in a run: its one reply shows the run's question ('How long?') and 'Make a short test on one subject'; 'haan' answers that question, as before", async () => {
  const { h, items } = await distressRun(["bahut ghabrahat ho rahi kuch mast sa", "physics 20 sawal kuch mast sa"]);
  const v = items[2].view;
  eq([v.lines, v.extras, v.question?.id], [[C.endingStress], [{ kind: "short_test" }], "time"]);
  await h.s.send("haan");
  eq([lines(h), h.snap().view.summary], [[], C.summaryLine({ exam: "JEE Main", topics: "Physics", questions: 20, minutes: 48 })]);
});

// ── (loose ends 2) M-4: no "Could not understand that." under a line that says what cannot be done ──
const SAME_AGAIN = "same test as last time";
for (const [label, reply] of [
  ["the fake's reply carrying nothing", () => okReply({})],
  ["the fake saying 'unclear' and repeat_last", () => okReply({ intent: "unclear", unsupported: ["repeat_last"] })],
]) {
  await test(`(loose ends 2, M-4) AI reading on, SSC MTS, no saved test, '${SAME_AGAIN}', ${label}: the reply is 'You have no earlier tests saved yet.' alone, one call`, async () => {
    const h = harness({ myTests: false, script: { reply } });
    await h.s.open();
    await h.s.send(SAME_AGAIN);
    eq(h.log.calls.length, 1, "it went to AI reading");
    eq([lines(h), h.snap().view.links], [[C.repeatLastNone], []]);
    eq(h.snap().view.question?.id, "topics", "the next question as today");
  });
}

await test("(loose ends 2, M-4) inside a held run of kept messages: the cannot-do line is said once and no 'Could not understand that.' joins it", async () => {
  const h = harness({ category: null, myTests: false, script: { reply: (req) => (/same test/.test(req.message) ? okReply({}) : echoReply(req)) } });
  await h.s.open();
  for (const t of ["physics kuch mast sa", SAME_AGAIN, "20 sawal 40 min"]) await h.s.send(t);
  const { items } = await watchReplies(h, () => h.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]));
  eq(h.log.calls.length, 2, "one call each for the two that need it");
  eq(items.map((x) => x.kind), ["tap", "opening", "reply"]);
  eq([items[2].view.lines, items[2].view.summary], [[C.repeatLastNone], JEE_CARD()]);
});

// ── (fix 8) P-2: five kept messages, then the exam named with more: all five are read again, then that message ──
// The cap of five is about what is KEPT; the message that names the exam is never kept, it is read after them.
const KEPT5 = ["physics", "20 sawal", "chemistry bhi", "exam mode", "previous year ke"];
/** No exam, the phone alone: these kept, then `typed` sent. */
async function keptThenTyped(kept, typed) {
  const h = harness({ category: null, script: { status: null } });
  await h.s.open();
  for (const t of kept) await h.s.send(t);
  eq(lines(h), [C.endingExamUnsettled], "kept");
  await h.s.send(typed);
  return h;
}

await test("(fix 8, P-2) five kept, then 'jee main 15 min' typed: the count of the second message survives, as with a tap — no count question", async () => {
  const h = await keptThenTyped(KEPT5, "jee main 15 min");
  eq(h.snap().soFar, "JEE Main · Physics, Chemistry · 20 questions · 15 min");
  eq(h.snap().view.question?.id ?? null, null, "nothing asked: 'How many?' would mean the 20 was lost");
  const t = harness({ category: null, script: { status: null } });
  await t.s.open();
  for (const k of KEPT5) await t.s.send(k);
  await t.s.tap([{ kind: "exam", category: JEE, name: "JEE Main" }]);
  await t.s.send("15 min");
  eq(t.snap().soFar, h.snap().soFar, "the same test as the tap and '15 min'");
});

await test("(fix 8, P-2) five kept with 'chemistry bhi' second, then 'jee main 15 min' typed: Chemistry survives", async () => {
  const h = await keptThenTyped(["physics", "chemistry bhi", "exam mode", "previous year ke", "20 sawal"], "jee main 15 min");
  eq(h.snap().soFar, "JEE Main · Physics, Chemistry · 20 questions · 15 min");
});

await test("(fix 8, P-2) unchanged: four kept + 'jee main 15 min'; five kept + 'jee main' alone; six typed — the cap keeps the first and the newest four, so the 20 typed second is not read", async () => {
  let h = await keptThenTyped(KEPT5.slice(0, 4), "jee main 15 min");
  eq(h.snap().soFar, "JEE Main · Physics, Chemistry · 20 questions · 15 min");
  h = await keptThenTyped(KEPT5, "jee main");
  eq([h.snap().soFar, h.snap().view.question?.id], ["JEE Main · Physics, Chemistry · 20 questions", "time"]);
  h = await keptThenTyped([...KEPT5, "15 min"], "jee main");
  eq([h.snap().soFar, h.snap().view.question?.id], ["JEE Main · Physics, Chemistry · 15 min", "count"], "six typed: the second is not kept (decision 82)");
});

// ── (fix 8) P-1: a kept message makes at most one AI call in a conversation — also after "Undo that" and a second tap ──
// Once a re-read of it made its call (whatever came back), every later re-read of the same text in this thread is read
// on the phone alone. Within one run nothing changes; a re-read that made no call is not remembered; closing the window
// in the middle of a turn takes it back whole (decision 46), this memory too; a new thread starts with none.
const ONCE = "physics ke 20 sawal kuch mast sa";
const MTS_TAP = [{ kind: "exam", category: MTS, name: "SSC MTS" }];
/** AI reading as echoReply reads (Physics, 20 questions); the student's messages left go down by one a call. */
const countingReply = () => {
  let left = 20;
  return (req) => ({ ...echoReply(req), left: --left });
};
/** No exam, AI reading on: these kept (nothing sent while kept). */
async function keptOn(kept, script = {}) {
  const h = harness({ category: null, script: { reply: countingReply(), ...script } });
  await h.s.open();
  for (const t of kept) await h.s.send(t);
  eq(h.log.calls.length, 0, "nothing sent while kept");
  return h;
}
const sentTexts = (h) => h.log.calls.map((c) => c.request.message);

await test("(fix 8, P-1) a: one kept, JEE Main tapped (its one call), Undo, JEE Main tapped again — calls 1, 1, 1: the second reply is the phone's own reading, and the messages left do not move", async () => {
  const h = await keptOn([ONCE]);
  await h.s.tap(JEE_TAP);
  eq([h.log.calls.length, h.snap().left, lines(h), h.snap().soFar], [1, 19, [], "JEE Main · Physics · 20 questions"], "its one call: AI reading read it");
  await h.s.undo();
  eq([h.log.calls.length, qText(h), h.snap().soFar], [1, C.askExam, null], "back to 'Which exam?'");
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 1, "never sent to Google again (decision 47)");
  eq(h.snap().left, 19, "none of the student's AI messages used");
  // The phone's own reading: Physics and 20 it reads; the words it leaves over are said, as on the phone alone.
  eq([lines(h), h.snap().soFar, qText(h)], [[C.notUnderstoodAll(["kuch mast sa"])], "JEE Main · Physics · 20 questions", C.askTime]);
});

for (const [label, named] of [["'jee main'", "jee main"], ["'jee main 15 min' (an exam named with more)", "jee main 15 min"]]) {
  await test(`(fix 8, P-1) b: the exam typed both times, ${label}: calls 1, 1, 1`, async () => {
    const h = await keptOn([ONCE]);
    await h.s.send(named);
    eq(h.log.calls.length, 1);
    await h.s.undo();
    eq([h.log.calls.length, qText(h)], [1, C.askExam]);
    await h.s.send(named);
    eq(h.log.calls.length, 1, "read on the phone alone the second time");
    eq(sentTexts(h), [M.tidy(ONCE).text]);
    eq(h.snap().left, 19);
  });
}

await test("(fix 8, P-1) c: two kept, SSC MTS tapped, Undo, JEE Main tapped — calls 2, 2, 2 (strict: also when the second tap is another exam)", async () => {
  const two = [ONCE, "20 sawal aur kuch mast sa"];
  const h = await keptOn(two);
  await h.s.tap(MTS_TAP);
  eq(h.log.calls.length, 2);
  await h.s.undo();
  eq([h.log.calls.length, qText(h)], [2, C.askExam]);
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 2, "read against JEE Main on the phone alone");
  eq(h.snap().exam, JEE_EXAM);
  eq(h.snap().soFar, "JEE Main · Physics · 20 questions");
});

await test("(fix 8, P-1) d: three Undo-and-tap rounds — still the first run's calls", async () => {
  const h = await keptOn([ONCE, "20 sawal aur kuch mast sa"]);
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 2);
  for (const [i, tap] of [JEE_TAP, MTS_TAP, JEE_TAP].entries()) {
    await h.s.undo();
    await h.s.tap(tap);
    eq(h.log.calls.length, 2, `round ${i + 1}`);
  }
  eq(h.snap().left, 18);
});

await test("(fix 8, P-1) e: SSC MTS settled, 'upsc prelims 50 questions kuch mast sa' kept (exam_missing), tap, Undo, tap — one call in all", async () => {
  const h = harness({ script: { reply: () => okReply({ intent: "build", questions: 50 }) } });
  await h.s.open();
  await h.s.send("upsc prelims 50 questions kuch mast sa");
  eq([lines(h), h.log.calls.length], [[C.endingExamMissing("UPSC")], 0]);
  await h.s.tap(MTS_TAP);
  eq(h.log.calls.length, 1);
  await h.s.undo();
  eq(qText(h), C.askExam);
  await h.s.tap(MTS_TAP);
  eq(h.log.calls.length, 1);
  eq([lines(h), h.snap().soFar], [[C.notUnderstoodAll(["prelims", "kuch mast sa"])], "SSC MTS · 50 questions"], "the phone's own reading");
});

await test("(fix 8, P-1) f: Hindi script — 'फिजिक्स के 20 सवाल कुछ मस्त सा' kept, tap, Undo, tap: one call in all", async () => {
  const h = await keptOn(["फिजिक्स के 20 सवाल कुछ मस्त सा"]);
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 1);
  await h.s.undo();
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 1);
  eq([lines(h), h.snap().soFar], [[C.notUnderstoodAll(["कुछ मस्त सा"])], "JEE Main · Physics · 20 questions"]);
});

await test("(fix 8, P-1) g: the same text kept twice with another message between — both copies sent in the first run (2 calls, as today: L-4), none after Undo + tap", async () => {
  const h = await keptOn([ONCE, "15 min", ONCE]);
  await h.s.tap(JEE_TAP);
  eq(sentTexts(h), [M.tidy(ONCE).text, M.tidy(ONCE).text], "within one run nothing changes: each kept copy its own call");
  await h.s.undo();
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 2, "none after the Undo");
  eq(h.snap().soFar, "JEE Main · Physics · 20 questions · 15 min");
});

await test("(fix 8, P-1) h: a first run that made no call (the day's limit held it back; then AI reading switched off at the tap), Undo, AI reading on, tap — the message gets its one call now", async () => {
  // The limit learnt between Send and the tap: held back, no call.
  let h = await keptOn([ONCE]);
  h.S.learnt = "daily_limit";
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 0, "held back: nothing sent");
  await h.s.undo();
  h.S.learnt = null;
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 1, "never sent before: its one call now");
  await h.s.undo();
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 1, "and only one");
  // Switched off by the tap (the status asked again on a new day): no call; on again the next day: its call.
  h = await keptOn([ONCE]);
  h.S.status = { ok: true, mode: "off", on_for_me: false, left: 0, stop: null };
  h.clock.t += DAY;
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 0, "off: nothing sent");
  await h.s.undo();
  h.S.status = STATUS_ON;
  h.clock.t += DAY;
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 1, "on again: its one call");
});

for (const code of ["ai_failed", "ai_busy"]) {
  await test(`(fix 8, P-1) i: the call failed (${code}) in the first run, Undo, tap — no second call`, async () => {
    const h = await keptOn([ONCE], { reply: () => ({ ok: false, code }) });
    await h.s.tap(JEE_TAP);
    eq(h.log.calls.length, 1, "the call was made");
    await h.s.undo();
    await h.s.tap(JEE_TAP);
    eq(h.log.calls.length, 1, "it reached Google once: never again");
    eq(h.snap().soFar, "JEE Main · Physics · 20 questions");
  });
}

await test("(fix 8, P-1) j: the window closed in the middle of the run (decision 46) — the turn is taken back whole, this memory too: the next tap sends the messages again; after that run, Undo + tap sends nothing", async () => {
  const gate = defer();
  let n = 0;
  const echo = countingReply();
  const h = await keptOn([ONCE, "20 sawal aur kuch mast sa", "40 min"], { reply: (req) => (++n === 2 ? gate.promise : echo(req)) });
  const tapped = h.s.tap(JEE_TAP);
  await tick(40);
  eq(h.log.calls.length, 2, "the first call answered, the second out");
  h.s.close();
  gate.resolve(okReply({ intent: "build", questions: 20 }));
  await tapped;
  await tick(40);
  h.S.reply = echo;
  await h.s.open();
  await h.s.tap(JEE_TAP);
  eq(sentTexts(h), [ONCE, "20 sawal aur kuch mast sa", ONCE, "20 sawal aur kuch mast sa"].map((t) => M.tidy(t).text), "the cancelled turn's calls do not count as sent: both sent again");
  eq(h.snap().view.summary, JEE_CARD());
  await h.s.undo();
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 4, "the run that stood is remembered");
});

await test("(fix 8, P-1) k: another account signs in — a new thread, an empty memory: the same text kept and tapped gets its one call", async () => {
  const h = await keptOn([ONCE]);
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 1);
  h.S.account = "user-b";
  await h.s.send(ONCE);
  eq([lines(h), h.snap().exam], [[C.endingExamUnsettled], null], "another account: the thread started again, the message kept");
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 2, "its one call in the new thread");
  await h.s.undo();
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 2);
});

// ── (fix 8 review) the sentences of P-1, P-2, P-3 and N-1 no test above held ──
await test("(fix 8 review, P-1) the same text kept again later in the thread, no Undo: SSC MTS settled, 'upsc prelims 50 questions kuch mast sa' kept, tapped (its one call), typed again (kept again), tapped — no second call, the phone's own reading", async () => {
  const h = harness({ script: { reply: () => okReply({ intent: "build", questions: 50 }) } });
  await h.s.open();
  const U = "upsc prelims 50 questions kuch mast sa";
  await h.s.send(U);
  eq([lines(h), h.log.calls.length], [[C.endingExamMissing("UPSC")], 0]);
  await h.s.tap(MTS_TAP);
  eq(h.log.calls.length, 1);
  await h.s.send(U);
  eq([lines(h), h.log.calls.length], [[C.endingExamMissing("UPSC")], 1], "kept again; nothing sent at Send");
  await h.s.tap(MTS_TAP);
  eq(sentTexts(h), [M.tidy(U).text], "sent once in this thread");
  eq([lines(h), h.snap().soFar], [[C.notUnderstoodAll(["prelims", "kuch mast sa"])], "SSC MTS · 50 questions"]);
});

await test("(fix 8 review, P-1) the text is compared as L-4 compares it (tidied): after Undo, a copy typed in other case and spacing, with a message between, is read on the phone alone", async () => {
  const h = await keptOn([ONCE]);
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 1);
  await h.s.undo();
  await h.s.send("15 min");
  await h.s.send("Physics  KE 20 sawal   kuch MAST sa");
  eq([lines(h), h.log.calls.length], [[C.endingExamUnsettled], 1], "kept, a copy of its own (a message between)");
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 1, "the same text once tidied: never sent again");
  eq(h.snap().soFar, "JEE Main · Physics · 20 questions · 15 min");
});

await test("(fix 8 review, P-1) whatever came back: an answer set aside (AI reading named an exam the library lacks) counts as sent — Undo + tap makes no second call", async () => {
  let n = 0;
  const h = harness({ category: null, script: { reply: (req) => (n++ === 0 ? okReply({ intent: "build", exam: "other" }) : echoReply(req)) } });
  await h.s.open();
  await h.s.send(ONCE);
  await h.s.tap(JEE_TAP);
  eq([h.log.calls.length, lines(h)], [1, [C.notUnderstoodAll(["kuch mast sa"])]], "set aside: the phone's own reading against JEE Main");
  await h.s.undo();
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 1);
  eq(h.snap().soFar, "JEE Main · Physics · 20 questions");
});

await test("(fix 8 review, P-1) a re-read that made no call because the message was typed under 'Nothing is sent to Google' is not remembered: a copy typed later under AI reading gets its one call", async () => {
  const h = harness({ category: null, script: { reply: echoReply, status: null } });
  await h.s.open();
  eq(h.snap().under, "phone");
  await h.s.send(ONCE);
  h.S.status = STATUS_ON;
  h.s.close();
  await h.s.open();
  eq(h.snap().under, "ai", "AI reading may read now");
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 0, "typed under 'Nothing is sent to Google': never sent");
  await h.s.undo();
  await h.s.send("15 min");
  await h.s.send(ONCE);
  await h.s.tap(JEE_TAP);
  eq(sentTexts(h), [M.tidy(ONCE).text], "the copy typed under AI reading: its one call");
});

await test("(fix 8 review, P-1) a re-read the phone read in full is not remembered: 'percentage ke 20 sawal' against SSC MTS (no call), Undo, JEE Main (no Percentage: its one call), Undo, JEE Main (none)", async () => {
  const h = await keptOn(["percentage ke 20 sawal"]);
  await h.s.tap(MTS_TAP);
  eq([h.log.calls.length, lines(h)], [0, [C.onlyFound(5, "Percentage")]], "SSC MTS: read in full on the phone");
  await h.s.undo();
  await h.s.tap(JEE_TAP);
  eq(sentTexts(h), ["percentage ke 20 sawal"], "JEE Main: words left over, its one call");
  await h.s.undo();
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 1);
});

await test("(fix 8 review, P-1) the phone's counts of the re-read on the phone alone are counted, as for any message the phone reads: after tap, Undo, tap, the close's note holds 'phone:not_understood'", async () => {
  const h = await keptOn([ONCE]);
  await h.s.tap(JEE_TAP);
  await h.s.undo();
  await h.s.tap(JEE_TAP);
  h.s.close();
  eq(h.log.notes, [["phone:not_understood"]]);
});

await test("(fix 8 review, P-2) five kept, then 'jee main 15 min kuch mast sa' with AI reading on: six readings, one call each, in the order typed", async () => {
  const kept = ["physics kuch mast sa", "20 sawal kuch mast sa", "chemistry bhi kuch mast sa", "exam mode kuch mast sa", "previous year ke kuch mast sa"];
  const h = await keptOn(kept);
  await h.s.send("jee main 15 min kuch mast sa");
  eq(sentTexts(h), [...kept, "jee main 15 min kuch mast sa"].map((t) => M.tidy(t).text));
  eq([h.snap().soFar, h.snap().left], ["JEE Main · Physics, Chemistry · 20 questions · 15 min", 14]);
});

await test("(fix 8 review, P-3) the split changed, the count did not: kept 'maths 500 sawal', 'maths se 60 aur reasoning se 40' — the 100-line shows, once", async () => {
  const { h, reply } = await runOver(["maths 500 sawal", "maths se 60 aur reasoning se 40"]);
  eq(reply.lines, [OVER_Q]);
  eq(h.snap().soFar, "SSC MTS · " + MATHS + ", Reasoning Ability and Problem Solving · 100 questions");
});

await test("(fix 8 review, N-1) a part still waiting stays: kept the distress message, 'physics kuch mast sa', '20' — nothing open after the run; 'haan' then asks 'Do you mean 20 questions or 20 min?' in view; 'questions' answers it", async () => {
  const kept = [SAD, "physics kuch mast sa", "20"];
  let { h, items } = await distressRun(kept);
  eq([items[2].view.lines, items[2].view.question], [[C.endingDistress], null]);
  eq(await openNow(h), null, "nothing open behind the distress reply");
  ({ h } = await distressRun(kept));
  await h.s.send("haan");
  const v = h.snap().view;
  eq([lines(h), v.question?.id, v.question?.text, v.summary, h.snap().soFar], [[C.notUnderstood(null), JEE_TYPE_LIKE], "unit", C.askUnit(20), null, JEE_PHYSICS]);
  await h.s.send("questions");
  eq(h.snap().soFar, "JEE Main · Physics · 20 questions", "answered once it is in view");
});

// ── (fix 8, P-7) what AI reading said a kept message is (distress, stress, off topic) is remembered with P-1's memory ──
// No second call, ever (P-1). But when the one call of a kept message came back as distress, stress or off topic, a later
// re-read of the same text that makes no call ends the same way, from memory: distress always, stress and off topic when
// the phone's own reading does not end. Nothing else is remembered; a turn taken back on close takes it back too.
const STRESSED = "dil baith raha hai yaar";
const AWAY = "cricket ka score batao yaar";
/** feelingsReply, with "dil baith" as stress and "cricket" as off topic; the student's messages left go down by one a call. */
const feelingsCounting = (base = feelingsReply) => {
  let left = 20;
  return (req) => {
    const r = /dil baith/.test(req.message) ? okReply({ intent: "stress" }) : /cricket/.test(req.message) ? okReply({ intent: "off_topic" }) : base(req);
    return r && r.ok ? { ...r, left: --left } : r;
  };
};
/** No exam, AI reading on: these kept, the exam tapped (their calls), a message that changes nothing (its reply shows the tap's Undo), Undo. */
async function tappedThenUndone(kept, { reply = feelingsCounting(), between = "haan", tap = JEE_TAP } = {}) {
  const h = harness({ category: null, script: { reply } });
  await h.s.open();
  for (const t of kept) await h.s.send(t);
  eq(h.log.calls.length, 0, "nothing sent while kept");
  const first = await watchReplies(h, () => h.s.tap(tap));
  const calls = h.log.calls.length;
  const left = h.snap().left;
  if (between) await h.s.send(between);
  await h.s.undo();
  eq(qText(h), C.askExam, "back to 'Which exam?'");
  return { h, calls, left, first: first.items.at(-1)?.view ?? null };
}
const distressOf = (v) => Object.fromEntries(Object.keys(DISTRESS_VIEW).map((k) => [k, v[k]]));
const FAILED_LINE = "The AI could not read this.";

await test("(fix 8, P-7) a: kept the distress message and 'physics 20 sawal kuch mast sa', JEE Main tapped (2 calls, the helpline), 'haan', Undo, JEE Main tapped again — the helpline reply alone again, from memory: no question, no 'Undo that'; still 2 calls; the messages left do not move", async () => {
  const { h, calls, left, first } = await tappedThenUndone([SAD, "physics 20 sawal kuch mast sa"]);
  eq([calls, left, distressOf(first)], [2, 18, DISTRESS_VIEW], "the first tap: the helpline");
  const { items, counts } = await watchReplies(h, () => h.s.tap(JEE_TAP));
  eq(items.map((x) => x.kind), ["tap", "opening", "reply"], JSON.stringify(items.map((x) => [x.kind, x.view?.lines])));
  eq(distressOf(items[2].view), DISTRESS_VIEW, "exactly the distress reply");
  assert.equal(h.snap().view, items[2].view, "the live view is that reply");
  neverVanish(counts);
  eq([h.log.calls.length, h.snap().left], [2, 18], "no second call (P-1)");
  eq(h.snap().soFar, "JEE Main · Physics · 20 questions", "what the other message set stays set");
});

await test("(fix 8, P-7) b: ONE kept distress message (no run): tap, 'haan', Undo, tap — the distress reply again; still 1 call", async () => {
  const { h, calls, first } = await tappedThenUndone([SAD]);
  eq([calls, distressOf(first)], [1, DISTRESS_VIEW]);
  const { items } = await watchReplies(h, () => h.s.tap(JEE_TAP));
  eq(items.map((x) => x.kind), ["tap", "opening", "reply"]);
  eq(distressOf(items[2].view), DISTRESS_VIEW);
  eq(h.log.calls.length, 1);
});

await test("(fix 8, P-7) c: the distress message LAST of two, and in the MIDDLE of five — the helpline again after Undo + tap; what the others set stays set; 'haan' after it answers nothing open (N-1 holds on the replayed reply)", async () => {
  let { h, calls } = await tappedThenUndone(["physics 20 sawal kuch mast sa", SAD]);
  eq(calls, 2);
  await h.s.tap(JEE_TAP);
  eq([distressOf(last(h).view), h.log.calls.length, h.snap().soFar], [DISTRESS_VIEW, 2, "JEE Main · Physics · 20 questions"]);
  const five = ["physics kuch mast sa", "20 sawal kuch mast sa", SAD, "exam mode", "practice mode"];
  ({ h, calls } = await tappedThenUndone(five, { between: "ok" }));
  eq(calls, 3);
  await h.s.tap(JEE_TAP);
  eq([distressOf(last(h).view), h.log.calls.length], [DISTRESS_VIEW, 3]);
  // On the phone alone (P-1's known cost) "physics kuch mast sa" is not read: the 20 questions stay set, Physics is not.
  eq(h.snap().soFar, "JEE Main · 20 questions");
  await h.s.send("haan");
  const v = h.snap().view;
  eq([lines(h), v.question?.id, v.summary, h.snap().soFar], [[C.notUnderstood(null), JEE_TYPE_LIKE], "topics", null, "JEE Main · 20 questions"], JSON.stringify(v));
});

await test("(fix 8, P-7) d: Undo, then ANOTHER exam tapped (SSC MTS) — the helpline again, no call", async () => {
  const { h } = await tappedThenUndone([SAD, "physics 20 sawal kuch mast sa"]);
  await h.s.tap(MTS_TAP);
  eq([distressOf(last(h).view), h.log.calls.length, h.snap().exam], [DISTRESS_VIEW, 2, MTS_EXAM]);
});

await test("(fix 8, P-7) d2: distress ALWAYS, even over an ending of the phone's own — SSC MTS settled, 'upsc prelims 50 questions kuch mast sa' and 'percentage ke sawal, mera naam bekaar' kept, SSC MTS tapped (Percentage read; 2 calls, the helpline), 'haan', Undo, JEE Main tapped (no Percentage there: the phone alone ends it as off topic) — the helpline, no call", async () => {
  const h = harness({ script: { reply: feelingsCounting() } });
  await h.s.open();
  await h.s.send("upsc prelims 50 questions kuch mast sa");
  await h.s.send("percentage ke sawal, mera naam bekaar");
  eq(h.log.calls.length, 0, "both kept");
  await h.s.tap(MTS_TAP);
  eq([distressOf(last(h).view), h.log.calls.length], [DISTRESS_VIEW, 2], "SSC MTS: the helpline");
  await h.s.send("haan");
  await h.s.undo();
  eq(qText(h), C.askExam);
  await h.s.tap(JEE_TAP);
  eq([distressOf(last(h).view), h.log.calls.length], [DISTRESS_VIEW, 2], JSON.stringify(last(h).view.lines));
});

await test("(fix 8, P-7) e: three Undo-and-tap rounds — the helpline each time; the calls never move", async () => {
  const { h } = await tappedThenUndone([SAD, "physics 20 sawal kuch mast sa"]);
  for (const [i, tap] of [JEE_TAP, MTS_TAP, JEE_TAP].entries()) {
    await h.s.tap(tap);
    eq([distressOf(last(h).view), h.log.calls.length], [DISTRESS_VIEW, 2], `round ${i + 1}`);
    await h.s.send("haan");
    await h.s.undo();
    eq(qText(h), C.askExam);
  }
  eq(h.snap().left, 18);
});

await test("(fix 8, P-7) f: stress — kept 'dil baith raha hai yaar' and 'physics 20 sawal kuch mast sa', tap, Undo, tap: the stress line and 'Make a short test on one subject' again, beside the phone's own line for the other message; still 2 calls", async () => {
  const { h, calls, first } = await tappedThenUndone([STRESSED, "physics 20 sawal kuch mast sa"], { between: null });
  eq([calls, first.lines, first.extras, first.question?.id], [2, [C.endingStress], [{ kind: "short_test" }], "time"], "the first tap");
  await h.s.tap(JEE_TAP);
  const v = last(h).view;
  eq([v.lines, v.extras, v.question?.id], [[C.endingStress, C.notUnderstoodAll(["kuch mast sa"])], [{ kind: "short_test" }], "time"], JSON.stringify(v));
  eq([h.log.calls.length, h.snap().soFar], [2, "JEE Main · Physics · 20 questions"]);
});

await test("(fix 8, P-7) g: off topic — kept 'cricket ka score batao yaar' (with 'physics 20 sawal kuch mast sa'; and alone), tap, Undo, tap: the off-topic line again; no call", async () => {
  let { h, calls, first } = await tappedThenUndone([AWAY, "physics 20 sawal kuch mast sa"], { between: null });
  eq([calls, first.lines.length], [2, 1], "the first tap: one line");
  assert.ok(first.lines[0].startsWith("This only makes tests."), first.lines[0]);
  await h.s.tap(JEE_TAP);
  eq([last(h).view.lines, h.log.calls.length], [[first.lines[0], C.notUnderstoodAll(["kuch mast sa"])], 2]);
  ({ h, calls, first } = await tappedThenUndone([AWAY]));
  eq([calls, first.ending], [1, "off_topic"]);
  await h.s.tap(JEE_TAP);
  eq([last(h).view.lines, last(h).view.ending, h.log.calls.length], [first.lines, "off_topic", 1]);
});

await test("(fix 8, P-7) h: the call of the first run FAILED (ai_failed) for the distress message — nothing remembered but the text: Undo + tap reads it on the phone alone, no helpline, no call", async () => {
  let n = 0;
  const { h, calls, first } = await tappedThenUndone([SAD], { reply: feelingsCounting((req) => (n++ === 0 ? { ok: false, code: "ai_failed" } : feelingsReply(req))), between: null });
  eq(calls, 1);
  assert.ok(first.lines[0].startsWith(FAILED_LINE), JSON.stringify(first.lines));
  await h.s.tap(JEE_TAP);
  eq([last(h).view.lines, last(h).view.ending, h.log.calls.length], [[C.notUnderstoodAll(["sab bekaar lagta", "kuch mast sa"])], null, 1]);
});

await test("(fix 8, P-7) h2: a copy later in the SAME run whose own call failed keeps the phone's reading and its failure line (not replayed); after Undo + tap both copies end as stress from memory", async () => {
  let n = 0;
  const reply = feelingsCounting((req) => feelingsReply(req));
  const { h, calls, first } = await tappedThenUndone([STRESSED, "15 min", STRESSED], {
    reply: (req) => (/dil baith/.test(req.message) && n++ === 1 ? { ok: false, code: "ai_failed" } : reply(req)),
    between: null,
  });
  eq(calls, 2, "each copy its own call (P-1: within one run nothing changes)");
  assert.ok(first.lines.includes(C.endingStress), JSON.stringify(first.lines));
  assert.ok(first.lines.some((l) => l.startsWith(FAILED_LINE)), `the second copy's failure is said: ${JSON.stringify(first.lines)}`);
  await h.s.tap(JEE_TAP);
  const v = last(h).view;
  eq([v.lines, v.extras, h.log.calls.length], [[C.endingStress], [{ kind: "short_test" }], 2], JSON.stringify(v));
  // The same when the second copy's call came back and was set aside (AI reading named an exam the library lacks):
  // its own call was made, so it is the phone's own reading of it, not the remembered stress.
  let m = 0;
  const again = await tappedThenUndone([STRESSED, "15 min", STRESSED], {
    reply: (req) => (/dil baith/.test(req.message) && m++ === 1 ? okReply({ intent: "build", exam: "other" }) : reply(req)),
    between: null,
  });
  eq(again.calls, 2);
  eq(again.first.lines, [C.endingStress, C.notUnderstoodAll(["dil baith raha"])], "set aside: the phone's own reading of the second copy");
});

await test("(fix 8, P-7) i: decision 46 — the window closed in the middle of the run that made the call: the ending is taken back with the turn; the next tap sends it again and the helpline comes from that reply; had that reply been another, Undo + tap gives no helpline", async () => {
  for (const later of ["distress", "build"]) {
    const gate = defer();
    let n = 0;
    const base = feelingsCounting();
    const h = harness({ category: null, script: { reply: (req) => (++n === 2 ? gate.promise : base(req)) } });
    await h.s.open();
    for (const t of [SAD, "physics 20 sawal kuch mast sa"]) await h.s.send(t);
    const tapped = h.s.tap(JEE_TAP);
    await tick(40);
    eq(h.log.calls.length, 2, "the distress message answered, the second out");
    h.s.close();
    gate.resolve(okReply({ intent: "build", questions: 20 }));
    await tapped;
    await tick(40);
    h.S.reply = later === "distress" ? base : (req) => (/bekaar/.test(req.message) ? okReply({ intent: "build", questions: 20 }) : base(req));
    await h.s.open();
    await h.s.tap(JEE_TAP);
    eq(h.log.calls.length, 4, `${later}: the cancelled turn's calls do not count as sent`);
    if (later === "distress") {
      eq(distressOf(last(h).view), DISTRESS_VIEW, "the helpline, from the reply");
      continue;
    }
    assert.notEqual(last(h).view.ending, "distress");
    await h.s.undo();
    await h.s.tap(JEE_TAP);
    eq(h.log.calls.length, 4);
    assert.ok(!last(h).view.lines.includes(C.endingDistress), `no helpline: ${JSON.stringify(last(h).view.lines)}`);
    eq(last(h).view.ending, null, "no ending remembered from the turn taken back");
  }
});

await test("(fix 8, P-7) j: two copies of the text with another message between, two different replies — the more careful one is kept: after Undo + tap both copies end as distress", async () => {
  for (const [one, two] of [["distress", "build"], ["distress", "stress"], ["stress", "distress"]]) {
    let n = 0;
    const base = feelingsCounting();
    const pick = (intent) => (intent === "build" ? okReply({ intent: "build", questions: 20 }) : okReply({ intent }));
    const { h, calls } = await tappedThenUndone([SAD, "15 min", SAD], {
      reply: (req) => (/bekaar/.test(req.message) ? pick(n++ === 0 ? one : two) : base(req)),
    });
    eq(calls, 2, `${one}, ${two}: each copy its own call`);
    await h.s.tap(JEE_TAP);
    eq([distressOf(last(h).view), h.log.calls.length], [DISTRESS_VIEW, 2], `${one}, ${two}`);
  }
});

await test("(fix 8, P-7) k: the replayed distress reply is counted as the phone's own ending — the close's note holds 'phone:distress' once", async () => {
  const { h } = await tappedThenUndone([SAD, "physics 20 sawal kuch mast sa"]);
  await h.s.tap(JEE_TAP);
  eq(distressOf(last(h).view), DISTRESS_VIEW);
  h.s.close();
  eq(tallyOf(h).filter((k) => k === "phone:distress").length, 1, JSON.stringify(h.log.notes));
});

await test("(fix 8, P-7) l: another account signs in — a new thread, no ending remembered: the distress message kept there under 'Nothing is sent to Google' (so no call) is the phone's own reading", async () => {
  const h = harness({ category: null, script: { reply: feelingsCounting() } });
  await h.s.open();
  await h.s.send(SAD);
  await h.s.tap(JEE_TAP);
  eq([distressOf(last(h).view), h.log.calls.length], [DISTRESS_VIEW, 1], "the first account: the helpline from its call");
  h.s.close();
  h.S.account = "user-b";
  h.S.status = null;
  await h.s.open();
  eq([h.snap().exam, h.snap().under], [null, "phone"], "a new thread; the line says nothing is sent");
  await h.s.send(SAD);
  eq(lines(h), [C.endingExamUnsettled], "kept");
  h.S.status = STATUS_ON;
  h.s.close();
  await h.s.open();
  eq(h.snap().under, "ai");
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 1, "typed under the phone line: never sent");
  eq([last(h).view.lines, last(h).view.ending], [[C.notUnderstoodAll(["sab bekaar lagta", "kuch mast sa"])], null]);
});

// ── (fix 8, P-9) a re-read the server refused before it reached Google is not "sent": its one call is still owed ──
// A refusal with daily_limit, site_limit, off, test_limit or signed_out is made by the edge function before anything goes
// to Google: the text is not remembered by THAT call (an entry an earlier call of the run made stays, with its ending).
// Every other reply (a reading, set aside, ai_busy, ai_failed, bad_request, a reply of no shape, a throw) is remembered.
/** The next day: the status says AI reading may read (20 left), and AI reading reads as echoReply does. */
const nextDayOn = (h, reply = countingReply()) => {
  h.S.reply = reply;
  h.S.status = STATUS_ON;
  h.clock.t += DAY;
};
const REFUSED = (code) => () => ({ ok: false, code, left: 0, stop: code === "daily_limit" || code === "site_limit" ? code : null });

// test_limit is not among them: it ends the conversation for the day (talk takes no tap after it, Undo or not).
for (const code of ["daily_limit", "site_limit", "off"]) {
  await test(`(fix 8, P-9) a: the server refused the re-read's call (${code}) before it reached Google — the next day, Undo + tap makes the message's one call and AI reading's reading is applied; after that, Undo + tap makes no third`, async () => {
    const h = await keptOn([ONCE], { reply: REFUSED(code) });
    await h.s.tap(JEE_TAP);
    eq(h.log.calls.length, 1, "the call was made; the server refused it");
    await h.s.undo();
    eq(qText(h), C.askExam);
    nextDayOn(h);
    await h.s.tap(JEE_TAP);
    eq(h.log.calls.length, 2, "it never reached Google: its one call now");
    eq(sentTexts(h), [M.tidy(ONCE).text, M.tidy(ONCE).text]);
    eq([lines(h), h.snap().soFar, h.snap().left], [[], "JEE Main · Physics · 20 questions", 19], "AI reading read it: nothing left over");
    await h.s.undo();
    await h.s.tap(JEE_TAP);
    eq(h.log.calls.length, 2, "that call reached Google: remembered now (P-1)");
    eq([lines(h), h.snap().left], [[C.notUnderstoodAll(["kuch mast sa"])], 19], "the phone's own reading");
  });
}

for (const [label, back] of [
  ["the status answers on the next open", async (h) => {
    h.s.close();
    await h.s.open();
  }],
  ["signed out, then in again with the same account", async (h) => {
    h.s.close();
    h.S.account = null;
    await h.s.open();
    eq(h.snap().under, "phone");
    h.s.close();
    h.S.account = "user-a";
    await h.s.open();
  }],
]) {
  await test(`(fix 8, P-9) b: signed_out — the call refused; the sign-in works again (${label}): the same thread, Undo + tap makes the message's one call`, async () => {
    const h = await keptOn([ONCE], { reply: () => ({ ok: false, code: "signed_out" }) });
    await h.s.tap(JEE_TAP);
    eq([h.log.calls.length, h.snap().under], [1, "phone"], "refused: signed out");
    h.S.reply = countingReply();
    await back(h);
    eq([h.snap().under, h.snap().exam], ["ai", JEE_EXAM], "the same account: the thread is kept, AI reading may read");
    await h.s.undo();
    eq(qText(h), C.askExam);
    await h.s.tap(JEE_TAP);
    eq(h.log.calls.length, 2, "it never reached Google: its one call now");
    eq([lines(h), h.snap().soFar, h.snap().left], [[], "JEE Main · Physics · 20 questions", 19]);
    await h.s.undo();
    await h.s.tap(JEE_TAP);
    eq(h.log.calls.length, 2, "remembered now");
  });
}

await test("(fix 8, P-9) c: still remembered as sent, as P-1 built it — ai_failed, ai_busy, bad_request, a reply of no shape, a call that threw, an answer set aside: the next day, with AI reading on, Undo + tap makes no second call", async () => {
  const cases = [
    ["ai_failed", () => ({ ok: false, code: "ai_failed", left: 19, stop: null })],
    ["ai_busy", () => ({ ok: false, code: "ai_busy" })],
    ["bad_request", () => ({ ok: false, code: "bad_request" })],
    ["no shape", () => ({ ok: false, code: "no_such_code" })],
    ["a throw", () => {
      throw new Error("network");
    }],
    ["set aside", () => okReply({ intent: "build", exam: "other" })],
  ];
  for (const [label, reply] of cases) {
    const h = await keptOn([ONCE], { reply });
    await h.s.tap(JEE_TAP);
    eq(h.log.calls.length, 1, `${label}: the call was made`);
    await h.s.undo();
    nextDayOn(h);
    await h.s.tap(JEE_TAP);
    eq(h.log.calls.length, 1, `${label}: it may have reached Google — never again`);
    eq([lines(h), h.snap().soFar], [[C.notUnderstoodAll(["kuch mast sa"])], "JEE Main · Physics · 20 questions"], `${label}: the phone's own reading`);
  }
});

await test("(fix 8, P-9) d: two copies of one text in one run, the first answered (a reading; distress), the second refused by the day's limit met in between — the first copy's entry stays: the next day, Undo + tap makes no call; a remembered distress is replayed", async () => {
  for (const [text, first] of [[ONCE, (req) => echoReply(req)], [SAD, () => okReply({ intent: "distress" })]]) {
    let n = 0;
    const h = await keptOn([text, "15 min", text], { reply: (req) => (n++ === 0 ? first(req) : REFUSED("daily_limit")()) });
    await h.s.tap(JEE_TAP);
    eq(sentTexts(h), [M.tidy(text).text, M.tidy(text).text], "each copy its own call in the run (P-1)");
    await h.s.undo();
    eq(qText(h), C.askExam);
    nextDayOn(h, feelingsCounting());
    await h.s.tap(JEE_TAP);
    eq(h.log.calls.length, 2, `${text}: the first copy's call reached Google; the refusal of the second takes nothing away`);
    if (text === SAD) eq(distressOf(last(h).view), DISTRESS_VIEW, "the first copy's ending (P-7), from memory");
    else eq(h.snap().soFar, "JEE Main · Physics · 20 questions · 15 min");
  }
});

await test("(fix 8, P-9) e: decision 46 with a refused call — the window closed in the middle of the run (the refused call answered, or the call out and refused after the close): the turn is taken back whole; opened, tapped: sent again", async () => {
  // The first call refused (off, as the function's first doors answer it: no left, no stop), the second out when the
  // window closes.
  let gate = defer();
  let n = 0;
  let h = await keptOn([ONCE, "20 sawal aur kuch mast sa"], { reply: () => (++n === 1 ? { ok: false, code: "off" } : gate.promise) });
  let tapped = h.s.tap(JEE_TAP);
  await tick(40);
  eq(h.log.calls.length, 2, "the first refused, the second out");
  h.s.close();
  gate.resolve(okReply({ intent: "build", questions: 20 }));
  await tapped;
  await tick(40);
  h.S.reply = countingReply();
  await h.s.open();
  await h.s.tap(JEE_TAP);
  eq(sentTexts(h), [ONCE, "20 sawal aur kuch mast sa", ONCE, "20 sawal aur kuch mast sa"].map((t) => M.tidy(t).text), "both sent again");
  await h.s.undo();
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 4, "the run that stood is remembered");
  // The refused call itself out when the window closes: its late refusal changes nothing; sent again.
  gate = defer();
  h = await keptOn([ONCE], { reply: () => gate.promise });
  tapped = h.s.tap(JEE_TAP);
  await tick(40);
  eq(h.log.calls.length, 1);
  h.s.close();
  gate.resolve(REFUSED("daily_limit")());
  await tapped;
  await tick(40);
  h.S.reply = countingReply();
  await h.s.open();
  await h.s.tap(JEE_TAP);
  eq([h.log.calls.length, h.snap().soFar], [2, "JEE Main · Physics · 20 questions"], "sent again");
  await h.s.undo();
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 2);
});

// ── (fix 8 review 3) the sentences of P-7 and P-9 no test held yet ──
await test("(fix 8 review 3, P-7) m: a copy later in the SAME run HELD BACK by the day's limit (met by the first copy's call) keeps the phone's reading and the limit line — not replayed; the next day, Undo + tap: both copies end as stress from memory, no call", async () => {
  let n = 0;
  const h = await keptOn([STRESSED, "15 min", STRESSED], { reply: (req) => (n++ === 0 ? okReply({ intent: "stress" }, 0, "daily_limit") : echoReply(req)) });
  await h.s.tap(JEE_TAP);
  let v = last(h).view;
  eq(h.log.calls.length, 1, "the second copy held back: no call");
  eq(v.lines[0], C.endingStress, JSON.stringify(v.lines));
  assert.ok(v.lines.some((l) => l.startsWith("You have sent 20 messages to the AI today")), `the limit line: ${JSON.stringify(v.lines)}`);
  assert.ok(v.lines.includes(C.notUnderstoodAll(["dil baith raha"])), `the phone's own reading of the held-back copy: ${JSON.stringify(v.lines)}`);
  await h.s.undo();
  eq(qText(h), C.askExam);
  nextDayOn(h);
  await h.s.tap(JEE_TAP);
  v = last(h).view;
  eq([v.lines, v.extras, h.log.calls.length, h.snap().soFar], [[C.endingStress], [{ kind: "short_test" }], 1, "JEE Main · 15 min"], JSON.stringify(v));
});

await test("(fix 8 review 3, P-7) n: a remembered STRESS under an ending of the phone's own — the phone's ending stands (SSC MTS: AI reading said stress; JEE Main after Undo: the phone alone ends it as off topic) and is counted as the phone's", async () => {
  const text = "percentage ke sawal, mera naam dil baith";
  const h = harness({ script: { reply: feelingsCounting() } });
  await h.s.open();
  await h.s.send("upsc prelims 50 questions kuch mast sa");
  await h.s.send(text);
  await h.s.tap(MTS_TAP);
  eq([h.log.calls.length, last(h).view.ending], [2, "stress"], JSON.stringify(last(h).view.lines));
  assert.ok(last(h).view.lines.includes(C.endingStress));
  await h.s.undo();
  eq(qText(h), C.askExam);
  await h.s.tap(JEE_TAP);
  const v = last(h).view;
  eq([h.log.calls.length, v.ending], [2, "off_topic"], JSON.stringify(v.lines));
  assert.ok(!v.lines.includes(C.endingStress) && v.extras.every((o) => o.kind !== "short_test"), `no stress line: ${JSON.stringify(v)}`);
  assert.ok(v.lines.at(-1).startsWith("This only makes tests."), JSON.stringify(v.lines));
  h.s.close();
  const tally = tallyOf(h);
  eq([tally.filter((k) => k === "phone:off_topic").length, tally.filter((k) => k === "phone:stress").length], [1, 0], JSON.stringify(h.log.notes));
});

await test("(fix 8 review 3, P-7) o: the message that names the exam with more ('jee main dil baith raha hai yaar', AI reading: stress), retyped after Undo — read on the phone (P-1), its stress replayed with the exam it names settled; counted phone:stress", async () => {
  const h = harness({ category: null, script: { reply: feelingsCounting() } });
  await h.s.open();
  await h.s.send("physics 20 sawal kuch mast sa");
  await h.s.send("jee main dil baith raha hai yaar");
  eq([h.log.calls.length, lines(h), h.snap().soFar], [2, [C.endingStress], "JEE Main · Physics · 20 questions"]);
  await h.s.undo();
  eq([qText(h), h.snap().exam], [C.askExam, null]);
  await h.s.send("jee main dil baith raha hai yaar");
  const v = last(h).view;
  eq([h.log.calls.length, v.lines, v.extras, v.ending], [2, [C.notUnderstoodAll(["kuch mast sa"]), C.endingStress], [{ kind: "short_test" }], "stress"], JSON.stringify(v));
  eq([h.snap().exam, h.snap().soFar], [JEE_EXAM, "JEE Main · Physics · 20 questions"]);
  h.s.close();
  eq(tallyOf(h).filter((k) => k === "phone:stress").length, 1, JSON.stringify(h.log.notes));
});

await test("(fix 8 review 3, P-7) p: a replayed stress, and a replayed off topic, are counted as the phone's own ending — phone:stress / phone:off_topic once (the first tap's AI ending is not a phone count)", async () => {
  for (const [text, key, line] of [[STRESSED, "phone:stress", C.endingStress], [AWAY, "phone:off_topic", null]]) {
    const { h } = await tappedThenUndone([text], { between: null });
    await h.s.tap(JEE_TAP);
    eq(h.log.calls.length, 1);
    if (line) eq(lines(h), [line]);
    else assert.ok(lines(h)[0].startsWith("This only makes tests."), JSON.stringify(lines(h)));
    h.s.close();
    eq(tallyOf(h).filter((k) => k === key).length, 1, `${key}: ${JSON.stringify(h.log.notes)}`);
  }
});

await test("(fix 8 review 3, P-7) q: an ending AI reading gave at SEND (not a re-read) is not remembered — the same text kept later under 'Nothing is sent to Google' and read again with no call: the phone's own reading, no helpline", async () => {
  const h = harness({ category: null, script: { reply: feelingsCounting() } });
  await h.s.open();
  await h.s.send("physics kuch mast sa");
  await h.s.tap(JEE_TAP);
  await h.s.send(SAD);
  eq([h.log.calls.length, lines(h)], [2, [C.endingDistress]], "AI reading read it at Send: the helpline");
  await h.s.undo();
  eq(qText(h), C.askExam, "the tap taken back");
  h.S.status = { ...STATUS_ON, on_for_me: false };
  h.s.close();
  await h.s.open();
  eq(h.snap().under, "phone");
  await h.s.send(SAD);
  eq(lines(h), [C.endingExamUnsettled], "kept, under the phone line");
  h.S.status = STATUS_ON;
  h.s.close();
  await h.s.open();
  await h.s.tap(JEE_TAP);
  const v = last(h).view;
  eq([h.log.calls.length, v.ending, v.lines.at(-1)], [2, null, C.notUnderstoodAll(["sab bekaar lagta", "kuch mast sa"])], JSON.stringify(v));
});

await test("(fix 8 review 3, P-7) r: never replayed at Send (not a re-read) — after the helpline from a re-read's call, the distress text typed again at Send with no call (AI reading off for the student; signed out): the phone's own reading", async () => {
  for (const [label, away] of [
    ["AI reading off", (h) => {
      h.S.status = { ...STATUS_ON, on_for_me: false };
    }],
    ["signed out (no call, nothing held back)", (h) => {
      h.S.account = null;
    }],
  ]) {
    const h = harness({ category: null, script: { reply: feelingsCounting() } });
    await h.s.open();
    await h.s.send(SAD);
    await h.s.send("physics 20 sawal kuch mast sa");
    await h.s.tap(JEE_TAP);
    eq([distressOf(last(h).view), h.log.calls.length], [DISTRESS_VIEW, 2]);
    h.s.close();
    away(h);
    await h.s.open();
    eq([h.snap().under, h.snap().exam], ["phone", JEE_EXAM], `${label}: the same thread, nothing sent`);
    await h.s.send(SAD);
    eq([lines(h), last(h).view.ending, h.log.calls.length], [[C.notUnderstoodAll(["sab bekaar lagta", "kuch mast sa"])], null, 2], label);
  }
});

await test("(fix 8 review 3, P-7) s: a REPLAYED distress in a run cut short by a failed load, then read on — the helpline, then the trouble line; nothing open at the end of the run (N-1 holds on the replay)", async () => {
  let failOnce = false;
  const tree = (scope) => {
    const filtered = scope.paper_types || scope.years || scope.answer_types || scope.history !== "any";
    if (filtered && failOnce) {
      failOnce = false;
      return null;
    }
    return filtered ? treeOf(scope.categories[0], { per: 2, filtered: true }) : TREES[scope.categories[0]];
  };
  const h = harness({ category: null, script: { reply: feelingsCounting(), tree } });
  await h.s.open();
  for (const t of [SAD, "physics kuch mast sa", "sirf pyq kuch mast sa", "exam mode"]) await h.s.send(t);
  await h.s.tap(JEE_TAP);
  eq([distressOf(last(h).view), h.log.calls.length], [DISTRESS_VIEW, 3]);
  await h.s.send("haan");
  await h.s.undo();
  eq(qText(h), C.askExam);
  failOnce = true;
  const filteredBefore = h.log.trees.filter((s) => s.paper_types).length;
  const { items } = await watchReplies(h, () => h.s.tap(JEE_TAP));
  eq(items.map((x) => x.kind), ["tap", "opening", "reply", "trouble"], JSON.stringify(items.map((x) => [x.kind, x.view?.lines])));
  eq(distressOf(items[2].view), DISTRESS_VIEW);
  eq(h.log.trees.filter((s) => s.paper_types).length - filteredBefore, 2, "the filtered counts asked for again after the failure: read on");
  eq(h.log.calls.length, 3, "no call (P-1)");
  eq(await openNow(h), null, "no question open at the end of the run");
});

await test("(fix 8 review 3, P-9) f: the orders — refused (daily_limit), Undo, the same day's tap held back by what the phone learnt (no call, not remembered), Undo, the next day's tap: its one call, Undo, tap: none; refused ('off', bare) for the first copy and answered for the second in one run: remembered by the second", async () => {
  let h = await keptOn([ONCE], { reply: REFUSED("daily_limit") });
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 1);
  await h.s.undo();
  await h.s.tap(JEE_TAP);
  eq([h.log.calls.length, h.snap().under], [1, "phone"], "the same day: held back, no call");
  await h.s.undo();
  nextDayOn(h);
  await h.s.tap(JEE_TAP);
  eq([h.log.calls.length, lines(h), h.snap().left], [2, [], 19], "the next day: its one call");
  await h.s.undo();
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 2, "remembered now");
  let n = 0;
  h = await keptOn([ONCE, "15 min", ONCE], { reply: (req) => (n++ === 0 ? { ok: false, code: "off" } : echoReply(req)) });
  await h.s.tap(JEE_TAP);
  eq(sentTexts(h), [M.tidy(ONCE).text, M.tidy(ONCE).text], "the second copy makes its call (P-1: within one run)");
  await h.s.undo();
  await h.s.tap(JEE_TAP);
  eq(h.log.calls.length, 2, "the second copy's call reached Google: remembered");
});

// ── (fix 8 S-1) the day's test limit met in a chat closes the thread: no "Undo that" under its line, and an undo sent
// all the same changes nothing — talk refuses it, and the session takes nothing back, adds nothing to the thread, emits
// nothing (the snapshot is the very same object) and calls nothing. Its memories (P-1, P-7, P-9) and the pending record
// live only inside a turn: a turn that never starts cannot touch them. ──
await test("(fix 8 S-1) d: two kept, JEE Main tapped, the server refuses test_limit — no 'Undo that'; the session's undo changes nothing; 'Which exam?' does not come back; a tap, Skip, See do nothing; no further call", async () => {
  const h = await keptOn([ONCE, "15 min"], { reply: () => ({ ok: false, code: "test_limit" }) });
  await h.s.tap(JEE_TAP);
  const calls = h.log.calls.length;
  eq([calls, sentTexts(h)[0]], [1, M.tidy(ONCE).text], "the call was made; the server refused it");
  eq(lines(h), [C.failTestLimit], "the test-limit line, said once");
  const v = h.snap().view;
  eq([v.undo, v.question, v.canSend, v.summary, v.skip, v.extras], [false, null, false, null, false, []], "no 'Undo that', nothing asked, nothing to send");
  const before = h.snap();
  const outside = () => JSON.stringify([h.log.calls.length, h.log.trees, h.log.exams, h.log.notes, h.log.handoffs, h.log.order]);
  const was = outside();
  await h.s.undo();
  assert.equal(h.snap(), before, "the session's undo changes nothing: the same snapshot, nothing emitted");
  eq(outside(), was, "nothing asked for, told to the hub, noted or called");
  assert.notEqual(qText(h), C.askExam, "'Which exam?' does not come back");
  await h.s.tap(JEE_TAP);
  await h.s.skip();
  await h.s.see();
  await h.s.send("physics 20 sawal");
  eq([h.snap().view, h.snap().exam, h.snap().soFar], [before.view, before.exam, before.soFar], "the view, the exam and the test so far are as they were");
  eq([h.log.calls.length, h.log.handoffs], [calls, 0], "no further call, nothing handed off");
  eq(h.snap().thread.filter((x) => x.kind === "reply").length, before.thread.filter((x) => x.kind === "reply").length, "no reply added");
});

await test("(fix 8 S-1) e: a run's one reply that meets the test limit offers no answer an earlier reading of the run gave ('Make a short test on one subject', 'Use Practice mode'); its lines are as before", async () => {
  for (const [first, firstLine, want] of [
    ["dil baith raha hai yaar", C.endingStress, "short_test"],
    ["physics ke 20 sawal explanation ke saath kuch mast sa", C.cannotDo.explanations, "practice_mode"],
  ]) {
    let n = 0;
    const h = await keptOn([first, "maths 15 sawal aur kuch mast sa"], {
      reply: (req) => (n++ === 0 ? (want === "short_test" ? okReply({ intent: "stress" }) : echoReply(req)) : { ok: false, code: "test_limit" }),
    });
    await h.s.tap(JEE_TAP);
    eq(h.log.calls.length, 2, `${want}: both kept messages made their call`);
    eq(lines(h), [firstLine, C.failTestLimit], `${want}: the lines as before`);
    eq([last(h).view.extras, h.snap().view.extras, h.snap().view.undo, h.snap().canSend], [[], [], false, false], `${want}: nothing offered under the test-limit line`);
  }
});

// ═══ [15] the real io over the PGlite world ═════════════════════════════════
if (WORLD) {
  section("[15] askLiveIo over the PGlite world: the real status, note, edge function and 'stop for today'");
  const { createWorld, fnJson } = await import("./helpers/customTestsWorld.mjs");
  const world = await createWorld({ ask: { mode: "testers", per_student: 2, per_day: 500 }, askTesters: ["studentA"] });
  if (!world) {
    await test("PGlite is installed (npm i --no-save @electric-sql/pglite)", () => assert.fail("PGlite missing"));
  } else {
    const A = world.supabase("studentA");
    globalThis.__ctSupabase = A;
    const bank = await world.call("studentA", "custom_test_bank", {});
    const mts = M.askExamsOf(bank).find((e) => e.name === "SSC MTS");
    const STATUS = { off: 403, not_tester: 403, test_limit: 403, daily_limit: 429, site_limit: 429 };
    const seen = [];
    world.functions.handle("custom-test-ask", async ({ body, token }) => {
      seen.push(body);
      const c = world.clientForToken(token);
      const { data: b, error } = await c.rpc("ct_ask_begin");
      if (error) return fnJson({ ok: false, code: error.code === "28000" ? "signed_out" : "ai_failed" }, error.code === "28000" ? 401 : 502);
      if (!b.ok) {
        const code = b.reason === "not_tester" ? "off" : b.reason;
        return fnJson({ ok: false, code }, STATUS[b.reason]);
      }
      return fnJson({ ok: true, parse: { intent: "build" }, left: b.left, stop: b.stop });
    });
    const liveSession = (user) => {
      globalThis.__ctSupabase = world.supabase(user);
      const log = { exams: [], handoffs: 0 };
      const io = M.askLiveIo({ tree: (scope) => world.call(user, "custom_test_tree", { p_scope: scope }), account: () => world.users?.[user]?.id ?? user, storage: memStorage() });
      const s = M.createAskSession({ bank, limits: bank.limits, category: mts.category, perStudent: 2, io, onExam: (c) => log.exams.push(c), onHandoff: () => log.handoffs++, onLogin: () => {} });
      return { s, io, log };
    };

    await test("a tester: ct_ask_status says yes (the line: AI may read), two messages go to the function, the second's stop holds the third on the phone", async () => {
      M.forgetAskStop();
      const { s } = liveSession("studentA");
      await s.open();
      eq([s.getSnapshot().under, s.getSnapshot().left], ["ai", 2]);
      await s.send("kuch mast sa chahiye");
      eq(seen.length, 1);
      eq(seen[0].exam, "SSC MTS");
      eq(s.getSnapshot().left, 1);
      await s.send("aur kuch mast sa");
      eq([seen.length, s.getSnapshot().left, s.getSnapshot().under], [2, 0, "phone"]);
      eq(M.askStopToday(), "daily_limit", "service.ts remembers the stop");
      await s.send("aur bhi kuch mast sa");
      eq(seen.length, 2, "the third stays on the phone");
      assert.ok(s.getSnapshot().thread.at(-1).view.lines.some((l) => l.startsWith("You have sent 2 messages to the AI today")));
      s.close();
      await tick(30);
      const usage = await world.sql("select calls, notes from public.ct_ask_usage");
      eq(usage.map((r) => [r.calls, r.notes]), [[2, 1]], "two calls counted by ct_ask_begin, one note");
      const tally = await world.sql("select key, n from public.ct_ask_tally where key like 'phone:%' order by key");
      eq(tally.map((r) => [r.key, Number(r.n)]), [["phone:held_back", 1], ["phone:not_understood", 1]]);
    });

    await test("not a tester: ct_ask_status says no — the phone line, no invoke at all", async () => {
      M.forgetAskStop();
      const before = seen.length;
      const { s } = liveSession("studentB");
      await s.open();
      eq(s.getSnapshot().under, "phone");
      await s.send("kuch mast sa chahiye");
      eq(seen.length, before);
      s.close();
    });

    await test("switched off mid-window: the function refuses with 'off', service.ts remembers it, no further invoke", async () => {
      M.forgetAskStop();
      await world.setAsk({ mode: "on", per_student: 50 });
      await world.sql("delete from public.ct_ask_usage");
      const { s } = liveSession("studentB");
      await s.open();
      eq(s.getSnapshot().under, "ai");
      await world.setAsk({ mode: "off" });
      const before = seen.length;
      await s.send("kuch mast sa chahiye");
      eq(seen.length, before + 1);
      eq([M.askStopToday(), s.getSnapshot().under], ["off", "phone"]);
      await s.send("aur kuch mast sa");
      eq(seen.length, before + 1);
      s.close();
    });

    await test("the SQL file not pasted: ct_ask_status answers 'cannot say' (null) — the phone line, nothing sent", async () => {
      const bare = await createWorld({ firstFileOnly: true });
      M.forgetAskStop();
      globalThis.__ctSupabase = bare.supabase("studentA");
      const io = M.askLiveIo({ tree: (scope) => bare.call("studentA", "custom_test_tree", { p_scope: scope }), account: () => "a", storage: memStorage() });
      const bb = await bare.call("studentA", "custom_test_bank", {});
      const s = M.createAskSession({ bank: bb, limits: bb.limits, category: mts.category, io, onExam() {}, onHandoff() {}, onLogin() {} });
      await s.open();
      eq(s.getSnapshot().under, "phone");
      await s.send("kuch mast sa chahiye");
      eq(bare.functions.calls.length, 0);
      s.close();
      await bare.close();
    });
    await world.close();
  }
}

// ═══ [16] the checks bite ═══════════════════════════════════════════════════
const MUTANTS = [
  { name: "rule 1: the raw text is sent", find: "message: tidied.text });", replace: "message: raw });" },
  { name: "rule 1: the reply read against the settled exam's outline, not the one sent", find: "readReply({ parse: reply.parse, sent, tidied", replace: "readReply({ parse: reply.parse, sent: (talkState.spec.exam && ready.get(talkState.spec.exam.category) ? outlineOf(ready.get(talkState.spec.exam.category), talkState.spec.exam.category) : null) ?? sent, tidied" },
  { name: "rule 1: a personal message kept in the thread", find: "await turn(personal ? null : { kind: \"student\", text: raw }", replace: "await turn({ kind: \"student\", text: raw }" },
  { name: "rule 2: the named exam not read again", find: "if (named && named.category !== settled?.category) {", replace: "if (false) {" },
  { name: "rule 2: talk given the old exam's context", find: "const out = talk(talkState, input, ctxFor(target, entry));", replace: "const out = talk(talkState, input, ctxFor(talkState.spec.exam, talkState.spec.exam ? ready.get(talkState.spec.exam.category) ?? null : null));" },
  { name: "rule 2: the kept message not read again after a tap", find: "                await message(kept.text, true, mine, depth + 1, kept.aiRead, kept.underPhone, kept.leave ?? []);", replace: "                void kept;" },
  { name: "rule 2: the reread read as a fresh message", find: "await message(kept.text, true, mine, depth + 1, kept.aiRead, kept.underPhone, kept.leave ?? []);", replace: "await message(kept.text, false, mine, depth + 1, kept.aiRead, kept.underPhone, kept.leave ?? []);" },
  { name: "rule 2: examTap not passed to the hub", find: "safe(() => config.onExam(category));", replace: "" },
  { name: "rule 2: a failed tree not said", find: "            if (!entry) {\n                trouble(target);", replace: "            if (!entry) {\n                void 0;" },
  { name: "rule 3: the filtered counts never fetched", find: "        if (v.need) {", replace: "        if (false) {" },
  { name: "rule 3: the late filtered answer applied after close", find: "        if (stale(mine)) return;\n        if (!isTree(t)) {", replace: "        if (!isTree(t)) {" },
  { name: "rule 4: status not asked on every open", find: "        // Asked again on every open (contract 9.2, plan 9.2).\n        const run = askStatus();", replace: "        const run = started && statusAnswered ? Promise.resolve() : askStatus();" },
  { name: "rule 4: a new day not asked again", find: "} else if (askAgain && isOpen && statusAnswered && statusDay !== today()) {", replace: "} else if (false) {" },
  { name: "rule 4: a failed status reads as yes", find: "known = isAskStatus(r) ? { ...r } : null;", replace: "known = isAskStatus(r) ? { ...r } : { ok: true, mode: \"on\", on_for_me: true, left: 20, stop: null };" },
  { name: "rule 5: held_back counted for a message that did not need AI", find: "const sent = !reading.ending && exam && phone.entry && reading.leftover.length > 0 ?", replace: "const sent = !reading.ending && exam && phone.entry ?" },
  { name: "rule 5: held_back for a signed-out student", find: "            return { kind: \"phone\" };\n        case \"no_status\":", replace: "            return { kind: \"held_back\", reason: \"off\" };\n        case \"no_status\":" },
  { name: "rule 5: 'learnt' not respected", find: "const may = askMayCall({ signedIn: signedIn(), status: known, learnt: learnt() });", replace: "const may = askMayCall({ signedIn: signedIn(), status: known, learnt: null });" },
  { name: "rule 6: left / stop of a reply ignored", find: "                if (reply.ok === true) {\n                    heard(reply.left, reply.stop);", replace: "                if (reply.ok === true) {" },
  { name: "rule 6: signed_out keeps calling", find: "if (reply.code === \"signed_out\") signedOut = true;", replace: "" },
  { name: "rule 6: a failed call drops the phone's reading", find: "ai = perStudent != null ? { kind: \"failed\", code: reply.code, sent: perStudent } : { kind: \"failed\", code: reply.code };", replace: "ai = { kind: \"failed\", code: reply.code }; reading = { ...reading, change: {}, leftover: [] };" },
  { name: "rule 7: send while busy goes", edits: [
    { file: "ask/turn.ts", find: "if (!raw.trim() || !isOpen || !started || busy) return;", replace: "if (!raw.trim() || !isOpen || !started) return;" },
    { file: "ask/turn.ts", find: "Promise<void>): Promise<void> {\n        if (!isOpen || !started || busy) return;", replace: "Promise<void>): Promise<void> {\n        if (!isOpen || !started) return;" },
  ] },
  { name: "rule 7: a tap while busy goes", edits: [
    { file: "ask/turn.ts", find: "if (!list.length || !isOpen || !started || busy) return;", replace: "if (!list.length || !isOpen || !started) return;" },
    { file: "ask/turn.ts", find: "Promise<void>): Promise<void> {\n        if (!isOpen || !started || busy) return;", replace: "Promise<void>): Promise<void> {\n        if (!isOpen || !started) return;" },
  ] },
  { name: "rule 7: close does not abort", find: "                controller.abort();", replace: "                void 0;" },
  { name: "rule 7: the late reply applied", find: "                // Closed while it was out: its late reply changes nothing.\n                if (stale(mine)) return;", replace: "" },
  { name: "rule 7: the slow line at once", find: "}, ASK_STILL_READING_MS);", replace: "}, 0);" },
  { name: "rule 8: counts sent twice", find: "            const left = (v ?? 0) - (noted[k] ?? 0);", replace: "            const left = v ?? 0;" },
  { name: "rule 8: an empty note sent", find: "        if (!keys.length) return;\n        // Signed out", replace: "        // Signed out" },
  { name: "rule 8: no note on close", find: "        abortTurn();\n        sendNote();\n        emit();", replace: "        abortTurn();\n        emit();" },
  { name: "rule 9: the note after onHandoff", find: "            sendNote();\n            safe(() => config.onHandoff());", replace: "            safe(() => config.onHandoff());\n            sendNote();" },
  { name: "rule 9: a refused write stops the hand-off", find: "            try {\n                writeHandoff(io.storage, v.handoff);\n            } catch {\n                /* the builder shows its own notice */\n            }", replace: "            if (!writeHandoff(io.storage, v.handoff)) return;" },
  { name: "rule 10: setHubExam restarts after a message", find: "if (!started || busy || sentAny) return;", replace: "if (!started || busy) return;" },
  { name: "rule 10: another account keeps the thread", find: "if (a && owner !== null && a !== owner) {", replace: "if (false) {" },
  { name: "rule 10: close forgets the thread", find: "        if (!started) {\n            if (account) owner = account;", replace: "        if (true) {\n            if (account) owner = account;" },
  { name: "rule 11: a timer left after close", find: "        if (slowTimer != null) {\n            const h = slowTimer;\n            slowTimer = null;\n            try {\n                io.clearTimer(h);\n            } catch {\n                /* gone */\n            }\n        }\n        busy = false;\n        slow = false;\n    }", replace: "        busy = false;\n        slow = false;\n    }" },
  { name: "snapshot: a new object on every read", find: "getSnapshot: () => snap,", replace: "getSnapshot: () => ({ ...snap }),", },
  { name: "the line under the box ignores the status", find: "        if (!may.ok) return \"phone\";\n        const exam", replace: "        const exam" },
  // (review)
  { name: "(review) close keeps what the turn already applied (drops the bubble only)", find: "            thread = thread.filter((x) => x.id < start);\n            talkState = state;\n            view = before;", replace: "            thread = thread.filter((x) => x.id !== start);\n            void state;\n            void before;" },
  { name: "(review) See / Skip do nothing while the filtered counts are missing", find: "if (talkState?.waiting != null && talkState.spec.exam) {", replace: "if (false) {" },
  { name: "(review) the line under the box ignores a learnt stop while the status is out", find: "        if (learnt()) return \"phone\";\n", replace: "" },
  { name: "(review) setLibrary emits when nothing changed", find: "if (nextBank === bank && sameLimits) return;", replace: "" },
  { name: "(review) signed out for the rest of the visit", find: "if (known && outBefore) signedOut = false;", replace: "" },
  { name: "(review) signed out cleared by any status, even one that failed", find: "if (known && outBefore) signedOut = false;", replace: "if (outBefore) signedOut = false;" },
  { name: "(review) the opening's failure said twice", find: "else if (!busy) trouble(exam);", replace: "else trouble(exam);" },
  { name: "(review) a kept message AI reading already read is sent to it again", find: "if (request && sent && exam && !phoneOnly && !holding) {", replace: "if (request && sent && exam && !holding) {" },
  { name: "(review) AI reading's 'other' ends a message read again after a tap", find: "setAside = reread && typeof", replace: "setAside = false && typeof" },
  { name: "(review) AI reading's other exam moves away from the exam just tapped", find: "const entry = reread ? null : await treeOf(other);", replace: "const entry = await treeOf(other);" },
  { name: "(review) counts made while signed out marked as sent and lost", find: "        if (!signedIn()) return;\n        // Marked as sent before the call: a failure is never retried, and nothing is sent twice.\n        for (const k of keys) noted = { ...noted, [k]: (noted[k] ?? 0) + 1 };", replace: "        for (const k of keys) noted = { ...noted, [k]: (noted[k] ?? 0) + 1 };\n        if (!signedIn()) return;" },
  { name: "(review) setHubExam compares the raw key, not the exam it starts with", find: "if ((startsWith?.category ?? null) === current) return;", replace: "if ((category ?? null) === current) return;" },
  { name: "(window) soFar shows the suggested time before any time is said", find: "            if (!s.time) minutes = undefined;\n            else if (questions != null)", replace: "            if (questions != null)" },
  { name: "(window) soFar never counts 'all' against what the topics hold", find: "                held = heldBy(pickNodes(s.topics, entry.index), counts);", replace: "                held = null;" },
  { name: "(window) soFar is said with only the exam known", find: "            if (!topics && questions == null && minutes === undefined) return null;\n", replace: "" },
  { name: "(window) snapshot.soFar always null", find: "            soFar: soFarOf(),", replace: "            soFar: null," },
  { name: "(window review) a later open says 'phone' on an older answer while the status is out (contract 13.51)", find: "if (!statusAnswered) return \"ai\";", replace: "if (!statusAnswered && statusDay == null) return \"ai\";" },
  { name: "(window review) a thread with no exam opens with 'Which exam?' alone", find: "            push({ kind: \"intro\" });\n", replace: "" },
  { name: "(window review) lines 2–4 said again in a later opening", find: "intro: !introSaid() });", replace: "intro: true });" },
  { name: "(window review) no opening once an exam is tapped or named after 'Which exam?'", find: "if (settled && awaitingOpening(examBefore)) {", replace: "if (false) {" },
  { name: "(window review) a throw inside a turn is silent", find: "if (mine === epoch) trouble(talkState?.spec.exam ?? null);", replace: "void mine;", fails: "(polish) item 6: a message whose talk step throws" },
  { name: "(window review) a talk step that throws is swallowed in step()", find: "        const out = talk(talkState, input, ctxFor(target, entry));\n", replace: "        let out; try { out = talk(talkState, input, ctxFor(target, entry)); } catch { return; }\n" },
  // (polish list) items 5 and 6; `fails` names the test that must fail
  { name: "(polish) item 5: every opening draws the three sentences", edits: [
    { file: "ask/turn.ts", find: "intro: !introSaid() });", replace: "intro: true });" },
    { file: "ask/turn.ts", find: "ready.get(settled.category) ?? null), intro: false });", replace: "ready.get(settled.category) ?? null), intro: true });" },
  ], fails: "(polish) item 5: no exam settled — intro, then" },
  { name: "(polish) item 6: a throw after close or a restart still adds the line", find: "if (mine === epoch) trouble(talkState?.spec.exam ?? null);", replace: "trouble(talkState?.spec.exam ?? null);", fails: "(polish) item 6: a throw after" },
  { name: "(polish) item 6: a thread that cannot start says nothing", find: "            push({ kind: \"intro\" });\n            trouble(preset);\n            return;", replace: "            push({ kind: \"intro\" });\n            return;", fails: "(polish) item 6: a thread that cannot start" },
  { name: "(polish) item 6: a thread that could not start is never started again", find: "        checkAccount(true);\n        startAgain();\n", replace: "        checkAccount(true);\n", fails: "(polish) item 6: a thread that cannot start" },
  // (review 2b); `fails` names the test that must fail
  { name: "(review 2b) item 5: the opening only while the thread has none (an exam named after an undo gets none)", find: "const awaitingOpening = (examBefore: AskExamRef | null) => !examBefore && !!talkState?.spec.exam;", replace: "const awaitingOpening = (examBefore: AskExamRef | null) => (void examBefore, thread.some((x) => x.kind === \"intro\") && !thread.some((x) => x.kind === \"opening\"));", fails: "(review 2b) item 5: no exam, an exam NAMED, undone" },
  { name: "(review 2b) item 5: a thread that cannot start shows the trouble line alone", find: "            push({ kind: \"intro\" });\n            trouble(preset);", replace: "            trouble(preset);", fails: "(review 2b) item 5: a thread that cannot start still says" },
  { name: "(review 2b) item 6: a message sent to a thread that still cannot start is lost", find: "            unsent = raw;\n            emit();\n            return;", replace: "            return;", fails: "(review 2b) item 6: a thread that still cannot start" },
  // (final review) each defect of the final review put back; `fails` names the test that must fail
  { name: "(final) T-1: the exam typed after a kept request forgets the request (talk.ts)", edits: [
    { file: "ask/talk.ts", find: "        handBack(view, more ? [...prior, entry] : prior, state.tappedOver);", replace: "        void more;" },
  ], fails: "(final) T-1 (phone only (status failed)): no exam, a request, then the exam TYPED by name" },
  { name: "(fix 8, P-2) the message that names the exam goes through the cap of what is kept again (talk.ts)", edits: [
    { file: "ask/talk.ts", find: "        handBack(view, more ? [...prior, entry] : prior, state.tappedOver);", replace: "        handBack(view, more ? keptWith(prior, entry) : prior, state.tappedOver);" },
  ], fails: "(fix 8, P-2) five kept, then 'jee main 15 min' typed" },
  { name: "(final) T-1: 'ok' after a kept request takes its place (talk.ts)", edits: [
    { file: "ask/talk.ts", find: "    if (prior && saysNothing(entry.text)) return prior;\n    // (loose ends, L-4)", replace: "    return [entry];\n    // (loose ends, L-4)" },
  ], fails: "(final) T-1 (phone only (status failed)): no exam, a request, then 'ok', then the tap" },
  { name: "(final) T-1: only the first kept message is read after the tap", find: "            for (const kept of rereads) {", replace: "            for (const kept of rereads.slice(0, 1)) {", fails: "(final) T-1: no exam, a request, then '15 min', then the tap" },
  { name: "(final) T-1: a kept message read again answers the question open by then", edits: [
    { file: "ask/turn.ts", find: "const asked = reread ? null : state.open;", replace: "const asked = state.open;" },
    { file: "ask/turn.ts", find: "const asked = reread ? null : talkState.open;", replace: "const asked = talkState.open;" },
  ], fails: "(final) T-1: a bare number kept with a request" },
  { name: "(final) T-1: a message sent while a request is kept goes to AI reading at once", find: "if (request && sent && exam && !phoneOnly && !holding) {", replace: "if (request && sent && exam && !phoneOnly) {", fails: "(final) T-1: a message sent while a request is kept" },
  { name: "(final) T-2: the kept message read again takes an Undo point of its own (talk.ts)", edits: [
    { file: "ask/talk.ts", find: "if (!opts.reread && changedSince(undoPoint, state)) state.undo = undoPoint;", replace: "if (changedSince(undoPoint, state)) state.undo = undoPoint;" },
  ], fails: "(final) T-2: Undo after tapping the exam for a kept request" },
  { name: "(final) T-2: whether AI reading read a kept message is lost on the way back", find: "kept.aiRead, kept.underPhone, kept.leave ?? []);", replace: "false, kept.underPhone, kept.leave ?? []);", fails: "(final) T-2: a message AI reading already read" },
  { name: "(final) T-4: the line on screen at Send is not looked at", find: "message(raw, false, mine, 0, false, shown === \"phone\")", replace: "message(raw, false, mine, 0, false, false)", fails: "(final) T-4: a settled exam too large to send" },
  { name: "(final) T-4: a message typed under the phone line goes once the status says yes", find: "            else if (underPhone) {", replace: "            else if (false) {", fails: "(final) T-4: a request kept under" },
  { name: "(final) T-6: setMyTests never reaches the conversation", find: "            myTests,\n        };", replace: "        };", fails: "(final) T-6: 'again' with no saved test" },
  { name: "(loose ends, L-1) the short test tapped while a message is kept keeps it (talk.ts)", edits: [
    { file: "ask/talk.ts", find: "        state.kept = null;\n        state.shortTest = true;", replace: "        state.shortTest = true;" },
  ], fails: "(final, L-1) (AI reading on): SSC MTS settled" },
  { name: "(loose ends, L-2) a reply per kept message read again, as before", find: "const run: HeldRun | null = rereads.length > 1 ?", replace: "const run: HeldRun | null = false ?", fails: "(final, L-2) three messages kept" },
  { name: "(loose ends, L-2) the one reply drops the lines of the earlier readings", find: "        for (const line of v.lines) {\n            const about =", replace: "        run.lines = [];\n        for (const line of v.lines) {\n            const about =", fails: "(final, L-2) three messages kept" },
  { name: "(loose ends, L-2) the one reply asks the FIRST reading's question", find: "if (!v.need) run.finished = v;", replace: "if (!v.need && !run.finished) run.finished = v;", fails: "(final, L-2) the reply's question is the LAST reading's" },
  { name: "(loose ends, L-2) a line two readings said is said twice", find: "            if (out.includes(h.line)) continue;\n", replace: "", fails: "(final, L-2) the reply's question is the LAST reading's" },
  { name: "(loose ends, L-2) a run cut short shows what it held after the trouble line, not before", find: "if (heldRun && heldRun.mine === epoch) showHeld(heldRun);", replace: "", fails: "(final, L-2) a run cut short" },
  { name: "(loose ends, L-2) the cannot-do answer of an earlier reading is dropped", find: "if (LINE_ANSWERS.includes(o.kind) && !run.extras.some((e) => e.kind === o.kind)) run.extras.push(o);", replace: "void o;", fails: "(final, L-2) an answer that stands with a cannot-do line" },
  { name: "(loose ends, L-4) the same message twice in a row is kept twice (talk.ts)", edits: [
    { file: "ask/talk.ts", find: "    if (prior && lastKept && sameText(lastKept.text, entry.text)) {", replace: "    if (false) {" },
  ], fails: "(final, L-4) (AI reading on): no exam, the same message sent twice in a row" },
  { name: "(loose ends, L-4) the copy that stays keeps the first copy's flags (talk.ts)", edits: [
    { file: "ask/talk.ts", find: "        return [...prior.slice(0, -1), { ...lastKept, aiRead: lastKept.aiRead || entry.aiRead, underPhone: lastKept.underPhone || entry.underPhone }];", replace: "        return prior;" },
  ], fails: "(final, L-4): the first copy typed under the AI line" },
  { name: "(loose ends, L-2) a run the window closed on is still shown", find: "                if (!stale(mine)) {\n                    showHeld(run);", replace: "                if (true) {\n                    showHeld(run);", fails: "(final, L-2) the window closed in the middle of the run" },
  { name: "(loose ends 2, M-6) Undo adds the messages kept since with keptWith again (talk.ts)", edits: [
    { file: "ask/talk.ts", find: "for (const k of keptNow ?? []) if (!state.kept?.includes(k)) state.kept = keepAlso(state.kept, k);", replace: "for (const k of keptNow ?? []) if (!state.kept?.includes(k)) state.kept = keptWith(state.kept, k);" },
  ], fails: "(loose ends 2, M-6) (AI reading on): SSC MTS" },
  { name: "(loose ends 2, M-3) the kept message's word on a tapped setting is applied again (talk.ts)", edits: [
    { file: "ask/talk.ts", find: "    apply(state, leaveOut(change, opts.leave), ctx);", replace: "    apply(state, change, ctx);" },
  ], fails: "(loose ends 2, M-3) the SEEN steps (English, phone only)" },
  { name: "(loose ends 2, M-3) what the tap is newer than never reaches talk (turn.ts)", find: "kept.aiRead, kept.underPhone, kept.leave ?? []);", replace: "kept.aiRead, kept.underPhone, []);", fails: "(loose ends 2, M-3) AI reading on: the kept message's AI reading says exam mode" },
  { name: "(loose ends 2, M-3) the mark is left after 'Undo that' (talk.ts)", edits: [
    { file: "ask/talk.ts", find: "        tappedOver: state.tappedOver,\n    };", replace: "    };" },
  ], fails: "(loose ends 2, M-3) point 4" },
  { name: "(loose ends 2, M-3) the mark is put on a message kept after the tap (talk.ts)", edits: [
    { file: "ask/talk.ts", find: "const leave = TAPPED_SETTINGS.filter((s) => over?.[s]?.includes(k));", replace: "const leave = TAPPED_SETTINGS.filter((s) => !!over?.[s]);" },
  ], fails: "(loose ends 2, M-3) point 2" },
  { name: "(loose ends 2, M-3) the setting left out before 'understood' is judged (talk.ts)", edits: [
    { file: "ask/talk.ts", find: "    const change = cleanChange(reading.change ?? {}, ctx);", replace: "    const change = leaveOut(cleanChange(reading.change ?? {}, ctx), opts.leave);" },
  ], fails: "(loose ends 2, M-3) point 7" },
  { name: "(loose ends 2, M-7) every earlier size note shown again", find: "                h.reading === run.reading ||\n", replace: "                true ||\n", fails: "(loose ends 2, M-7) E1: kept" },
  { name: "(loose ends 2, M-7) every earlier size note dropped", find: "                !end ||\n                !h.spec ||\n                (h.about === \"time\" ? JSON.stringify(h.spec.time) === JSON.stringify(end.time) : questionsPart(h.spec) === questionsPart(end));", replace: "                false;", fails: "(loose ends 2, M-7) E2:" },
  { name: "(loose ends 2, M-7) the time note judged by the questions", find: "(h.about === \"time\" ? JSON.stringify(h.spec.time) === JSON.stringify(end.time) : questionsPart(h.spec) === questionsPart(end))", replace: "(questionsPart(h.spec) === questionsPart(end))", fails: "(loose ends 2, M-7) E5:" },
  { name: "(fix 8, P-3) the over-the-limit line of the questions judged by the whole questions part again", find: "                (h.about === \"count\" && !!end && !!h.spec && countPart(h.spec) === countPart(end)) ||\n", replace: "", fails: "(fix 8, P-3) E7:" },
  { name: "(fix 8, P-3) the over-the-limit line of the questions judged by nothing (always shown)", find: "                (h.about === \"count\" && !!end && !!h.spec && countPart(h.spec) === countPart(end)) ||\n", replace: "                h.about === \"count\" ||\n", fails: "(fix 8, P-3) E9:" },
  { name: "(fix 8, P-3) 'all' judged by the count setting alone (the 100-line kept for a topic that holds 5)", find: "const countPart = (s: AskSpec) => (s.questions?.kind === \"all\" ? questionsPart(s) : JSON.stringify(s.questions));", replace: "const countPart = (s: AskSpec) => JSON.stringify(s.questions);", fails: "(fix 8, P-3) unchanged: 'all' of a subject" },
  { name: "(fix 8, P-3) talk files the over-the-limit line of the questions with the questions (talk.ts)", edits: [
    { file: "ask/talk.ts", find: "count.has(line) ? state.sizeNotes.count : ", replace: "" },
  ], fails: "(fix 8, P-3) E7:" },
  { name: "(loose ends 2, M-7) talk does not say which lines are size notes (talk.ts)", edits: [
    { file: "ask/talk.ts", find: "        if (!about.includes(line)) about.push(line);", replace: "" },
  ], fails: "(loose ends 2, M-7) E1: kept" },
  { name: "(loose ends 2, M-4) 'Could not understand that.' under a cannot-do line again (talk.ts)", edits: [
    { file: "ask/talk.ts", find: "if ((reading.intent === \"unclear\" || didNothing) && !bareRequest && !saidWhy) {", replace: "if ((reading.intent === \"unclear\" || didNothing) && !bareRequest) {" },
  ], fails: "(loose ends 2, M-4) AI reading on, SSC MTS, no saved test, 'same test as last time', the fake's reply carrying nothing" },
  { name: "(loose ends 2, M-8) the distress reading merged as any other", find: "        if (v.ending === \"distress\") {", replace: "        if (false) {", fails: "(loose ends 2, M-8) three kept messages, AI reading ends the second" },
  { name: "(loose ends 2, M-8) a later message's content shown after the distress reply", find: "            run.distressSaid = true;", replace: "", fails: "(loose ends 2, M-8) cut short after the distress reading, then read on" },
  { name: "(loose ends 2, M-8) the short test's answer of an earlier reading dropped again", find: "[\"practice_mode\", \"not_seen\", \"short_test\"]", replace: "[\"practice_mode\", \"not_seen\"]", fails: "(loose ends 2, M-8) a run whose first message AI reading ends as stress" },
  { name: "(loose ends 3, N-1) the unseen question left open behind the distress reply of a run", find: "            if (talkState) talkState = askNothing(talkState);", replace: "", fails: "(loose ends 3, N-1) distress FIRST of two kept, JEE Main tapped" },
  { name: "(loose ends 3, N-1) the unseen question left open when the run goes on after the distress reply", find: "            if (talkState && latest) talkState = askNothing(talkState);", replace: "", fails: "(loose ends 3, N-1) a run cut short by a failed load" },
  { name: "(fix 8, P-1) the memory of kept messages sent is not consulted", find: "const rereads = (v.rereads ?? []).map((k) => (!k.aiRead && sentRereads.has(tidy(k.text).text) ? { ...k, aiRead: true } : k));", replace: "const rereads = v.rereads ?? [];", fails: "(fix 8, P-1) a:" },
  { name: "(fix 8, P-1) the text not remembered when the call is made", find: "                if (reread) sentRereads.add(tidied.text);\n", replace: "", fails: "(fix 8, P-1) a:" },
  { name: "(fix 8, P-1) the memory not put back when a turn is taken back on close", find: "            sentRereads = sent;\n", replace: "", fails: "(fix 8, P-1) j:" },
  { name: "(fix 8, P-1) the turn's copy of the memory is the live one (nothing to put back)", find: "view, sent: new Set(sentRereads) };", replace: "view, sent: sentRereads };", fails: "(fix 8, P-1) j:" },
  { name: "(fix 8, P-1) the memory consulted live instead of as it stood when the run began", edits: [
    { file: "ask/turn.ts", find: "const rereads = (v.rereads ?? []).map((k) => (!k.aiRead && sentRereads.has(tidy(k.text).text) ? { ...k, aiRead: true } : k));", replace: "const rereads = v.rereads ?? [];" },
    { file: "ask/turn.ts", find: "kept.aiRead, kept.underPhone, kept.leave ?? []);", replace: "kept.aiRead || sentRereads.has(tidy(kept.text).text), kept.underPhone, kept.leave ?? []);" },
  ], fails: "(fix 8, P-1) g:" },
  { name: "(fix 8, P-1) a new thread keeps the old thread's memory", find: "        sentRereads = new Set();\n", replace: "", fails: "(fix 8, P-1) k:" },
  { name: "(fix 8 review, P-1) the text compared as typed, not tidied", find: "sentRereads.has(tidy(k.text).text)", replace: "sentRereads.has(k.text)", fails: "(fix 8 review, P-1) the text is compared as L-4" },
  { name: "(fix 8 review, P-1) a re-read remembered whether or not its call is made", edits: [
    { file: "ask/turn.ts", find: "                if (reread) sentRereads.add(tidied.text);\n", replace: "" },
    { file: "ask/turn.ts", find: "const tidied = tidy(raw);", replace: "const tidied = tidy(raw);\n        if (reread) sentRereads.add(tidied.text);" },
  ], fails: "(fix 8 review, P-1) a re-read the phone read in full" },
  { name: "(fix 8 review, N-1) askNothing lets go of a part still waiting too (talk.ts)", edits: [
    { file: "ask/talk.ts", find: "    return { ...state, open: null, offers: [], misses: 0 };", replace: "    return { ...state, open: null, offers: [], misses: 0, unit: null };" },
  ], fails: "(fix 8 review, N-1) a part still waiting stays" },
  { name: "(fix 8, P-7) the ending of a re-read's call not remembered", find: "                        if (reread) rememberEnding(tidied.text, aiReading);\n", replace: "", fails: "(fix 8, P-7) a:" },
  { name: "(fix 8, P-7) the remembered ending not replayed", find: "        if (said) reading = endingFromMemory(reading, said);\n", replace: "", fails: "(fix 8, P-7) a:" },
  { name: "(fix 8, P-7) a phone ending allowed to stand over a remembered distress", find: "    if (said.ending === \"distress\") return { ...said, by: \"phone\" };", replace: "    if (said.ending === \"distress\" && !phone.ending) return { ...said, by: \"phone\" };", fails: "(fix 8, P-7) d2:" },
  { name: "(fix 8, P-7) the endings not put back when a turn is taken back on close", find: "            rereadEndings = pending.endings;\n", replace: "", fails: "(fix 8, P-7) i:" },
  { name: "(fix 8, P-7) the turn's copy of the endings is the live one (nothing to put back)", find: "endings: new Map(rereadEndings),", replace: "endings: rereadEndings,", fails: "(fix 8, P-7) i:" },
  { name: "(fix 8, P-7) a less careful reply overwrites the remembered ending", find: "        if (had && REMEMBERED_ENDINGS.indexOf(had.ending ?? \"\") <= rank) return;\n", replace: "", fails: "(fix 8, P-7) j:" },
  { name: "(fix 8, P-7) replayed although the copy's own call was just made (set aside)", find: "const said = reread && !called && ai.kind", replace: "const said = reread && ai.kind", fails: "(fix 8, P-7) h2:" },
  { name: "(fix 8, P-7) a new thread keeps the old thread's endings", find: "        rereadEndings = new Map();\n", replace: "", fails: "(fix 8, P-7) l:" },
  { name: "(fix 8, P-7) the replayed ending counted as AI reading's (by 'ai'): no phone count", find: "    if (said.ending === \"distress\") return { ...said, by: \"phone\" };", replace: "    if (said.ending === \"distress\") return said;", fails: "(fix 8, P-7) k:" },
  { name: "(fix 8, P-9) a refusal made before Google not taken out of the memory", find: "                    if (added && REFUSED_BEFORE_GOOGLE.includes(reply.code)) sentRereads.delete(tidied.text);\n", replace: "", fails: "(fix 8, P-9) a:" },
  { name: "(fix 8, P-9) a refusal also takes out the entry an earlier copy's call of the run made", find: "if (added && REFUSED_BEFORE_GOOGLE.includes(reply.code))", replace: "if (reread && REFUSED_BEFORE_GOOGLE.includes(reply.code))", fails: "(fix 8, P-9) d:" },
  { name: "(fix 8, P-9) ai_failed treated as a refusal made before Google", find: "const REFUSED_BEFORE_GOOGLE: readonly string[] = [\"daily_limit\", \"site_limit\", \"off\", \"test_limit\", \"signed_out\"];", replace: "const REFUSED_BEFORE_GOOGLE: readonly string[] = [\"daily_limit\", \"site_limit\", \"off\", \"test_limit\", \"signed_out\", \"ai_failed\"];", fails: "(fix 8, P-9) c:" },
  { name: "(fix 8, P-9) signed_out not among the refusals made before Google", find: "[\"daily_limit\", \"site_limit\", \"off\", \"test_limit\", \"signed_out\"];", replace: "[\"daily_limit\", \"site_limit\", \"off\", \"test_limit\"];", fails: "(fix 8, P-9) b:" },
  { name: "(fix 8 review 3, P-7) replayed onto a copy whose own call was held back by a limit", find: "const said = reread && !called && ai.kind === \"phone\" ?", replace: "const said = reread && !called ?", fails: "(fix 8 review 3, P-7) m:" },
  { name: "(fix 8 review 3, P-7) a remembered stress stands over an ending of the phone's own", find: "    if (said.ending === \"distress\") return { ...said, by: \"phone\" };", replace: "    if (said.ending) return { ...said, by: \"phone\" };", fails: "(fix 8 review 3, P-7) n:" },
  { name: "(fix 8 review 3, P-7) a replayed stress or off topic counted as AI reading's (by 'ai')", find: "    return { ...mergeReadings(phone, said), by: \"phone\" };", replace: "    return mergeReadings(phone, said);", fails: "(fix 8 review 3, P-7) p:" },
  { name: "(fix 8 review 3, P-7) an ending AI reading gave at Send remembered too", find: "if (reread) rememberEnding(tidied.text, aiReading);", replace: "rememberEnding(tidied.text, aiReading);", fails: "(fix 8 review 3, P-7) q:" },
  { name: "(fix 8 review 3, P-7) replayed at Send too (not only on a re-read)", find: "const said = reread && !called && ai.kind", replace: "const said = !called && ai.kind", fails: "(fix 8 review 3, P-7) r:" },
  { name: "(fix 8 S-1) the session's undo after the test limit starts a turn (an 'Undo that' bubble, a new snapshot)", find: " || !talkState?.undo || talkState.testLimit) return;", replace: " || !talkState?.undo) return;", fails: "(fix 8 S-1) d:" },
  { name: "(fix 8 S-1) a run's reply that meets the test limit keeps an earlier reading's answer (a dead button)", find: "            if (talkState?.testLimit) v.extras = [];", replace: "", fails: "(fix 8 S-1) e:" },
  { name: "(window review) an unreadable tree rejects the opening's fetch", find: "            try {\n                index = buildTreeIndex(t);\n            } catch {", replace: "            {\n                index = buildTreeIndex(t);\n            } if (false) {" },
];

if (!CHILD && !process.env.CT_MUTATE) {
  section("[16] the checks bite: each mutant must fail this suite");
  for (const m of MUTANTS) {
    await test(`mutant fails: ${m.name}`, () => {
      const r = spawnSync(process.execPath, [HERE], {
        env: { ...process.env, CT_ASK_TURN_CHILD: "1", CT_ASK_TURN_WORLD: m.world ? "1" : "0", CT_MUTATE: JSON.stringify(m.edits ?? [{ file: "ask/turn.ts", find: m.find, replace: m.replace }]) },
        encoding: "utf8",
        timeout: 300000,
      });
      const lastLine = (r.stdout || "").trim().split("\n").pop() || "";
      assert.equal(r.status, 1, `the suite passed with the mutant (${lastLine}) ${r.stderr?.slice(0, 300) ?? ""}`);
      assert.match(lastLine, /passed, [1-9]\d* failed$/, `it failed for another reason: ${lastLine} ${r.stderr?.slice(0, 300) ?? ""}`);
      if (m.fails) assert.ok((r.stdout || "").includes(`FAILED: ${m.fails}`), `the named test did not fail: ${m.fails}`);
    });
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
