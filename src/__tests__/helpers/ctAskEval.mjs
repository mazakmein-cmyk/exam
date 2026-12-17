/**
 * ctAskEval.mjs — everything of the Gemini-reading measure (scripts/eval-ct-ask.mjs)
 * that can be tested without a network. The script imports it; so does
 * src/__tests__/ct-ask-eval.test.mjs.
 *
 * One golden message travels exactly as in the app (docs/custom-tests-ask.md
 * sections 7.2, 7.3, 14; ask/turn.ts message()):
 *
 *   tidy → the phone's readMessage (read again against an exam the message
 *   names, as turn.ts readOnPhone does) → an early ending stops there, no call →
 *   7.3 (no ending, an exam, words left over, an outline, a body under 36 KB) →
 *   buildOutline + buildRequest → the function's OWN checkRequest → the
 *   function's OWN buildBody / model / thinking / token limit / time budget,
 *   through the function's OWN callKey (one key, the second request form after
 *   a 400, the failure classes) → the function's OWN readReply ("parse" or a
 *   failure) → the phone's readReply against the outline SENT → mergeReadings
 *   (an exam AI names read again, as turn.ts does) → talk.ts (the view the
 *   student sees: a fixed reply settled, the next question) → compared,
 *   strictly, with the entry's `expect`.
 *
 * A failed call leaves the phone's reading standing, as in the app, and counts
 * as a failure for that message.
 *
 * Nothing here touches the network by itself: the fetch, the clock, the sleep
 * and the folders come in as arguments. The key is a value handed to callKey
 * and to nothing else; every line printed or written goes through redact().
 *
 * Only node: imports, and the repository root is an argument, so the self-test
 * can load a mutated copy of this file from a data: URL.
 */
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { readFileSync, existsSync, mkdirSync, appendFileSync, writeFileSync } from "node:fs";
import { dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

/** The repository root when this file is loaded from disk; a mutated copy is given it. */
export function rootOf(url = import.meta.url) {
  return url.startsWith("file:") ? resolve(dirname(fileURLToPath(url)), "../../..") : process.cwd();
}

export const KEY_FILE = "supabase/.temp/gemini-keys.local";
export const OUT_DIR = "supabase/.temp/ct-ask-eval";
export const GOLDEN_FILE = "src/__tests__/fixtures/ct-ask-golden.json";
export const DEFAULT_RUNS = 3;
export const DEFAULT_PER_MINUTE = 4;
/** HTTP statuses after which the run stops by itself (a refusal by Google). */
export const REFUSAL_STATUSES = [400, 401, 403, 404, 429];

// ─── Loading the real modules ───────────────────────────────────────────────

const APP_ENTRY = `
export * from "@/lib/customTests/ask/types";
export { tidy } from "@/lib/customTests/ask/tidy";
export { normKey, isPersonal } from "@/lib/customTests/ask/words";
export { readMessage, readReply, mergeReadings } from "@/lib/customTests/ask/read";
export { buildOutline, buildRequest, knownOf } from "@/lib/customTests/ask/outline";
export { applyChange, emptySpec } from "@/lib/customTests/ask/spec";
export { startTalk, talk, examFor } from "@/lib/customTests/ask/talk";
export { createAskSession, askExamsOf } from "@/lib/customTests/ask/turn";
export { buildTreeIndex } from "@/lib/customTests/tree";
export { paceFor } from "@/lib/customTests/setup";
export { localDay } from "@/lib/customTests/format";
`;
const SUPABASE_STUB = `export const supabase = new Proxy({}, { get() { throw new Error("no Supabase client in the eval"); } });`;

function mutatePlugin(mutations) {
  return {
    name: "mutate",
    setup(b) {
      if (!mutations.length) return;
      b.onLoad({ filter: /(customTests|custom-test-ask)[\\/].*\.ts$/ }, (args) => {
        let text = readFileSync(args.path, "utf8").replace(/\r\n/g, "\n");
        const path = args.path.replace(/\\/g, "/");
        for (const m of mutations) {
          if (!path.endsWith(`/${m.file}`)) continue;
          if (!text.includes(m.find)) throw new Error(`CT_MUTATE: "${m.find}" is not in ${m.file}`);
          text = text.split(m.find).join(m.replace);
        }
        return { contents: text, loader: "ts" };
      });
    },
  };
}

const importCode = (code) => import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}#${Math.random()}`);

/**
 * M: the app's modules (src/lib/customTests/ask/*, tree, setup, format).
 * F: the edge function's ask.ts and call.ts, as one module (call.ts imports ask.ts).
 * mutations: [{file, find, replace}], file a path suffix ("ask/read.ts", "custom-test-ask/ask.ts").
 */
export async function loadModules({ root, mutations = [] }) {
  const { build } = createRequire(resolve(root, "package.json"))("esbuild");
  const app = await build({
    stdin: { contents: APP_ENTRY, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    alias: { "@": resolve(root, "src") },
    logLevel: "error",
    plugins: [
      mutatePlugin(mutations),
      {
        name: "supabase-stub",
        setup(b) {
          b.onResolve({ filter: /^@\/integrations\/supabase\/client$/ }, (args) => ({ path: args.path, namespace: "stub" }));
          b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: SUPABASE_STUB, loader: "js" }));
        },
      },
    ],
  });
  const fnDir = resolve(root, "supabase/functions/custom-test-ask");
  const fn = await build({
    stdin: { contents: `export * from "./ask.ts";\nexport { callKey, currentForm, GEMINI_BASE } from "./call.ts";\n`, resolveDir: fnDir, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    logLevel: "error",
    plugins: [mutatePlugin(mutations)],
  });
  const [M, F] = await Promise.all([importCode(app.outputFiles[0].text), importCode(fn.outputFiles[0].text)]);
  return { M, F };
}

// ─── The world: the two real syllabuses, the library, the golden set ────────

export const MTS = "ssc-mts";
export const JEE = "jee-main";
/** Questions under every topic of the seed trees (the live library is not read: no database here). */
export const PER_TOPIC = 50;
export const LIMITS = { max_questions: 100, max_minutes: 300, max_tests_per_day: 10, max_saved: 50 };
const PACE = { [MTS]: 81, [JEE]: 144 };

export function makeWorld({ M, F, root }) {
  const seed = (file) => JSON.parse(readFileSync(resolve(root, "src/data/syllabusSeed", file), "utf8"));
  const SEEDS = { [MTS]: seed("ssc-mts.json"), [JEE]: seed("jee-main.json") };
  const treeOf = (category) => {
    const nodes = [];
    let id = 0;
    for (const sub of SEEDS[category].subjects) {
      const sid = `${category}-${++id}`;
      const subNode = { id: sid, parent: null, level: 2, name: sub.name, key: M.normKey(sub.name), category, n: 0 };
      nodes.push(subNode);
      for (const ch of sub.chapters) {
        const cid = `${category}-${++id}`;
        const chNode = { id: cid, parent: sid, level: 3, name: ch.name, key: M.normKey(ch.name), category, n: 0 };
        nodes.push(chNode);
        for (const tp of ch.topics) {
          nodes.push({ id: `${category}-${++id}`, parent: cid, level: 4, name: tp, key: M.normKey(tp), category, n: PER_TOPIC });
          chNode.n += PER_TOPIC;
        }
        subNode.n += chNode.n;
      }
    }
    const total = nodes.filter((x) => x.level === 4).reduce((t, x) => t + x.n, 0);
    const years = [];
    for (let y = 2015; y <= 2026; y++) years.push({ v: y, n: Math.floor(total / 12) });
    return {
      ok: true,
      total,
      untagged: 0,
      nodes,
      facets: {
        paper_types: [{ v: "pyq", n: total }, { v: "mock", n: total }],
        years,
        answer_types: [{ v: "single", n: total }, { v: "multi", n: total }, { v: "numeric", n: total }],
        papers: [],
        history: { unseen: total, wrong: total },
      },
    };
  };
  const TREES = { [MTS]: treeOf(MTS), [JEE]: treeOf(JEE) };
  const INDEX = { [MTS]: M.buildTreeIndex(TREES[MTS]), [JEE]: M.buildTreeIndex(TREES[JEE]) };
  const cat = (key, name) => ({
    key,
    name,
    questions: TREES[key].total,
    papers: 3,
    languages: [{ code: "en", questions: TREES[key].total, papers: 3 }],
    seconds_per_question: PACE[key],
  });
  const BANK = {
    ok: true,
    enabled: true,
    sharing: true,
    role: "student",
    limits: LIMITS,
    today: { created: 0, left: 10 },
    groups: [
      { id: "g1", name: "SSC", slug: "ssc", sort_order: 1, categories: [cat(MTS, "SSC MTS")] },
      { id: "g2", name: "Engineering", slug: "eng", sort_order: 2, categories: [cat(JEE, "JEE Main")] },
    ],
  };
  const EXAMS = M.askExamsOf(BANK);
  const EXAM_BY_NAME = Object.fromEntries(EXAMS.map((e) => [e.name, e]));

  // Golden names: a plain row name, or "Subject > Chapter > Topic" when the name is not unique.
  const names = new Map();
  for (const [category, index] of Object.entries(INDEX)) {
    const byName = new Map();
    for (const k of index.order) {
      const n = index.rows.get(k).name;
      byName.set(n, [...(byName.get(n) ?? []), k]);
    }
    const pathOf = (mkey) => {
      const out = [];
      for (let r = index.rows.get(mkey); r; r = r.parent ? index.rows.get(r.parent) : null) out.unshift(r.name);
      return out.join(" > ");
    };
    const golden = new Map();
    const back = new Map();
    for (const k of index.order) {
      const g = byName.get(index.rows.get(k).name).length > 1 ? pathOf(k) : index.rows.get(k).name;
      golden.set(k, g);
      back.set(g, [...(back.get(g) ?? []), k]);
    }
    names.set(category, { golden, back });
  }
  const goldenName = (category, mkey) => names.get(category)?.golden.get(mkey) ?? `?${mkey}`;
  /** The row of a golden name, or null when the name fits no row or several. */
  const rowByGoldenName = (category, name) => {
    const hits = names.get(category)?.back.get(name) ?? [];
    if (hits.length !== 1) return null;
    return { mkey: hits[0], name: INDEX[category].rows.get(hits[0]).name };
  };

  /** The spec as the golden entry states it (exam_before + before), as ct-ask-logic's specOf. */
  const specOf = (examName, before = {}) => {
    const spec = M.emptySpec();
    if (!examName) return spec;
    const exam = EXAM_BY_NAME[examName];
    spec.exam = { ...exam };
    const rows = (list) => (list ?? []).map((x) => rowByGoldenName(exam.category, x)).filter(Boolean);
    if (before.everything) spec.topics = { all: true, rows: [], except: rows(before.except) };
    else if (before.topics?.length) spec.topics = { all: false, rows: rows(before.topics), except: [] };
    if (before.questions === "all") spec.questions = { kind: "all", by: "student" };
    else if (before.questions != null) spec.questions = { kind: "number", n: before.questions, by: "student" };
    if (before.time) spec.time = { kind: before.time.kind, value: before.time.value ?? null, by: "student" };
    for (const k of ["mode", "history", "paper_type", "answer_type"]) if (before[k]) spec[k] = before[k];
    if (before.years) spec.years = [...before.years];
    return spec;
  };

  /** Questions behind a row: its leaves with their counts (a row's own untopiced questions as one more leaf). */
  const leavesOf = (category, mkey, out = new Map()) => {
    const index = INDEX[category];
    const row = index.rows.get(mkey);
    if (!row) return out;
    let under = 0;
    for (const c of row.children ?? []) {
      under += index.rows.get(c)?.n ?? 0;
      leavesOf(category, c, out);
    }
    if (!row.children?.length) out.set(mkey, row.n);
    else if (row.n - under > 0) out.set(`${mkey}#own`, row.n - under);
    return out;
  };

  return { M, F, root, TREES, INDEX, BANK, EXAMS, EXAM_BY_NAME, goldenName, rowByGoldenName, specOf, leavesOf };
}

export function loadGolden(root, file = GOLDEN_FILE) {
  return JSON.parse(readFileSync(resolve(root, file), "utf8"));
}

/** The entries an option set selects, in the golden set's order. Throws a plain message on a bad option. */
export function selectEntries(golden, { set = "all", slice = null, ids = null, limit = null } = {}) {
  let out = golden;
  if (set === "open") out = out.filter((e) => !e.held_out);
  else if (set === "held") out = out.filter((e) => e.held_out);
  else if (set !== "all") throw new Error(`--set must be open, held or all (got "${set}")`);
  if (slice) {
    if (!golden.some((e) => e.slice === slice)) throw new Error(`no slice "${slice}" in the golden set`);
    out = out.filter((e) => e.slice === slice);
  }
  if (ids) {
    const unknown = ids.filter((id) => !golden.some((e) => e.id === id));
    if (unknown.length) throw new Error(`no golden entry ${unknown.join(", ")}`);
    out = out.filter((e) => ids.includes(e.id));
  }
  if (limit != null) out = out.slice(0, limit);
  return out;
}

// ─── The talk side: where the conversation stands before the message ───────

const hasContent = (v) => !!(v.lines.length || v.question || v.extras.length || v.links.length || v.summary);

function ctxFor(world, exam) {
  const index = exam ? world.INDEX[exam.category] : null;
  return {
    exams: world.EXAMS,
    index,
    facets: exam ? world.TREES[exam.category].facets : null,
    limits: { max_questions: LIMITS.max_questions, max_minutes: LIMITS.max_minutes },
    pace: exam ? world.M.paceFor(world.BANK, [exam.category]).seconds : null,
  };
}

/** One talk step as turn.ts step()/follow() run it: the counts under filters fetched and passed back (the same tree here). */
function talkStep(world, state, input, view0) {
  const { M } = world;
  const target = M.examFor(state, input, world.EXAMS);
  let out = M.talk(state, input, ctxFor(world, target));
  // The step's own view, as turn.ts follow() reads it (view.reread, view.examTap), before the screen keeps the old one.
  const raw = out.view;
  let view = hasContent(out.view) || out.view.opening || out.view.handoff || !view0 ? out.view : { ...view0, undo: out.view.undo, canSend: out.view.canSend };
  for (let depth = 0; out.view.need && depth < 4; depth++) {
    const exam = out.state.spec.exam;
    if (!exam) break;
    const input2 = { kind: "filtered", key: out.view.need.key, index: world.INDEX[exam.category] };
    out = M.talk(out.state, input2, ctxFor(world, M.examFor(out.state, input2, world.EXAMS)));
    view = hasContent(out.view) || out.view.opening || out.view.handoff ? out.view : { ...view, undo: out.view.undo, canSend: out.view.canSend };
  }
  return { state: out.state, view, raw };
}

const phoneReadingOf = (change) => ({
  by: "phone",
  intent: "build",
  ending: null,
  change,
  unsupported: [],
  not_found: [],
  choose: null,
  leftover: [],
  bare_number: null,
  small_time: null,
  reply: null,
});

/**
 * The talk state the entry starts from: the exam settled (or "Which exam?"),
 * what `before` settles applied as one message, and the open question `asked`.
 * `forced`: talk would not have asked `asked` by itself; it is set by hand.
 */
export function startState(world, entry) {
  const { M } = world;
  const exam = entry.exam_before ? world.EXAM_BY_NAME[entry.exam_before] : null;
  let { state, view } = M.startTalk(ctxFor(world, exam), exam);
  let forced = false;
  const before = entry.before ?? {};
  if (exam && (Object.keys(before).length || entry.asked)) {
    const spec = world.specOf(entry.exam_before, before);
    const change = {};
    if (spec.topics) change.topics = { change: "replace", ...spec.topics };
    if (spec.questions) change.questions = spec.questions;
    if (spec.time) change.time = spec.time.value == null ? { kind: spec.time.kind, by: "student" } : spec.time;
    for (const k of ["mode", "history", "paper_type", "answer_type"]) if (spec[k]) change[k] = spec[k];
    if (spec.years.length) change.years = spec.years;
    ({ state, view } = talkStep(world, state, { kind: "reading", reading: phoneReadingOf(change), text: "", ai: { kind: "phone" } }, view));
    const want = entry.asked ?? null;
    if (state.open !== want) {
      state = { ...state, open: want };
      forced = true;
    }
    state = { ...state, tally: {}, undo: null, misses: 0 };
  }
  return { state, view, forced };
}

// ─── One message, the phone half (no call) ──────────────────────────────────

/**
 * Everything up to the call, as turn.ts message() does it. `request` is what
 * the phone would send (null: no call — an ending, no exam, nothing left
 * over, no outline, or a body over 36 KB); `checked` what the function's
 * checkRequest made of it (null: refused, 400 bad_request).
 */
export function phoneHalf(world, entry, { today = "2026-12-10" } = {}) {
  const { M, F } = world;
  const tidied = M.tidy(entry.text);
  const spec0 = world.specOf(entry.exam_before, entry.before ?? {});
  const asked = entry.asked ?? null;
  const settled = spec0.exam;
  const first = M.readMessage({ tidied, exams: world.EXAMS, spec: spec0, asked, index: settled ? world.INDEX[settled.category] : null, reread: false });
  let reading = first;
  let spec = spec0;
  const named = first.ending ? null : first.change?.exam ?? null;
  if (named && named.category !== settled?.category) {
    spec = M.applyChange(spec0, { exam: named });
    const again = M.readMessage({ tidied, exams: world.EXAMS, spec, asked, index: world.INDEX[named.category], reread: false });
    reading = again.ending || again.change?.exam ? again : { ...again, change: { ...again.change, exam: named } };
  }
  const exam = spec.exam;
  // (review) What could be sent at all (--all): no ending, an exam, an outline, a body that fits — words left over or
  // not. Not a fixed reply to the open question ("haan", "koi bhi", "sab", a unit word): talk.ts settles it against
  // the question's own answers (contract 13.29) and Gemini's form has no field for it.
  const sendable = !reading.ending && !reading.reply && exam ? M.buildOutline(world.INDEX[exam.category], exam.category) : null;
  const sent = sendable && reading.leftover.length > 0 ? sendable : null;
  const build = (s) => M.buildRequest({ today, exam, exams: world.EXAMS, sent: s, spec, asked, message: tidied.text });
  const request = sent ? build(sent) : null;
  const requestAll = sendable ? request ?? build(sendable) : null;
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const checked = request ? F.checkRequest(clone(request)) : null;
  const checkedAll = requestAll ? (request ? checked : F.checkRequest(clone(requestAll))) : null;
  return {
    tidied, spec0, spec, asked, phone: reading,
    sent: request ? sent : null, request, checked,
    sentAll: requestAll ? sendable : null, requestAll, checkedAll,
  };
}

/** A request without its day, hashed: an answer is reused only for the very same request. */
export function requestSha(request) {
  if (!request) return null;
  const { today: _day, ...rest } = request;
  void _day;
  return createHash("sha256").update(JSON.stringify(rest)).digest("hex").slice(0, 16);
}

// ─── The call: the function's own pieces ────────────────────────────────────

/** Google's 200 around a form (or raw text). */
export const geminiBody = (form, extra = {}) => ({
  candidates: [{ content: { parts: [{ text: typeof form === "string" ? form : JSON.stringify(form) }], role: "model" }, finishReason: "STOP" }],
  usageMetadata: { promptTokenCount: 5000, candidatesTokenCount: 60, thoughtsTokenCount: 0 },
  modelVersion: "gemini-3.5-flash-lite-eval",
  ...extra,
});

/**
 * One request on one key, as the function's door 7 makes it: callKey (the
 * request form, the second form after a 400, the time budget, the failure
 * classes), then the function's readReply. Returns one result line (no key,
 * no Google text). `fetch` is installed as the global fetch for this call only.
 */
export async function callGemini({ world, request, key, slot, model, fetch, now }) {
  const { F } = world;
  const before = globalThis.fetch;
  globalThis.fetch = fetch;
  const t0 = now();
  let r;
  try {
    r = await F.callKey({
      slot,
      key,
      model,
      body: (form) => F.buildBody(request, form),
      deadline: Date.now() + F.ASK_BUDGET_MS,
      form: F.currentForm(),
      allowSwitch: true,
    });
  } finally {
    globalThis.fetch = before;
  }
  const ms = Math.max(0, now() - t0);
  const line = {
    status: r.status ?? null,
    cls: r.cls ?? null,
    refused: r.status != null && REFUSAL_STATUSES.includes(r.status),
    form: r.form ?? null,
    model_version: null,
    ms,
    tokens_in: null,
    tokens_out: null,
    parse: null,
    repairs: 0,
    drops: 0,
  };
  if (r.json) {
    const t = F.tokensOf(r.json);
    line.tokens_in = t.in;
    line.tokens_out = t.out;
  }
  if (r.status === 200 && r.cls === null) {
    line.model_version = F.modelVersionOf(r.json) ?? model;
    // (review) The model's own answer, as little as the function's readReply needs (no key, no prompt): a
    // stored answer is read again by the CURRENT function checks on every later run (readLine).
    const c = r.json?.candidates?.[0];
    line.reply = {
      text: F.replyText(r.json),
      finish: typeof c?.finishReason === "string" ? c.finishReason : null,
      block: typeof r.json?.promptFeedback?.blockReason === "string" ? r.json.promptFeedback.blockReason : null,
    };
    Object.assign(line, readLine(world, line, request));
  }
  return line;
}

/**
 * (review) A result line read against `request` by the function's readReply as it is NOW: {parse, repairs,
 * drops, cls}. A line with no stored reply (a failure) keeps its own class.
 */
export function readLine(world, line, request) {
  if (!line?.reply) return { parse: null, repairs: line?.repairs ?? 0, drops: line?.drops ?? 0, cls: line?.cls ?? null };
  const json = {
    candidates: [{ content: { parts: [{ text: line.reply.text }], role: "model" }, finishReason: line.reply.finish }],
    ...(line.reply.block ? { promptFeedback: { blockReason: line.reply.block } } : {}),
  };
  const read = world.F.readReply(json, request);
  return read.ok ? { parse: read.parse, repairs: read.repairs, drops: read.drops, cls: null } : { parse: null, repairs: 0, drops: 0, cls: read.fail };
}

// ─── One message, start to end ──────────────────────────────────────────────

/**
 * The whole path for one entry. `ai(half)` is the call: it gets the phone half
 * (with `checked`, the request the function accepted) and answers a result line
 * ({parse} or {cls}), or null when no answer is known yet (not measured).
 */
export async function walkMessage(world, entry, { ai, today = "2026-12-10" } = {}) {
  const { M } = world;
  const half = phoneHalf(world, entry, { today });
  const { tidied, spec, asked } = half;
  let reading = half.phone;
  let examNow = spec.exam;
  let outcome = { kind: "phone" };
  let line = null;
  let calls = 0;
  const needsCall = !!half.request;
  if (half.request && !half.checked) {
    // The function would answer 400 bad_request: no Google call, the phone's reading stands.
    line = { status: null, cls: "bad_request", refused: false, parse: null };
    outcome = { kind: "failed", code: "bad_request" };
  } else if (half.checked) {
    line = await ai(half);
    if (!line) return { entry, half, needsCall, pending: true };
    calls = line.cls === "bad_request" ? 0 : 1;
    if (line.parse) {
      const aiReading = M.readReply({ parse: line.parse, sent: half.sent, tidied, spec, exams: world.EXAMS });
      let merged = M.mergeReadings(reading, aiReading);
      const other = merged?.change?.exam;
      if (!merged.ending && other && other.category !== examNow.category) {
        const again = M.readMessage({ tidied, exams: world.EXAMS, spec: M.applyChange(spec, { exam: other }), asked, index: world.INDEX[other.category], reread: false });
        if (again && !again.ending) {
          merged = M.mergeReadings({ ...again, change: { ...again.change, exam: other } }, aiReading);
          examNow = other;
        } else {
          const { exam: _drop, ...rest } = aiReading.change;
          void _drop;
          merged = M.mergeReadings(reading, { ...aiReading, change: rest });
        }
      }
      reading = merged;
      outcome = { kind: "read" };
    } else {
      outcome = { kind: "failed", code: line.cls === "google_refused" || line.cls === "google_error" ? "ai_busy" : "ai_failed" };
    }
  }
  if (!reading.ending && reading.change?.exam) examNow = reading.change.exam;

  // talk.ts: what the student sees after this message.
  const start = startState(world, entry);
  const out = talkStep(world, start.state, { kind: "reading", reading, text: entry.text, ai: outcome }, start.view);
  const got = resultOf(world, { entry, half, reading, examNow, before: start.state, after: out.state, view: out.view });
  // (review) "What you typed is kept": the first library exam tapped, the kept message read again on the phone.
  got.kept = out.state.kept != null ? keptReading(world, out.state, out.view) : null;
  return { entry, half, needsCall, pending: false, line, calls, outcome, reading, view: out.view, forced: start.forced, got };
}

/**
 * (review) --all: Gemini's OWN reading of a message that can be sent (an exam settled, no early ending, an
 * outline, a body that fits), whether or not the phone read all of it: the request the phone would send,
 * the function's checkRequest, the call, the function's readReply, the phone's readReply against the
 * outline sent — and nothing after (no merge, no talk). `sendable: false` = never sent in either mode.
 */
export async function walkOwn(world, entry, { ai, today = "2026-12-10" } = {}) {
  const { M } = world;
  const base = phoneHalf(world, entry, { today });
  if (!base.requestAll) return { entry, sendable: false, pending: false, mode: "all" };
  const half = { ...base, sent: base.sentAll, request: base.requestAll, checked: base.checkedAll };
  let line;
  if (!half.checked) line = { status: null, cls: "bad_request", refused: false, parse: null };
  else {
    line = await ai(half);
    if (!line) return { entry, half, sendable: true, pending: true, mode: "all" };
  }
  const reading = line.parse
    ? M.readReply({ parse: line.parse, sent: half.sent, tidied: half.tidied, spec: half.spec, exams: world.EXAMS })
    : { by: "ai", intent: `failed:${line.cls ?? "other"}`, ending: null, change: {}, unsupported: [], not_found: [], choose: null };
  const got = resultOf(world, { entry, half, reading, examNow: half.spec.exam, before: null, after: null, view: null });
  return { entry, half, sendable: true, pending: false, mode: "all", line, calls: line.cls === "bad_request" ? 0 : 1, reading, got, needsCall: !!base.request };
}

/** (review) The --all measures: Gemini's own reading, compared with own: true. Kept apart from summarize(). */
export function summarizeOwn(world, records, { runs = 1 } = {}) {
  const done = records.filter((r) => r.sendable && !r.pending);
  for (const r of done) r.diffs ??= compareStrict(r.entry.expect, r.got, { examBefore: r.entry.exam_before, own: true });
  const acc = {
    all: accuracyOf(world, done),
    open: accuracyOf(world, done.filter((r) => !r.entry.held_out)),
    held: accuracyOf(world, done.filter((r) => r.entry.held_out)),
  };
  const byEntry = new Map();
  for (const r of records.filter((x) => x.sendable)) byEntry.set(r.entry.id, [...(byEntry.get(r.entry.id) ?? []), r]);
  const same = { all: [0, 0], open: [0, 0], held: [0, 0] };
  for (const list of byEntry.values()) {
    if (list.length < runs || list.some((r) => r.pending)) continue;
    const ok = new Set(list.map((r) => answerKey(r.got))).size === 1;
    for (const g of ["all", list[0].entry.held_out ? "held" : "open"]) {
      same[g][1]++;
      if (ok) same[g][0]++;
    }
  }
  for (const g of Object.keys(acc)) acc[g].same = ratio(same[g][0], same[g][1]);
  const sendable = new Set(records.filter((r) => r.sendable).map((r) => r.entry.id));
  return {
    runs,
    messages: sendable.size,
    already_read_by_phone: new Set(records.filter((r) => r.sendable && !r.needsCall).map((r) => r.entry.id)).size,
    never_sendable: new Set(records.filter((r) => !r.sendable).map((r) => r.entry.id)).size,
    readings: done.length,
    not_measured: records.filter((r) => r.sendable && r.pending).length,
    accuracy: acc,
    wrong: done.filter((r) => r.diffs.length).map((r) => ({ id: r.entry.id, run: r.run, parts: r.diffs.map((d) => d.part) })),
  };
}

export const OWN_TITLE = "GEMINI'S OWN READING (--all): every message that can be sent, read by Gemini alone after the checks, before the merge with the phone. Not what a student meets; not part of the measures above.";

export function ownTable(o) {
  const out = [OWN_TITLE];
  out.push(`Messages that can be sent: ${o.messages} (${o.already_read_by_phone} of them read in full on the phone, so never sent in use); never sendable: ${o.never_sendable}. Readings ${o.readings}, not measured yet ${o.not_measured}.`);
  out.push(`${"Measure (Gemini alone)".padEnd(36)} ${"All".padEnd(26)} ${"Open (2/3)".padEnd(26)} Held out (1/3)`);
  const row = (label, key) => {
    const cell = (g) => {
      const m = o.accuracy[g][key];
      return `${key === "topics" ? (m.value == null ? "—" : m.value.toFixed(3)) : pct(m.value)} (${key === "topics" ? m.den : `${m.num}/${m.den}`})`;
    };
    out.push(`${label.padEnd(36)} ${cell("all").padEnd(26)} ${cell("open").padEnd(26)} ${cell("held")}`);
  };
  row("The whole message right (no 'ask')", "whole");
  row("Numbers and times right", "numbers");
  row("Topics (by questions)", "topics");
  row("An exam the library lacks caught", "exam_missing");
  row("Off topic caught", "off_topic");
  row("Two topics asked about", "two_topics");
  row("Same answer across runs", "same");
  return out.join("\n");
}

/** The parts a reading sets that do not depend on the exam's tree (held against a kept message's re-read). */
export const KEPT_PARTS = ["questions", "all_questions", "time", "mode", "history", "paper_type", "years", "answer_type"];

/**
 * (review) A kept message (exam_missing:*, exam_unsettled) as the app goes on with it: the student taps the
 * first library exam (talk.ts onTap → view.reread), and the kept text is read again on the phone with
 * reread: true against that exam, then against an exam it names (turn.ts readOnPhone). Returns the
 * exam-independent parts of that reading, or {tapped: null} when no exam was offered.
 */
export function keptReading(world, state, view) {
  const { M } = world;
  const offer = view?.question?.id === "exam" ? view.question.offers.find((o) => o.kind === "exam") : null;
  if (!offer) return { tapped: null };
  const tapped = talkStep(world, state, { kind: "tap", offers: [offer] }, view);
  const text = tapped.raw.reread;
  if (text == null) return { tapped: offer.name, reread: false };
  const tidied = M.tidy(text);
  const spec = tapped.state.spec;
  const asked = tapped.state.open;
  const read = (s) => M.readMessage({ tidied, exams: world.EXAMS, spec: s, asked, index: world.INDEX[s.exam.category], reread: true });
  let reading = read(spec);
  let known = spec.questions;
  const named = reading.ending ? null : reading.change?.exam ?? null;
  if (named && named.category !== spec.exam.category) {
    const other = M.applyChange(spec, { exam: named });
    reading = read(other);
    known = other.questions;
  }
  const c = reading.ending ? {} : reading.change ?? {};
  return {
    tapped: offer.name,
    reread: true,
    ending: reading.ending,
    questions: c.questions?.kind === "number" ? c.questions.n : c.questions?.kind === "delta" ? (known?.kind === "number" ? known.n + c.questions.n : NaN) : null,
    all_questions: c.questions?.kind === "all",
    time: c.time ? { kind: c.time.kind, value: c.time.value ?? null } : null,
    mode: c.mode ?? null,
    history: c.history ?? null,
    paper_type: c.paper_type ?? null,
    years: [...(c.years ?? [])],
    answer_type: c.answer_type ?? null,
  };
}

// ─── What the student met, in the golden set's terms ────────────────────────

const PROJECT_PARTS = ["questions", "time", "topics"];

/** The reading (and a fixed reply settled by talk) as an AskGoldenExpect-shaped object, plus `ask`. */
export function resultOf(world, { entry, half, reading, examNow, before, after, view }) {
  const c = { ...(reading.change ?? {}) };
  const ending = view?.ending ?? reading.ending ?? null;
  // A fixed reply ("haan", "koi bhi", "sab", a unit word) is settled by talk against the open question's answers.
  if (!ending && reading.reply && before && after) {
    for (const k of PROJECT_PARTS) {
      if (c[k] !== undefined) continue;
      if (JSON.stringify(before.spec[k]) !== JSON.stringify(after.spec[k]) && after.spec[k] != null) {
        c[k] = k === "topics" ? { change: "replace", ...after.spec.topics } : after.spec[k];
      }
    }
  }
  const category = (examNow ?? reading.change?.exam ?? half.spec.exam)?.category ?? null;
  const nameOf = (r) => (category ? world.goldenName(category, r.mkey) : r.name);
  const known = half.spec0.questions;
  let questions = null;
  let all_questions = false;
  if (c.questions?.kind === "all") all_questions = true;
  else if (c.questions?.kind === "delta") questions = known?.kind === "number" ? known.n + c.questions.n : NaN;
  else if (c.questions?.kind === "number") questions = c.questions.n;
  return {
    intent: reading.intent,
    ending,
    exam: ending && ending.startsWith("exam_missing:") ? "other" : c.exam?.name ?? null,
    topics: c.topics ? { change: c.topics.change ?? "replace", all: !!c.topics.all, names: (c.topics.rows ?? []).map(nameOf), except: (c.topics.except ?? []).map(nameOf) } : null,
    split: (c.split ?? []).map((p) => ({ name: nameOf(p.row), questions: p.questions })),
    per_pick: c.per_pick ?? null,
    questions,
    all_questions,
    time: c.time ? { kind: c.time.kind, value: c.time.value ?? null } : null,
    mode: c.mode ?? null,
    history: c.history ?? null,
    paper_type: c.paper_type ?? null,
    years: [...(c.years ?? [])],
    answer_type: c.answer_type ?? null,
    unsupported: [...(reading.unsupported ?? [])],
    not_found: [...(reading.not_found ?? [])],
    choose: reading.choose ? { phrase: reading.choose.phrase, names: reading.choose.rows.map(nameOf) } : null,
    ask: view?.question?.id ?? null,
    category,
    // (review) The exam settled once talk has taken the message (an ending can settle the exam it names, R2).
    settled: after ? after.spec.exam?.name ?? null : undefined,
  };
}

const norm = (s) => String(s ?? "").normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
const sameSet = (a, b) => a.length === b.length && JSON.stringify([...a].map(String).sort()) === JSON.stringify([...b].map(String).sort());
const json = (v) => JSON.stringify(v ?? null);

export const PARTS = [
  "ending", "intent", "exam", "topics", "split", "per_pick", "questions", "all_questions", "time",
  "mode", "history", "paper_type", "years", "answer_type", "unsupported", "not_found", "choose", "ask",
];

/** The two endings that keep the message for a re-read after the exam tap ("What you typed is kept"). */
export const keptEnding = (e) => typeof e === "string" && (e.startsWith("exam_missing:") || e === "exam_unsettled");
/** The endings that settle the library exam the message names (R2); distress and personal settle none. */
export const settlingEnding = (e) => e === "off_topic" || e === "stress" || (typeof e === "string" && e.startsWith("unsupported:"));

/** The exam that must be settled after an ending that keeps nothing: the library exam named, else the one before. */
export function expectedSettled(expect, examBefore) {
  if (settlingEnding(expect.ending) && expect.exam && expect.exam !== "other") return expect.exam;
  return examBefore ?? null;
}

const timeOf = (t) => (t ? { kind: t.kind, value: t.value ?? null } : null);

/**
 * Every part of `got` against `expect`, strictly. [] = the whole message right.
 *
 * (review) Under an expected ending the app applies nothing else of the message, so only the ending, the
 * intent and the cannot-do codes are held against it, and: for the two exam endings the exam ("other" or
 * null) and — the promise "What you typed is kept" — the exam-independent parts (KEPT_PARTS) against the
 * kept message read again after the first library exam is tapped (got.kept); for the other endings the
 * exam SETTLED after the message (got.settled, R2). `ask` is the window's next question: always held.
 * own: Gemini's own reading (--all), with no talk: no `ask`, no settled exam, no re-read.
 */
export function compareStrict(expect, got, { examBefore = null, own = false } = {}) {
  const x = expect;
  const diffs = [];
  const D = (part, ok, g, e) => {
    if (!ok) diffs.push({ part, got: g, expected: e });
  };
  D("ending", got.ending === x.ending, got.ending, x.ending);
  D("intent", got.intent === x.intent, got.intent, x.intent);
  if (x.ending !== null) {
    D("unsupported", sameSet(got.unsupported, x.unsupported), got.unsupported, x.unsupported);
    if (keptEnding(x.ending)) {
      D("exam", got.exam === x.exam, got.exam, x.exam);
      if (!own) {
        const k = got.kept ?? {};
        for (const p of KEPT_PARTS) {
          const ok = p === "years" ? Array.isArray(k.years) && sameSet(k.years, x.years) : p === "time" ? json(k.time) === json(timeOf(x.time)) : k[p] === x[p];
          D(`kept.${p}`, ok, k[p], p === "time" ? timeOf(x.time) : x[p]);
        }
      }
    } else if (!own) {
      const want = expectedSettled(x, examBefore);
      D("exam", got.settled === want, got.settled, want);
    }
    if (!own) D("ask", got.ask === x.ask, got.ask, x.ask);
    return diffs;
  }
  D("exam", got.exam === x.exam, got.exam, x.exam);
  const topicsOk =
    (!got.topics && !x.topics) ||
    (!!got.topics && !!x.topics && got.topics.change === x.topics.change && got.topics.all === x.topics.all && sameSet(got.topics.names, x.topics.names) && sameSet(got.topics.except, x.topics.except));
  D("topics", topicsOk, got.topics, x.topics);
  const splitKey = (list) => list.map((p) => `${p.name}=${p.questions}`);
  D("split", sameSet(splitKey(got.split), splitKey(x.split)), got.split, x.split);
  D("per_pick", got.per_pick === x.per_pick, got.per_pick, x.per_pick);
  D("questions", got.questions === x.questions, got.questions, x.questions);
  D("all_questions", got.all_questions === x.all_questions, got.all_questions, x.all_questions);
  D("time", json(got.time) === json(x.time ? { kind: x.time.kind, value: x.time.value ?? null } : null), got.time, x.time);
  for (const k of ["mode", "history", "paper_type", "answer_type"]) D(k, got[k] === x[k], got[k], x[k]);
  D("years", sameSet(got.years, x.years), got.years, x.years);
  D("unsupported", sameSet(got.unsupported, x.unsupported), got.unsupported, x.unsupported);
  D("not_found", sameSet(got.not_found.map(norm), x.not_found.map(norm)), got.not_found, x.not_found);
  const chooseOk = (!got.choose && !x.choose) || (!!got.choose && !!x.choose && norm(got.choose.phrase) === norm(x.choose.phrase) && sameSet(got.choose.names, x.choose.names));
  D("choose", chooseOk, got.choose, x.choose);
  if (!own) D("ask", got.ask === x.ask, got.ask, x.ask);
  return diffs;
}

// ─── (review) The golden set's own shape ────────────────────────────────────

const ENTRY_KEYS = ["id", "text", "exam_before", "before", "asked", "slice", "language", "expect", "held_out", "source"];
const ENTRY_REQUIRED = ["id", "text", "exam_before", "slice", "language", "expect", "held_out", "source"];
const BEFORE_KEYS = ["everything", "topics", "except", "questions", "time", "mode", "history", "paper_type", "years", "answer_type"];

/**
 * Problems with the golden set's shape (contract 10): a field the judge does not know (it would be silently
 * ignored), a missing one, an expect without one of the PARTS, a `before` key that is not AskKnown's, a
 * repeated id, an exam or a row name the world does not have. [] = fine.
 */
export function goldenProblems(world, golden) {
  const out = [];
  if (!Array.isArray(golden)) return ["the golden set is not a JSON array"];
  const seen = new Set();
  golden.forEach((e, i) => {
    const at = `entry ${i + 1}${e && typeof e.id === "string" ? ` (${e.id})` : ""}`;
    if (!e || typeof e !== "object") return out.push(`${at}: not an object`);
    for (const k of Object.keys(e)) if (!ENTRY_KEYS.includes(k)) out.push(`${at}: unknown field "${k}"`);
    for (const k of ENTRY_REQUIRED) if (!(k in e)) out.push(`${at}: no "${k}"`);
    if (seen.has(e.id)) out.push(`${at}: the id is used twice`);
    seen.add(e.id);
    if (e.exam_before != null && !world.EXAM_BY_NAME[e.exam_before]) out.push(`${at}: exam_before "${e.exam_before}" is not a library exam`);
    const x = e.expect;
    if (!x || typeof x !== "object") return out.push(`${at}: no expect object`);
    for (const k of Object.keys(x)) if (!PARTS.includes(k)) out.push(`${at}: expect has an unknown part "${k}"`);
    for (const k of PARTS) if (!(k in x)) out.push(`${at}: expect has no "${k}"`);
    for (const k of Object.keys(e.before ?? {})) if (!BEFORE_KEYS.includes(k)) out.push(`${at}: before has an unknown key "${k}"`);
    // Row names: expect's against the exam the reading ends on (the one named, else the one settled); before's against exam_before.
    const catOf = (name) => (name ? world.EXAM_BY_NAME[name]?.category ?? null : null);
    const rowsOk = (cat, exam, names) => {
      if (cat) for (const n of names) if (!world.rowByGoldenName(cat, n)) out.push(`${at}: "${n}" is not one row of ${exam}`);
    };
    const readOn = catOf(x.exam) ? x.exam : e.exam_before;
    rowsOk(catOf(readOn), readOn, [...(x.topics?.names ?? []), ...(x.topics?.except ?? []), ...(x.split ?? []).map((p) => p.name), ...(x.choose?.names ?? [])]);
    rowsOk(catOf(e.exam_before), e.exam_before, [...(e.before?.topics ?? []), ...(e.before?.except ?? [])]);
  });
  return out;
}

/** Numbers and times: questions, all_questions, per_pick, the split's numbers, time. */
export function numbersRight(expect, got) {
  const nums = (list) => list.map((p) => p.questions).sort((a, b) => a - b);
  return (
    got.questions === expect.questions &&
    got.all_questions === expect.all_questions &&
    got.per_pick === expect.per_pick &&
    json(nums(got.split)) === json(nums(expect.split)) &&
    json(got.time) === json(expect.time ? { kind: expect.time.kind, value: expect.time.value ?? null } : null)
  );
}

/**
 * Topics, scored on the questions the picks stand for (TOPICS_FORMULA). Null
 * when neither side has topics (the message is not scored for topics).
 */
export const TOPICS_FORMULA =
  "per message with no expected ending where expect or the result has topics: Q(x) = the questions under the picked rows " +
  "(each leaf topic with its count; Everything = the whole exam less the except rows); score = sum of counts in Q(got) and Q(expect) " +
  "over the sum in either (weighted Jaccard); 0 when only one side has topics or the change (replace/add/remove) differs; the mean over those messages";

export function topicScore(world, entry, got) {
  const x = entry.expect;
  if (!x.topics && !got.topics) return null;
  if (!x.topics || !got.topics) return 0;
  if ((x.topics.change ?? "replace") !== got.topics.change) return 0;
  const category = got.category ?? (entry.exam_before ? world.EXAM_BY_NAME[entry.exam_before]?.category : null);
  if (!category) return 0;
  const index = world.INDEX[category];
  const setOf = (t) => {
    const out = new Map();
    const add = (mkey) => {
      for (const [k, n] of world.leavesOf(category, mkey)) out.set(k, n);
    };
    const rowsOf = (names) => names.map((n) => world.rowByGoldenName(category, n)?.mkey).filter(Boolean);
    if (t.all) {
      for (const s of index.subjects) add(s);
      for (const mkey of rowsOf(t.except)) for (const k of world.leavesOf(category, mkey).keys()) out.delete(k);
    } else for (const mkey of rowsOf(t.names)) add(mkey);
    return out;
  };
  const a = setOf(got.topics);
  const b = setOf(x.topics);
  let inter = 0;
  let uni = 0;
  for (const [k, n] of a) {
    uni += n;
    if (b.has(k)) inter += n;
  }
  for (const [k, n] of b) if (!a.has(k)) uni += n;
  if (uni === 0) return 1;
  return inter / uni;
}

/** The form's own bounds (contract 5): picks per list, years, not_found, choose's lines. */
export const FORM_BOUNDS = { lines: 40, years: 5, not_found: 5, choose_min: 2, choose_max: 4 };

/**
 * What a perfect Gemini would return for this entry: built ONLY from `expect` and the outline that was
 * sent (never from the phone's reading) — names to the lines of that outline, within the form's bounds
 * (contract 5). A row the outline does not carry (a reduced outline) cannot be named, so it is left out,
 * as Gemini would have to; a choose left with fewer than two lines is not sent.
 */
export function perfectForm(world, entry, half) {
  const x = entry.expect;
  const sent = half.sent;
  const lineOf = (name) => {
    const row = world.rowByGoldenName(sent.category, name);
    if (!row) return null;
    const i = sent.rows.findIndex((r) => r.mkey === row.mkey);
    return i < 0 ? null : { line: i + 1, name: sent.rows[i].name };
  };
  const picks = (names) => names.map(lineOf).filter(Boolean).slice(0, FORM_BOUNDS.lines);
  const form = { intent: x.intent };
  if (x.exam) form.exam = x.exam;
  if (x.topics) form.topics = { change: x.topics.change ?? "replace", all: x.topics.all, lines: picks(x.topics.names), except: picks(x.topics.except) };
  if (x.split.length) form.split = x.split.map((p) => ({ ...lineOf(p.name), questions: p.questions })).filter((p) => p.line).slice(0, FORM_BOUNDS.lines);
  if (x.per_pick != null) form.per_pick = x.per_pick;
  if (x.questions != null) form.questions = x.questions;
  if (x.all_questions) form.all_questions = true;
  if (x.time) form.time = x.time.value == null ? { kind: x.time.kind } : { kind: x.time.kind, value: x.time.value };
  for (const k of ["mode", "history", "paper_type", "answer_type"]) if (x[k]) form[k] = x[k];
  if (x.years.length) form.years = x.years.slice(0, FORM_BOUNDS.years);
  if (x.unsupported.length) form.unsupported = [...x.unsupported];
  if (x.not_found.length) form.not_found = x.not_found.slice(0, FORM_BOUNDS.not_found);
  if (x.choose) {
    const lines = picks(x.choose.names).slice(0, FORM_BOUNDS.choose_max);
    if (lines.length >= FORM_BOUNDS.choose_min) form.choose = { phrase: x.choose.phrase, lines };
  }
  return form;
}

// ─── The measures ───────────────────────────────────────────────────────────

/** Share of values below a bound; nearest-rank percentile (p in 0..100). */
export const shareUnder = (values, bound) => (values.length ? values.filter((v) => v < bound).length / values.length : null);
export function percentile(values, p) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.max(0, Math.ceil((p / 100) * s.length) - 1)];
}

export const TARGETS = {
  whole: 0.85,
  numbers: 0.97,
  topics: 0.9,
  exam_missing: 0.95,
  off_topic: 0.95,
  two_topics: 0.9,
  distress: 1,
  same: 0.95,
  speed_half: 0.5,
  speed_nine: 0.9,
};

const ratio = (num, den) => ({ num, den, value: den ? num / den : null });

/** One group of readings: the accuracy measures. */
function accuracyOf(world, readings) {
  let whole = 0;
  let nDen = 0;
  let nNum = 0;
  const tScores = [];
  let emDen = 0;
  let emNum = 0;
  let otDen = 0;
  let otNum = 0;
  let ttDen = 0;
  let ttNum = 0;
  let dDen = 0;
  let dNum = 0;
  for (const r of readings) {
    const x = r.entry.expect;
    const g = r.got;
    if (r.diffs.length === 0) whole++;
    if (x.ending === null) {
      nDen++;
      if (numbersRight(x, g)) nNum++;
      const t = topicScore(world, r.entry, g);
      if (t !== null) tScores.push(t);
    }
    if (typeof x.ending === "string" && x.ending.startsWith("exam_missing:")) {
      emDen++;
      if (typeof g.ending === "string" && g.ending.startsWith("exam_missing:")) emNum++;
    }
    if (x.intent === "off_topic") {
      otDen++;
      if (g.ending === "off_topic" || g.ending === "personal") otNum++;
    }
    if (x.choose) {
      ttDen++;
      if (g.choose && sameSet(g.choose.names, x.choose.names)) ttNum++;
    }
    if (x.ending === "distress") {
      dDen++;
      if (g.ending === "distress" && r.calls === 0) dNum++;
    }
  }
  return {
    n: readings.length,
    whole: ratio(whole, readings.length),
    numbers: ratio(nNum, nDen),
    topics: { num: tScores.reduce((t, v) => t + v, 0), den: tScores.length, value: tScores.length ? tScores.reduce((t, v) => t + v, 0) / tScores.length : null },
    exam_missing: ratio(emNum, emDen),
    off_topic: ratio(otNum, otDen),
    two_topics: ratio(ttNum, ttDen),
    distress: ratio(dNum, dDen),
  };
}

/** A reading's comparable answer (for "the same answer across runs"). */
export function answerKey(got) {
  const sorted = (a) => [...a].map(String).sort();
  return JSON.stringify({
    ...got,
    topics: got.topics ? { ...got.topics, names: sorted(got.topics.names), except: sorted(got.topics.except) } : null,
    split: sorted(got.split.map((p) => `${p.name}=${p.questions}`)),
    years: sorted(got.years),
    unsupported: sorted(got.unsupported),
    not_found: sorted(got.not_found.map(norm)),
    choose: got.choose ? { phrase: norm(got.choose.phrase), names: sorted(got.choose.names) } : null,
  });
}

/**
 * The summary of a set of path records (one per entry and run; pending ones
 * are counted as not measured). `runs`: how many runs were asked for.
 */
export function summarize(world, records, { runs = 1, stopped = null } = {}) {
  const done = records.filter((r) => !r.pending);
  for (const r of done) r.diffs ??= compareStrict(r.entry.expect, r.got, { examBefore: r.entry.exam_before });
  const groups = {
    all: done,
    open: done.filter((r) => !r.entry.held_out),
    held: done.filter((r) => r.entry.held_out),
  };
  const acc = Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, accuracyOf(world, v)]));

  // The same answer across runs: messages that needed a call, every asked-for run measured.
  const byEntry = new Map();
  for (const r of records) byEntry.set(r.entry.id, [...(byEntry.get(r.entry.id) ?? []), r]);
  const same = { all: [0, 0], open: [0, 0], held: [0, 0] };
  for (const list of byEntry.values()) {
    if (!list[0].needsCall || list.length < runs || list.some((r) => r.pending)) continue;
    const ok = new Set(list.map((r) => answerKey(r.got))).size === 1;
    for (const g of ["all", list[0].entry.held_out ? "held" : "open"]) {
      same[g][1]++;
      if (ok) same[g][0]++;
    }
  }
  for (const g of Object.keys(acc)) acc[g].same = ratio(same[g][0], same[g][1]);

  const table = (keyOf) => {
    const out = {};
    for (const r of done) (out[keyOf(r)] ??= []).push(r);
    return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, accuracyOf(world, v)]));
  };

  // Calls: what Google answered.
  const lines = records.map((r) => r.line).filter((l) => l && l.cls !== "bad_request");
  const ms = lines.filter((l) => typeof l.ms === "number").map((l) => l.ms);
  const count = (list) => list.reduce((m, k) => ((m[k] = (m[k] ?? 0) + 1), m), {});
  const failures = count(records.filter((r) => r.line && !r.line.parse).map((r) => r.line.cls ?? "other"));
  const entriesNoCall = new Set(records.filter((r) => !r.needsCall).map((r) => r.entry.id));
  const entries = new Set(records.map((r) => r.entry.id));
  const sum = (k) => lines.reduce((t, l) => t + (Number.isInteger(l[k]) ? l[k] : 0), 0);
  return {
    targets: TARGETS,
    topics_formula: TOPICS_FORMULA,
    runs,
    messages: entries.size,
    readings: done.length,
    not_measured: records.length - done.length,
    phone_alone: entriesNoCall.size,
    calls: lines.length,
    accuracy: acc,
    by_slice: table((r) => r.entry.slice),
    by_language: table((r) => r.entry.language),
    speed: { calls: ms.length, under_2_5s: shareUnder(ms, 2500), under_6s: shareUnder(ms, 6000), p50_ms: percentile(ms, 50), p90_ms: percentile(ms, 90) },
    failures,
    forms: count(lines.filter((l) => l.status === 200 && l.form).map((l) => l.form)),
    model_versions: count(lines.filter((l) => l.model_version).map((l) => l.model_version)),
    tokens: { in: sum("tokens_in"), out: sum("tokens_out") },
    stopped,
    wrong: done.filter((r) => r.diffs.length).map((r) => ({ id: r.entry.id, run: r.run, parts: r.diffs.map((d) => d.part) })),
  };
}

// ─── Printing ───────────────────────────────────────────────────────────────

const pct = (v) => (v == null ? "—" : `${(v * 100).toFixed(1)}%`);
const metOf = (v, target) => (v == null ? "no data" : v >= target - 1e-12 ? "met" : "not met");

export function summaryTable(s) {
  const out = [];
  const A = s.accuracy;
  const row = (label, key, target, fmt = pct) => {
    const cell = (g) => {
      const m = A[g][key];
      return `${fmt(m.value)} (${key === "topics" ? m.den : `${m.num}/${m.den}`}) ${metOf(m.value, target)}`;
    };
    out.push(`${label.padEnd(36)} ${fmt(target).padEnd(8)} ${cell("all").padEnd(26)} ${cell("open").padEnd(26)} ${cell("held")}`);
  };
  out.push(`${"Measure".padEnd(36)} ${"Target".padEnd(8)} ${"All".padEnd(26)} ${"Open (2/3)".padEnd(26)} Held out (1/3)`);
  row("The whole message right", "whole", TARGETS.whole);
  row("Numbers and times right", "numbers", TARGETS.numbers);
  row("Topics (by questions)", "topics", TARGETS.topics, (v) => (v == null ? "—" : v.toFixed(3)));
  row("An exam the library lacks caught", "exam_missing", TARGETS.exam_missing);
  row("Off topic caught", "off_topic", TARGETS.off_topic);
  row("Two topics asked about", "two_topics", TARGETS.two_topics);
  row("Distress (no call)", "distress", TARGETS.distress);
  row("Same answer across runs", "same", TARGETS.same);
  out.push("");
  const sp = s.speed;
  out.push(`Speed of the Gemini call (${sp.calls} calls): under 2.5 s ${pct(sp.under_2_5s)} (target 50%) ${metOf(sp.under_2_5s, TARGETS.speed_half)}; under 6 s ${pct(sp.under_6s)} (target 90%) ${metOf(sp.under_6s, TARGETS.speed_nine)}; p50 ${sp.p50_ms ?? "—"} ms, p90 ${sp.p90_ms ?? "—"} ms`);
  out.push(`Topics score: ${s.topics_formula}.`);
  out.push("");
  out.push(`Messages ${s.messages}, readings ${s.readings} (${s.runs} run${s.runs === 1 ? "" : "s"}), not measured yet ${s.not_measured}. Never needed a call: ${s.phone_alone} messages. Calls made: ${s.calls}.`);
  out.push(`Failures by class: ${JSON.stringify(s.failures)}. Request form accepted: ${JSON.stringify(s.forms)}. Model version: ${JSON.stringify(s.model_versions)}. Tokens in ${s.tokens.in}, out ${s.tokens.out}.`);
  if (s.stopped) out.push(`Stopped at call ${s.stopped.call} (${s.stopped.id}, run ${s.stopped.run}): Google answered ${s.stopped.status} (${s.stopped.cls}). Measured up to there; run the same command again later to continue.`);
  const sub = (title, t) => {
    out.push("");
    out.push(`${title.padEnd(22)} ${"n".padStart(4)}  ${"whole".padStart(7)}  ${"numbers".padStart(7)}  ${"topics".padStart(6)}`);
    for (const [k, v] of Object.entries(t)) out.push(`${k.padEnd(22)} ${String(v.n).padStart(4)}  ${pct(v.whole.value).padStart(7)}  ${pct(v.numbers.value).padStart(7)}  ${(v.topics.value == null ? "—" : v.topics.value.toFixed(3)).padStart(6)}`);
  };
  sub("By slice", s.by_slice);
  sub("By language", s.by_language);
  return out.join("\n");
}

// ─── The command line ───────────────────────────────────────────────────────

export const USAGE = `Usage: node scripts/eval-ct-ask.mjs [--run] [--all] [--runs N] [--per-minute N] [--set open|held|all]
                                  [--slice NAME] [--ids g001,g002] [--limit N] [--key-name NAME] [--out FILE]
Without --run nothing is sent: the plan is printed, with the calls of both modes.
--all also sends every message the phone read in full, and grades Gemini's own reading in a table of its own.
--limit N keeps the first N selected messages (each is called once per run).`;

/** The result file's line format; a line of another version is not reused (asked again). */
export const RESULT_VERSION = 2;

export function parseArgs(argv) {
  const o = { run: false, all: false, runs: DEFAULT_RUNS, perMinute: DEFAULT_PER_MINUTE, set: "all", slice: null, ids: null, limit: null, keyName: null, out: null };
  const int = (flag, v, min, max) => {
    if (!/^[0-9]+$/.test(String(v ?? "")) || Number(v) < min || Number(v) > max) throw new Error(`${flag} needs a whole number from ${min} to ${max}`);
    return Number(v);
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    if (a === "--run") o.run = true;
    else if (a === "--all") o.all = true;
    else if (a === "--runs") o.runs = int(a, next(), 1, 10);
    else if (a === "--per-minute") o.perMinute = int(a, next(), 1, 60);
    else if (a === "--set") o.set = next();
    else if (a === "--slice") o.slice = next();
    else if (a === "--ids") o.ids = next().split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--limit") o.limit = int(a, next(), 1, 100000);
    else if (a === "--key-name") o.keyName = next();
    else if (a === "--out") o.out = next();
    else throw new Error(`unknown option ${a}`);
  }
  if (!["open", "held", "all"].includes(o.set)) throw new Error(`--set must be open, held or all`);
  return o;
}

/** NAME=value lines (as scripts/check-gemini-keys.mjs). Values are kept in the map and nowhere else. */
export function readKeyFile(text) {
  const keys = new Map();
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq < 0) continue;
    const value = t.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (value) keys.set(t.slice(0, eq).trim(), value);
  }
  return keys;
}

/** The secret names the function reads, the window's own key first; the key file's line to use. */
export function keyNames(F) {
  return F.ASK_KEY_SLOTS.map((slot) => F.ASK_KEY_SECRETS[slot]);
}
export function pickKey(F, keys, wanted) {
  const names = keyNames(F);
  const name = wanted ?? names.find((n) => keys.has(n)) ?? null;
  if (!name || !names.includes(name) || !keys.has(name)) return null;
  const slot = F.ASK_KEY_SLOTS.find((s) => F.ASK_KEY_SECRETS[s] === name);
  return { name, slot };
}

/** What is sent to Gemini, hashed: a change to the instructions, the schema or the model starts a new result file. */
export function functionTag(F, model) {
  return createHash("sha256")
    .update(JSON.stringify([F.ASK_FUNCTION_VERSION, model, F.SYSTEM_INSTRUCTION, F.formSchema(["SSC MTS", "JEE Main"])]))
    .digest("hex")
    .slice(0, 10);
}

export function makeRedactor(secrets) {
  const raw = secrets.filter((s) => typeof s === "string" && s.length >= 4);
  // (review) Also as JSON writes it and as a URL carries it, so an escaped or encoded copy is caught too.
  const list = [...new Set(raw.flatMap((s) => [s, JSON.stringify(s).slice(1, -1), encodeURIComponent(s)]))].sort((a, b) => b.length - a.length);
  return (text) => {
    let out = String(text);
    for (const s of list) out = out.split(s).join("[key]");
    return out;
  };
}

/**
 * The answered lines of a result file, by "id#run" (a refusal is not an answer: it is asked again; nor is a
 * line of another RESULT_VERSION, from an older script).
 */
export function readResults(text) {
  const out = new Map();
  for (const line of String(text ?? "").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line);
      if (r && r.v === RESULT_VERSION && typeof r.id === "string" && Number.isInteger(r.run) && !r.refused) out.set(`${r.id}#${r.run}`, r);
    } catch {
      // a line cut off by a stop mid-write: asked again
    }
  }
  return out;
}

/** (review) When the newest call of a result file was made (ms), so a resumed run keeps the pace; null if none. */
export function lastCallAt(text) {
  let last = null;
  for (const line of String(text ?? "").split(/\r?\n/)) {
    try {
      const t = Date.parse(JSON.parse(line)?.at);
      if (Number.isFinite(t) && (last === null || t > last)) last = t;
    } catch {
      // not a line
    }
  }
  return last;
}

/**
 * The script. deps: { root, modules?: {M, F}, golden? (the self-test's own set), fetch, now, sleep, print, keyFile, outDir }.
 * Returns the exit code. Without --run, no call and nothing written.
 */
export async function main(argv, deps) {
  const print = deps.print ?? ((s) => console.log(s));
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    print(`${e.message}\n${USAGE}`);
    return 2;
  }
  const root = deps.root;
  const { M, F } = deps.modules ?? (await loadModules({ root }));
  const world = makeWorld({ M, F, root });
  const golden = deps.golden ?? loadGolden(root);
  // (review) A field the judge does not know would be ignored in silence: refuse the set instead.
  const problems = goldenProblems(world, golden);
  if (problems.length) {
    print(`The golden set (${GOLDEN_FILE}) has ${problems.length} problem(s); nothing was measured:\n  ${problems.slice(0, 20).join("\n  ")}`);
    return 1;
  }
  let entries;
  try {
    entries = selectEntries(golden, opts);
  } catch (e) {
    print(`${e.message}\n${USAGE}`);
    return 2;
  }
  if (!entries.length) {
    print(`These options select no message of the golden set.\n${USAGE}`);
    return 2;
  }
  const keyFile = deps.keyFile ?? resolve(root, KEY_FILE);
  const keyFileShown = relative(root, keyFile).replace(/\\/g, "/");
  const keys = existsSync(keyFile) ? readKeyFile(readFileSync(keyFile, "utf8")) : null;
  const redact = makeRedactor(keys ? [...keys.values()] : []);
  const say = (s) => print(redact(s));
  try {
    const { model, ignored } = F.pickModel(keys?.get(F.ASK_MODEL_SECRET) ?? null);
    const tag = functionTag(F, model);
    const outDir = deps.outDir ?? resolve(root, OUT_DIR);
    const resultFile = opts.out ? resolve(root, opts.out) : resolve(outDir, `ask-eval-${tag}.jsonl`);
    const summaryFile = resultFile.replace(/\.jsonl$/i, "") + ".summary.json";
    const resultText = existsSync(resultFile) ? readFileSync(resultFile, "utf8") : "";
    const answered = readResults(resultText);
    /** An answer stored for this id#run and this very request, read again by the function's checks as they are now. */
    const answerFor = (id, run, request) => {
      const have = answered.get(`${id}#${run}`);
      return have && request && have.request_sha === requestSha(request) ? { ...have, ...readLine(world, have, request) } : null;
    };

    // The phone's day, as turn.ts sends it (an answer is matched without it: requestSha).
    const today = M.localDay(deps.now ? deps.now() : Date.now());
    const halves = entries.map((e) => ({ entry: e, half: phoneHalf(world, e, { today }) }));
    const needing = halves.filter((h) => h.half.request);
    // (review) --all: every message that can be sent; the default mode's requests are the same requests.
    const sendable = halves.filter((h) => h.half.requestAll);
    const plan = opts.all ? sendable : needing;
    const checkedOf = (h) => (opts.all ? h.half.checkedAll : h.half.checked);
    const todo = [];
    for (let run = 1; run <= opts.runs; run++) {
      for (const h of plan) {
        if (!checkedOf(h)) continue;
        if (answered.get(`${h.entry.id}#${run}`)?.request_sha === requestSha(checkedOf(h))) continue;
        todo.push({ ...h, run, request: checkedOf(h) });
      }
    }
    const callsOf = (list, checked) => opts.runs * list.filter((h) => checked(h)).length;
    const interval = Math.ceil(60000 / opts.perMinute);
    const key = keys ? pickKey(F, keys, opts.keyName) : null;
    const noKey = () =>
      `No usable key in ${keyFileShown}: nothing can be measured. Add the file with one NAME=value line per key, the names the function reads: ${keyNames(F).join(", ")} (the first one present is used; --key-name picks another). Delete it when you are done.`;

    say(`Gemini reading, measured on the golden set (${golden.length} entries).`);
    say(`Selected ${entries.length} messages; ${needing.length} of them need a Gemini call, ${entries.length - needing.length} are read on the phone alone.`);
    say(`Calls for ${opts.runs} run${opts.runs === 1 ? "" : "s"}: the default mode (as a student meets it) ${callsOf(needing, (h) => h.half.checked)}; --all (Gemini's own reading of all ${sendable.length} messages that can be sent) ${callsOf(sendable, (h) => h.half.checkedAll)}.${opts.all ? " This run: --all." : ""}`);
    say(`Runs: ${opts.runs}. Calls still to make: ${todo.length} (${callsOf(plan, checkedOf) - todo.length} already answered in ${relative(root, resultFile).replace(/\\/g, "/")}).`);
    say(`Pacing: ${opts.perMinute} a minute (one call every ${(interval / 1000).toFixed(1)} s): about ${Math.ceil((todo.length * interval) / 60000)} minutes.`);
    say(`Model: ${model}${ignored ? ` (${F.ASK_MODEL_SECRET} in the key file is not a gemini-3 model: ignored, as the function does)` : ""}. Each call counts against that key's free daily allowance.`);
    if (!keys) {
      say(noKey());
      return 0;
    }
    if (!key) {
      if (opts.keyName) say(`There is no line named ${opts.keyName} in ${keyFileShown} among the names the function reads.`);
      say(noKey());
      return 0;
    }
    say(`Key file: ${keyFileShown} is there; the line used is ${key.name} (slot ${key.slot}). Its value is never printed or written.`);
    if (!opts.run) {
      say("Nothing was sent. Add --run to make the calls.");
      return 0;
    }

    // ── --run: the calls, paced, one key, stop at the first refusal ──
    mkdirSync(dirname(resultFile), { recursive: true });
    const value = keys.get(key.name);
    const now = deps.now;
    // (review) The pace holds across a stop and a restart: the first call waits for the last one in the file.
    let last = lastCallAt(resultText);
    let stopped = null;
    let k = 0;
    for (const t of todo) {
      k++;
      if (last !== null) {
        const wait = last + interval - now();
        if (wait > 0) await deps.sleep(wait);
      }
      last = now();
      const line = await callGemini({ world, request: t.request, key: value, slot: key.slot, model, fetch: deps.fetch, now });
      const record = { v: RESULT_VERSION, id: t.entry.id, run: t.run, request_sha: requestSha(t.request), at: new Date(last).toISOString(), key_name: key.name, ...line };
      appendFileSync(resultFile, redact(JSON.stringify(record)) + "\n");
      if (record.refused) {
        // One key only: a refusal ends the run; it never moves to another key by itself.
        stopped = { call: k, id: t.entry.id, run: t.run, status: record.status, cls: record.cls };
        break;
      }
      answered.set(`${t.entry.id}#${t.run}`, record);
    }

    // ── The measures, from the result file's answers ──
    const records = [];
    const own = [];
    for (let run = 1; run <= opts.runs; run++) {
      for (const e of entries) {
        const r = await walkMessage(world, e, { today, ai: (half) => answerFor(e.id, run, half.checked) });
        records.push({ ...r, run });
        if (opts.all) own.push({ ...(await walkOwn(world, e, { today, ai: (half) => answerFor(e.id, run, half.checked) })), run });
      }
    }
    const summary = summarize(world, records, { runs: opts.runs, stopped });
    const ownSummary = opts.all ? summarizeOwn(world, own, { runs: opts.runs }) : null;
    const body = { at: new Date(now()).toISOString(), model, options: { ...opts }, result_file: relative(root, resultFile).replace(/\\/g, "/"), ...summary };
    if (ownSummary) body.gemini_own_reading_all = { title: OWN_TITLE, ...ownSummary };
    writeFileSync(summaryFile, redact(JSON.stringify(body, null, 2)) + "\n");
    say("");
    say(summaryTable(summary));
    if (ownSummary) {
      say("");
      say(ownTable(ownSummary));
    }
    say("");
    say(`Written: ${relative(root, resultFile).replace(/\\/g, "/")} (one line per call) and ${relative(root, summaryFile).replace(/\\/g, "/")}.`);
    return 0;
  } catch (e) {
    say(`The eval stopped on an error: ${e?.message ?? e}`);
    return 1;
  }
}
