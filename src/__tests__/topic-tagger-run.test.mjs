/**
 * TOPIC TAGGER — ONE RUN, START TO FINISH
 *
 * Run with: node src/__tests__/topic-tagger-run.test.mjs
 *
 * The real run loop (run.ts → classify.ts → models.ts → keys.ts → prompts.ts →
 * content.ts) against a scripted database and a scripted Gemini, on a fake
 * clock. Nothing here is a mirror of the code: the modules are bundled as they
 * are and driven through the one seam they all share — runOnce(db, trigger,
 * { gemini, env, now, fetch }).
 *
 * What a run must never get wrong, and what each section pins:
 *
 *   1. it ALWAYS closes: finishRun is called on every path, including a
 *      database that throws half-way, and whatever was claimed and not
 *      resolved is handed back first;
 *   2. it never holds work past its budget: time, the per-run call cap and the
 *      daily cap each stop the loop, and what was not attempted is released;
 *   3. an infrastructure failure (keys, models, network) never counts against
 *      a question, and a question failure never stops the others in its batch;
 *   4. Gemini chooses from the list; what it proposes instead goes down the
 *      create path with ids where they exist and names where they do not —
 *      after the guards that keep a syllabus from growing rewordings;
 *   5. every pause says why, where the admin panel will show it.
 */

import { mkdtempSync, rmSync } from "fs";
import { createRequire } from "module";
import { tmpdir } from "os";
import { dirname, join, resolve } from "path";
import { fileURLToPath, pathToFileURL } from "url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(resolve(ROOT, "package.json"));
const FN_DIR = resolve(ROOT, "supabase/functions/topic-tagger");

let build;
try {
  ({ build } = require("esbuild"));
} catch (e) {
  console.log(`\n  ⏭  ${e?.message?.split("\n")[0] ?? e} — skipping (the tagger's modules need a bundle step)`);
  process.exit(0);
}

const TMP = mkdtempSync(join(tmpdir(), "topic-tagger-run-"));
process.on("exit", () => rmSync(TMP, { recursive: true, force: true }));
const OUT = join(TMP, "run.mjs");
await build({ entryPoints: [resolve(FN_DIR, "run.ts")], bundle: true, format: "esm", platform: "neutral", outfile: OUT, logLevel: "error" });
const { runOnce, readKnobs, nextDailyReset, budgetForWorker } = await import(pathToFileURL(OUT).href);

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
    console.log(`     → ${e.message}`);
    failed++;
    failures.push({ name, error: e.message });
  }
}
const ok = (cond, msg) => {
  if (!cond) throw new Error(msg ?? "assertion failed");
};
const eq = (a, b, msg) => {
  const got = JSON.stringify(a);
  const want = JSON.stringify(b);
  if (got !== want) throw new Error(`${msg ?? "mismatch"}\n       got:  ${got}\n       want: ${want}`);
};
const has = (text, needle, msg) => {
  if (!String(text).includes(needle)) throw new Error(msg ?? `missing ${JSON.stringify(needle)} in ${JSON.stringify(String(text).slice(0, 300))}`);
};
const lacks = (text, needle, msg) => {
  if (String(text).includes(needle)) throw new Error(msg ?? `must not contain ${JSON.stringify(needle)}`);
};

// ─── Fixtures ────────────────────────────────────────────────────────────────
const T0 = Date.UTC(2026, 10, 29, 12, 0, 0);
const MIN = 60_000;
const iso = (ms) => new Date(ms).toISOString();

function fakeClock(start = T0) {
  let t = start;
  return { now: () => t, advance: (ms) => (t += ms) };
}

const TREE = {
  root: { id: "root-ssc", name: "SSC MTS" },
  subjects: [
    {
      id: "s-ga",
      name: "General Awareness",
      chapters: [
        { id: "c-geo", name: "Geography", topics: [{ id: "t-rivers", name: "Rivers of India" }, { id: "t-soil", name: "Soils" }] },
        { id: "c-hist", name: "History", topics: [{ id: "t-mughal", name: "Mughal Empire" }] },
      ],
    },
    { id: "s-num", name: "Numerical Ability", chapters: [{ id: "c-arith", name: "Arithmetic", topics: [{ id: "t-pct", name: "Percentage" }] }] },
  ],
};

/** One subject, `chapters` chapters of six topics each: ids c-<i> and t-<i>-<j>. */
const bigTree = (chapters = 6) => ({
  root: { id: "root-jee", name: "JEE Main" },
  subjects: [
    {
      id: "s-phy",
      name: "Physics",
      chapters: Array.from({ length: chapters }, (_, c) => ({
        id: `c-${c + 1}`,
        name: ["Laws of Motion", "Work and Energy", "Rotational Motion", "Gravitation", "Thermodynamics", "Optics"][c] ?? `Chapter ${c + 1}`,
        topics: Array.from({ length: 6 }, (_, t) => ({ id: `t-${c + 1}-${t + 1}`, name: `Concept ${c + 1}.${t + 1}` })),
      })),
    },
  ],
});

let counter = 0;
/** A unit as topic_tagger_claim returns it. Its text carries "{u<n>}" so a scripted Gemini can tell units apart. */
function unit(over = {}) {
  const id = `u${++counter}`;
  return {
    unit: id,
    question_ids: [`q-${id}`],
    exam_id: "exam-1",
    exam_name: "SSC MTS 2024 Shift 1",
    exam_category: "SSC MTS",
    root_id: "root-ssc",
    root_name: "SSC MTS",
    section_name: "General Awareness",
    language: "en",
    section_subject_id: "s-ga",
    text: `<p>{${id}} Which of the following rivers flows through the largest number of Indian states?</p>`,
    options: ["Ganga", "Godavari", "Yamuna", "Narmada"],
    answer_type: "single",
    image_urls: [],
    reason: "new",
    attempts: 0,
    current_topic_id: null,
    current_path: null,
    ...over,
  };
}
const units = (n, over = {}) => Array.from({ length: n }, () => unit(over));
const jee = (over = {}) => unit({ root_id: "root-jee", root_name: "JEE Main", section_name: "Physics", section_subject_id: "s-phy", ...over });

/**
 * A database with the semantics that matter to the loop: a queue, leases,
 * apply removing what it resolves, release putting work back at the END.
 */
function fakeDb({ begin = {}, queue: given = [], trees = { "root-ssc": TREE, "root-jee": bigTree() }, fail = {}, statusOf = {}, claimExtras = {} } = {}) {
  // The database's own copy: a test keeps its `queue` array intact to name units after the run.
  const queue = given.slice();
  const leased = new Set();
  const created = new Set();
  const order = [];
  const calls = { beginRun: [], reconcile: [], claim: [], tree: [], apply: [], release: [], restKey: [], clearKey: [], finishRun: [] };
  const record = (name, args) => {
    order.push(name);
    calls[name].push(args);
    const rule = fail[name];
    const error = typeof rule === "function" ? rule(args, calls[name].length) : rule;
    if (error) throw new Error(error);
  };
  const drop = (id) => {
    const at = queue.findIndex((u) => u.unit === id);
    if (at !== -1) queue.splice(at, 1);
    leased.delete(id);
  };
  const db = {
    order,
    calls,
    queue,
    tagged: new Map(),
    failed: new Map(),
    async secretOk() {
      return true;
    },
    async beginRun(trigger, budgetSeconds) {
      record("beginRun", [trigger, budgetSeconds]);
      if (begin.ok === false) return begin;
      return { ok: true, run_id: "run-1", model_chain: null, model_notes: {}, key_rest: [], calls_today: 0, import_active: false, ...begin };
    },
    async reconcile(limit) {
      record("reconcile", [limit]);
      return 0;
    },
    async claim(runId, limit, leaseSeconds) {
      record("claim", [runId, limit, leaseSeconds]);
      const out = [];
      for (const u of queue) {
        if (out.length >= limit) break;
        if (leased.has(u.unit)) continue;
        leased.add(u.unit);
        out.push(u);
      }
      return { units: out, inherited: 0, remapped: 0, skipped_empty: 0, ...(calls.claim.length === 1 ? claimExtras : {}) };
    },
    async tree(rootId) {
      record("tree", [rootId]);
      if (!trees[rootId]) throw new Error(`no syllabus for ${rootId}`);
      return structuredClone(trees[rootId]);
    },
    async apply(runId, results) {
      record("apply", [runId, structuredClone(results)]);
      const reply = { tagged: 0, rows: 0, created_nodes: 0, failed: 0, results: [] };
      for (const r of results) {
        if ("error" in r) {
          reply.failed++;
          db.failed.set(r.unit, r);
          reply.results.push({ unit: r.unit, status: "failed", error: r.error });
          drop(r.unit);
          continue;
        }
        if (statusOf[r.unit]) {
          reply.results.push({ unit: r.unit, status: statusOf[r.unit], error: statusOf[r.unit] === "failed" ? "SYLLABUS_NAME_INVALID" : undefined });
          if (statusOf[r.unit] === "failed") reply.failed++;
          drop(r.unit);
          continue;
        }
        let topicId = r.topic_id;
        if (!topicId) {
          const subject = r.subject_id ?? `S:${r.subject_name}`;
          const chapter = r.chapter_id ?? `C:${subject}/${r.chapter_name}`;
          const topic = `T:${chapter}/${r.topic_name}`;
          for (const key of [subject, chapter, topic]) {
            if (/^[SCT]:/.test(key) && !created.has(key)) {
              created.add(key);
              reply.created_nodes++;
            }
          }
          topicId = `id-of(${r.topic_name})`;
        }
        reply.tagged++;
        reply.rows += r.question_ids.length;
        db.tagged.set(r.unit, topicId);
        reply.results.push({ unit: r.unit, status: "tagged", topic_id: topicId });
        drop(r.unit);
      }
      return reply;
    },
    async release(questionIds) {
      record("release", [questionIds.slice()]);
      let rows = 0;
      for (const u of queue.slice()) {
        if (!leased.has(u.unit) || !u.question_ids.some((id) => questionIds.includes(id))) continue;
        leased.delete(u.unit);
        queue.splice(queue.indexOf(u), 1);
        queue.push(u);
        rows += u.question_ids.length;
      }
      return rows;
    },
    async restKey(slot, seconds, reason) {
      record("restKey", [slot, seconds, reason]);
    },
    async clearKey(slot) {
      record("clearKey", [slot]);
    },
    async finishRun(runId, stats, state) {
      record("finishRun", [runId, structuredClone(stats), structuredClone(state)]);
    },
  };
  return db;
}

const geminiReply = (text) => ({
  candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }],
  usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 60 },
});

/**
 * A Gemini that reads the prompt it is sent. `answer(request)` may return:
 *   undefined              the obvious answer: first subject / first topic / "genuinely new"
 *   [items…]               the reply's items
 *   { raw: "text" }        the reply text, verbatim
 *   { blocked: "SAFETY" }  a declined prompt
 *   { status: 429, … }     a refusal
 * The request tells the stage (A subject, B topic, C confirm), the model, the
 * key, and for each printed question its number and the unit it came from.
 */
function fakeGemini(answer = () => undefined, { slots = ["primary"], clock, cost = 2000, models = null } = {}) {
  const calls = [];
  const lists = [];
  const okResult = (slot, body) => ({ ok: true, res: new Response(JSON.stringify(body), { status: 200 }), slot, tried: 1 });
  return {
    calls,
    lists,
    configuredSlots: () => slots.slice(),
    async call(path, init, slot, timeoutMs) {
      if ((init.method ?? "GET") === "GET") {
        lists.push({ path, slot });
        clock?.advance(300);
        if (!models) return { ok: false, slot, tried: 1, error: { status: 503, message: "list unavailable", reason: "UNAVAILABLE" } };
        return okResult(slot, { models: models.map((name) => ({ name: `models/${name}`, supportedGenerationMethods: ["generateContent"] })) });
      }
      const parts = init.body.contents[0].parts;
      const prompt = parts[0].text;
      const request = {
        n: calls.length + 1,
        stage: prompt.startsWith("You sort") ? "A" : prompt.startsWith("You tag") ? "B" : "C",
        model: /\/models\/([^:/?]+):/.exec(path)[1],
        slot,
        timeoutMs,
        prompt,
        parts,
        config: init.body.generationConfig,
        questions: [...prompt.matchAll(/^\[Q(\d+)\]([^\n]*)/gm)].map((m) => ({ q: Number(m[1]), line: m[2], unit: /\{(u\d+)\}/.exec(m[2])?.[1] ?? null })),
        proposals: [...prompt.matchAll(/^([A-Z]+) new (chapter|topic)(?: in C(\d+))?: ([^\n]+)/gm)].map((m) => ({ p: m[1], kind: m[2], chapter: m[3] ? Number(m[3]) : null, name: m[4] })),
        subject: /Subject: ([^\n]+?)\.(?: This subject|\n|$)/.exec(prompt)?.[1] ?? null,
      };
      request.units = request.questions.map((q) => q.unit);
      calls.push(request);
      let out = await answer(request);
      clock?.advance(out?.cost ?? cost);
      if (out === undefined) {
        out =
          request.stage === "A" ? request.questions.map(({ q }) => ({ q, s: 1 }))
            : request.stage === "B" ? request.questions.map(({ q }) => ({ q, t: 1 }))
              : request.proposals.map(({ p }) => ({ p, same: 0 }));
      }
      if (Array.isArray(out)) return okResult(slot, geminiReply(JSON.stringify({ items: out })));
      if (out.status) return { ok: false, slot, tried: 1, error: { status: out.status, message: out.message ?? "", reason: out.reason ?? "", retryAfterMs: out.retryAfterMs, quotaId: out.quotaId } };
      if (out.blocked) return okResult(slot, { promptFeedback: { blockReason: out.blocked } });
      return okResult(slot, geminiReply(out.raw));
    },
  };
}

const CHAIN_ENV = "gemini-2.5-flash-lite,gemini-3.5-flash";

/** One run. Returns everything a test may want to look at. */
async function run({ queue = [], begin, answer, env = {}, slots, cost, trees, fail, statusOf, claimExtras, models, trigger = "cron", fetch, budgetMs } = {}) {
  const clock = fakeClock();
  const db = fakeDb({ begin, queue, trees, fail, statusOf, claimExtras });
  const gemini = fakeGemini(answer, { slots, clock, cost, models });
  const logs = [];
  const settings = { TOPIC_TAGGER_MODEL_CHAIN: CHAIN_ENV, ...env };
  const summary = await runOnce(db, trigger, { gemini, env: (name) => settings[name], now: clock.now, fetch, log: (line) => logs.push(line), budgetMs });
  const [, stats, state] = db.calls.finishRun[0] ?? [];
  const applied = db.calls.apply.flatMap(([, results]) => results);
  return {
    summary, db, gemini, clock, logs, stats, state, applied,
    calls: gemini.calls,
    stages: gemini.calls.map((c) => c.stage).join(""),
    resultOf: (u) => applied.filter((r) => r.unit === u.unit).pop(),
    released: db.calls.release.flatMap(([ids]) => ids),
  };
}

console.log("\nTOPIC TAGGER — ONE RUN, START TO FINISH\n");

// ─────────────────────────────────────────────────────────────────────────────
console.log("1. The shape of a run");

await test("the plain run: begin, reconcile, claim, classify, apply, claim again, finish", async () => {
  const queue = units(3);
  const r = await run({ queue });
  eq(r.db.order, ["beginRun", "reconcile", "claim", "tree", "apply", "claim", "finishRun"]);
  eq(r.db.calls.beginRun[0], ["cron", 140], "the single-flight lease outlives the 95 s budget by 45 s");
  eq(r.db.calls.reconcile[0], [500]);
  eq(r.db.calls.claim[0], ["run-1", 60, 300]);
  eq(r.db.calls.tree, [["root-ssc"]]);
  eq(r.stages, "B", "the section already names the subject: no Stage A, one call for the batch");
  eq(r.applied, queue.map((u) => ({ unit: u.unit, question_ids: u.question_ids, root_id: "root-ssc", topic_id: "t-rivers" })));
  eq(r.db.calls.finishRun.length, 1);
  eq(r.db.calls.finishRun[0][0], "run-1");
  eq(r.stats, {
    claimed: 3, tagged: 3, inherited: 0, failed: 0, released: 0, new_nodes: 0, gemini_calls: 1,
    models: ["gemini-2.5-flash-lite"], note: "queue drained · gemini-2.5-flash-lite ×1", error: null,
  });
  eq(r.state, { paused_until: null, pause_reason: null }, "a healthy run states that nothing is paused; it has nothing else to change");
  eq(r.summary, { started: true, run_id: "run-1", stats: r.stats, state: r.state });
  eq(r.db.calls.release.length, 0);
});

await test("when begin_run says no, nothing else happens — not even finish_run", async () => {
  for (const reason of ["disabled", "paused", "already_running"]) {
    const r = await run({ queue: units(2), begin: { ok: false, reason, until: "2026-11-29T12:02:00.000Z" } });
    eq(r.summary, { started: false, reason, until: "2026-11-29T12:02:00.000Z" });
    eq(r.db.order, ["beginRun"], reason);
    eq(r.calls.length, 0);
  }
});

await test("an empty queue is a run that says 'nothing due' and spends nothing", async () => {
  const r = await run({ queue: [], claimExtras: { inherited: 4, remapped: 2, skipped_empty: 1 } });
  eq(r.db.order, ["beginRun", "reconcile", "claim", "finishRun"]);
  eq([r.stats.claimed, r.stats.gemini_calls, r.stats.inherited], [0, 0, 4], "twins that inherited inside the claim are counted");
  eq(r.stats.note, "nothing due · 1 empty · remapped 2");
  eq(r.calls.length + r.gemini.lists.length, 0);
});

await test("the trigger is passed through, and the budget knob sets the lease", async () => {
  const r = await run({ trigger: "admin", env: { TOPIC_TAGGER_RUN_BUDGET_MS: "60000", TOPIC_TAGGER_CLAIM: "25" }, queue: units(1) });
  eq(r.db.calls.beginRun[0], ["admin", 105]);
  eq(r.db.calls.claim[0], ["run-1", 25, 300]);
});

await test("a unit with no subject from its section goes through Stage A first, then Stage B per subject", async () => {
  const queue = units(3, { section_subject_id: null, section_name: "Session I" });
  const r = await run({ queue, answer: (q) => (q.stage === "A" ? q.questions.map(({ q: n }) => ({ q: n, s: n === 2 ? 2 : 1 })) : undefined) });
  eq(r.stages[0], "A");
  eq(r.calls.length, 3, "one Stage A call, then one Stage B call per subject");
  has(r.calls[0].prompt, "Subjects:\n1 General Awareness\n2 Numerical Ability\n");
  has(r.calls[0].prompt, "[Q1] (section: Session I) {" + queue[0].unit + "}");
  const b = Object.fromEntries(r.calls.slice(1).map((c) => [c.subject, c.units]));
  eq(b, { "General Awareness": [queue[0].unit, queue[2].unit], "Numerical Ability": [queue[1].unit] });
  eq(queue.map((u) => r.resultOf(u).topic_id), ["t-rivers", "t-pct", "t-rivers"]);
  lacks(r.calls[1].prompt + r.calls[2].prompt, '"t":-1', "Stage A chose the subject: Stage B is not offered the way out");
});

await test("an exam with exactly one subject skips Stage A", async () => {
  const queue = [jee({ section_subject_id: null }), jee({ section_subject_id: "stale-id" })];
  const r = await run({ queue });
  eq(r.stages, "B");
  eq(r.calls[0].subject, "Physics");
  eq(queue.map((u) => r.resultOf(u).topic_id), ["t-1-1", "t-1-1"]);
});

await test("the syllabus of a root is loaded once per run, however many claims the run makes", async () => {
  const queue = [...units(4), jee(), jee()];
  const r = await run({ queue, env: { TOPIC_TAGGER_CLAIM: "2" } });
  eq(r.db.calls.claim.length, 4);
  eq(r.db.calls.tree, [["root-ssc"], ["root-jee"]]);
  eq(r.stats.tagged, 6);
});

await test("the batch size knob cuts a subject's units into sequential calls", async () => {
  const queue = units(5);
  const r = await run({ queue, env: { TOPIC_TAGGER_BATCH: "2" } });
  eq(r.calls.map((c) => c.units), [[queue[0].unit, queue[1].unit], [queue[2].unit, queue[3].unit], [queue[4].unit]]);
  ok(r.calls.every((c) => c.questions[0].q === 1), "every batch numbers its questions from 1");
});

await test("twins are one unit: one question in the prompt, every row in the result", async () => {
  const twin = unit({ question_ids: ["q-en", "q-hi"] });
  const r = await run({ queue: [twin] });
  eq(r.calls[0].questions.length, 1);
  eq(r.resultOf(twin), { unit: twin.unit, question_ids: ["q-en", "q-hi"], root_id: "root-ssc", topic_id: "t-rivers" });
});

await test("a question that already has a tag is shown with it, and told to keep it unless clearly wrong", async () => {
  const edited = unit({ reason: "edited", current_topic_id: "t-soil", current_path: "General Awareness > Geography > Soils" });
  const r = await run({ queue: [edited], answer: () => [{ q: 1, t: 2 }] });
  has(r.calls[0].prompt, "(currently: General Awareness > Geography > Soils)");
  has(r.calls[0].prompt, "keep the current topic unless it is clearly wrong");
  eq(r.resultOf(edited).topic_id, "t-soil");
});

await test("a tag from ANOTHER exam's syllabus is neither shown nor kept: a question's exam is its paper's category, nothing else", async () => {
  // The paper has just moved from VITEEE to SSC MTS. Until this run re-files it, the
  // question still carries the VITEEE topic, and the claim hands that over as "current".
  const moved = unit({ reason: "exam_changed", current_topic_id: "t-viteee-director-circle", current_path: "Mathematics > Ellipse > Director Circle of Ellipse" });
  // A row copied into a paper of another category arrives the same way, as an ordinary edit.
  const copied = unit({ reason: "edited", section_subject_id: null, current_topic_id: "t-viteee-director-circle", current_path: "Mathematics > Ellipse > Director Circle of Ellipse" });
  const r = await run({ queue: [moved, copied] });
  eq([...new Set(r.calls.map((call) => call.stage))].sort(), ["A", "B"], "both the subject prompt and the topic prompt were sent");
  for (const call of r.calls) {
    lacks(call.prompt, "Ellipse", "the other exam's chapter must not reach this exam's prompt");
    lacks(call.prompt, "(currently:", "nothing is offered as a tag to keep");
    lacks(call.prompt, "keep the current topic", "nor the instruction to keep one");
  }
  eq(r.resultOf(moved).root_id, "root-ssc", "filed under its own paper's exam");
  eq(r.resultOf(copied).root_id, "root-ssc");
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n2. finish_run is ALWAYS called");

await test("a claim that throws: the error is recorded on the run row", async () => {
  const r = await run({ queue: units(2), fail: { claim: "canceling statement due to statement timeout" } });
  eq(r.db.order, ["beginRun", "reconcile", "claim", "finishRun"]);
  eq(r.stats.error, "canceling statement due to statement timeout");
  eq(r.summary.started, true, "runOnce reports, it does not throw: nobody is left to catch it");
  eq(r.state, {}, "a run that crashed has no opinion about pauses: it leaves that state alone");
});

await test("an apply that throws: everything claimed is released BEFORE the run is closed", async () => {
  const queue = units(3);
  const r = await run({ queue, fail: { apply: "deadlock detected" } });
  eq(r.db.order, ["beginRun", "reconcile", "claim", "tree", "apply", "release", "finishRun"]);
  eq(r.released.sort(), queue.flatMap((u) => u.question_ids).sort(), "a lease must not be left to expire when the code can still hand the work back");
  eq([r.stats.error, r.stats.released, r.stats.tagged, r.stats.gemini_calls], ["deadlock detected", 3, 0, 1]);
});

await test("a reconcile that throws, and a release that throws on the way out, still end in finish_run", async () => {
  const early = await run({ queue: units(1), fail: { reconcile: "relation does not exist" } });
  eq(early.db.order, ["beginRun", "reconcile", "finishRun"]);
  has(early.stats.error, "relation does not exist");
  const late = await run({ queue: units(2), fail: { apply: "boom", release: "also boom" } });
  eq(late.db.order.slice(-2), ["release", "finishRun"]);
  eq(late.stats.error, "boom", "the first error is the one worth reading");
});

await test("a finish_run that throws does not throw out of the run", async () => {
  const r = await run({ queue: units(1), fail: { finishRun: "connection reset" } });
  eq(r.summary.started, true);
  has(r.summary.stats.error, "finish_run failed: connection reset");
  ok(r.logs.some((l) => l.includes("could not finish run")));
});

await test("a syllabus that cannot be loaded is an infra failure for that root's units only", async () => {
  const good = units(2);
  const bad = [unit({ root_id: "root-missing", root_name: "Ghost" })];
  const r = await run({ queue: [...bad, ...good] });
  eq(r.resultOf(bad[0]).kind, "infra");
  has(r.resultOf(bad[0]).error, "could not load the syllabus: no syllabus for root-missing");
  eq(good.map((u) => r.resultOf(u).topic_id), ["t-rivers", "t-rivers"], "the other root is not held up");
  eq(r.stats.error, null);
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n3. Budgets: time, calls per run, calls per day");

await test("time runs out mid-claim: what was not attempted is released, nothing is held", async () => {
  const queue = units(10);
  // 60 s budget, 20 s calls: a call may start while more than 30 s are left.
  const r = await run({ queue, cost: 12_000, env: { TOPIC_TAGGER_RUN_BUDGET_MS: "60000", TOPIC_TAGGER_CALL_TIMEOUT_MS: "20000", TOPIC_TAGGER_BATCH: "2" } });
  eq(r.calls.length, 3, "calls start at 0 s, 12 s and 24 s; at 36 s only 24 s are left");
  ok(r.calls.every((c) => c.timeoutMs === 20_000), "every call carries its own deadline");
  eq(r.applied.length, 6);
  eq(r.released, queue.slice(6).flatMap((u) => u.question_ids));
  eq(r.db.order, ["beginRun", "reconcile", "claim", "tree", "apply", "release", "finishRun"], "no second claim once the budget is used");
  eq([r.stats.claimed, r.stats.tagged, r.stats.released, r.stats.failed], [10, 6, 4, 0]);
  has(r.stats.note, "run budget used");
  ok(r.clock.now() - T0 <= 60_000, "the run ended inside its budget");
  eq(r.db.failed.size, 0, "running out of time is nobody's failure");
});

await test("a worker that is already old gives a run what is left of it — or no run at all", () => {
  // The platform's 150 s wall clock is the life of a worker, and a warm worker
  // serves more than one request. 15 s of it are kept back.
  const knobs = readKnobs(() => undefined);
  eq(budgetForWorker(knobs, 0), 95_000, "a fresh worker: what the knob says");
  eq(budgetForWorker(knobs, 40_000), 95_000, "at 40 s the whole budget still fits");
  eq(budgetForWorker(knobs, 60_000), 75_000, "the tick that lands a minute into a worker's life gets 75 s, not 95");
  eq(budgetForWorker(knobs, 65_000), 70_000, "the least worth opening: calls can start for 20 s");
  eq(budgetForWorker(knobs, 65_001), null, "under call timeout + 10 s + 20 s nothing useful can start: leave it to the next worker");
  eq(budgetForWorker(knobs, 500_000), null);
  eq(budgetForWorker(knobs, -5), 95_000, "a clock that went backwards is a fresh worker");
  const longest = readKnobs((n) => ({ TOPIC_TAGGER_RUN_BUDGET_MS: "140000" })[n]);
  eq(budgetForWorker(longest, 0), 135_000, "even a fresh worker keeps 15 s of its 150 back");
  // A timeout knob set so high that no call can ever start is the owner's to
  // read in the run note ("run budget used") — a young worker must not hide it
  // behind "too old".
  const slow = readKnobs((n) => ({ TOPIC_TAGGER_CALL_TIMEOUT_MS: "120000" })[n]);
  eq(budgetForWorker(slow, 0), 95_000);
  eq(budgetForWorker(slow, 50_000), null);
  eq(budgetForWorker(knobs, 100_000, 400_000), 95_000, "a paid plan's 400 s worker stays young for much longer");
});

await test("the caller's ceiling shortens the run and its lease; it can never lengthen them", async () => {
  const queue = units(10);
  // The knob says 95 s; the caller says this worker has 60 s. Same arithmetic
  // as "time runs out mid-claim" above, which sets 60 s through the knob.
  const r = await run({ queue, cost: 12_000, budgetMs: 60_000, env: { TOPIC_TAGGER_CALL_TIMEOUT_MS: "20000", TOPIC_TAGGER_BATCH: "2" } });
  eq(r.db.calls.beginRun[0], ["cron", 105], "the single-flight lease follows the shortened budget: 60 s + 45 s");
  eq(r.calls.length, 3, "calls start at 0 s, 12 s and 24 s; at 36 s only 24 s of the 60 are left");
  has(r.stats.note, "run budget used");
  ok(r.clock.now() - T0 <= 60_000, "the run ended inside the ceiling");
  eq(r.released, queue.slice(6).flatMap((u) => u.question_ids), "what it had no time for was handed back");
  eq((await run({ queue: units(1), budgetMs: 500_000 })).db.calls.beginRun[0], ["cron", 140], "a ceiling above the knob changes nothing");
  for (const none of [0, -1, NaN, undefined, null]) {
    eq((await run({ queue: units(1), budgetMs: none })).db.calls.beginRun[0], ["cron", 140], `a ceiling of ${none} is no ceiling`);
  }
});

await test("the per-run call cap stops the loop the same way", async () => {
  const queue = units(8);
  const r = await run({ queue, env: { TOPIC_TAGGER_MAX_CALLS: "2", TOPIC_TAGGER_BATCH: "2" } });
  eq(r.calls.length, 2);
  eq(r.released, queue.slice(4).flatMap((u) => u.question_ids));
  has(r.stats.note, "call budget used (2 requests)");
  eq(r.stats.gemini_calls, 2);
});

await test("the daily budget already used: pause until the next 08:05 UTC, claim nothing", async () => {
  const r = await run({ queue: units(3), begin: { calls_today: 1500 } });
  eq(r.db.order, ["beginRun", "reconcile", "finishRun"], "reconcile still runs: queueing is free");
  eq(r.state, { paused_until: "2026-11-30T08:05:00.000Z", pause_reason: "daily call budget used" });
  eq(r.stats.note, "paused: daily call budget used");
  eq(r.calls.length, 0);
});

await test("the daily budget nearly used: the run gets only what is left of it", async () => {
  const queue = units(6);
  const r = await run({ queue, begin: { calls_today: 1499 }, env: { TOPIC_TAGGER_BATCH: "2" } });
  eq(r.calls.length, 1);
  has(r.stats.note, "daily call budget used");
  eq(r.released.length, 4);
  const custom = await run({ queue: units(1), begin: { calls_today: 40 }, env: { TOPIC_TAGGER_DAILY_CALLS: "40" } });
  eq(custom.state.pause_reason, "daily call budget used");
});

await test("the next daily reset is 08:05 UTC — today if it is still ahead, otherwise tomorrow", () => {
  eq(iso(nextDailyReset(Date.UTC(2026, 10, 29, 7, 59))), "2026-11-29T08:05:00.000Z");
  eq(iso(nextDailyReset(Date.UTC(2026, 10, 29, 8, 5))), "2026-11-30T08:05:00.000Z");
  eq(iso(nextDailyReset(Date.UTC(2026, 11, 31, 23, 0))), "2027-01-01T08:05:00.000Z");
});

await test("knobs: defaults, the values that are set, and clamps for the ones that cannot be honoured", () => {
  eq(readKnobs(() => undefined), { batch: 20, image_batch: 6, claim: 60, max_calls: 12, daily_calls: 1500, call_timeout_ms: 40_000, run_budget_ms: 95_000, parallel: 3, yield_to_imports: true, confirm_new: true });
  const set = { TOPIC_TAGGER_BATCH: "8", TOPIC_TAGGER_IMAGE_BATCH: "2", TOPIC_TAGGER_CLAIM: "30", TOPIC_TAGGER_MAX_CALLS: "5", TOPIC_TAGGER_DAILY_CALLS: "200", TOPIC_TAGGER_CALL_TIMEOUT_MS: "25000", TOPIC_TAGGER_RUN_BUDGET_MS: "70000", TOPIC_TAGGER_PARALLEL: "1", TOPIC_TAGGER_YIELD_TO_IMPORTS: "off", TOPIC_TAGGER_CONFIRM_NEW: "OFF" };
  eq(readKnobs((n) => set[n]), { batch: 8, image_batch: 2, claim: 30, max_calls: 5, daily_calls: 200, call_timeout_ms: 25_000, run_budget_ms: 70_000, parallel: 1, yield_to_imports: false, confirm_new: false });
  const odd = { TOPIC_TAGGER_BATCH: "abc", TOPIC_TAGGER_CLAIM: "-4", TOPIC_TAGGER_MAX_CALLS: "", TOPIC_TAGGER_RUN_BUDGET_MS: "900000", TOPIC_TAGGER_CALL_TIMEOUT_MS: "5", TOPIC_TAGGER_PARALLEL: "99", TOPIC_TAGGER_CONFIRM_NEW: "maybe" };
  const k = readKnobs((n) => odd[n]);
  eq([k.batch, k.claim, k.max_calls, k.confirm_new], [20, 60, 12, true], "rubbish reads as the default");
  eq([k.run_budget_ms, k.call_timeout_ms, k.parallel], [140_000, 3_000, 8], "the platform's 150 s wall clock is not negotiable");
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n4. Keys and models, as the run sees them");

await test("every key resting when the run starts: pause until the first is back, with the reason", async () => {
  const r = await run({
    queue: units(2),
    slots: ["primary", "fallback"],
    begin: { key_rest: [{ slot: "primary", until: iso(T0 + 4 * 60 * MIN), reason: "429 daily" }, { slot: "fallback", until: iso(T0 + 50_000), reason: "429" }] },
  });
  eq(r.db.order, ["beginRun", "reconcile", "finishRun"]);
  eq(r.state, { paused_until: iso(T0 + 50_000), pause_reason: "all Gemini keys resting" });
  eq(r.stats.note, "paused: all Gemini keys resting");
  eq(r.calls.length, 0);
});

await test("one key resting: the run works on the other", async () => {
  const r = await run({ queue: units(1), slots: ["primary", "fallback"], begin: { key_rest: [{ slot: "primary", until: iso(T0 + 60 * MIN), reason: "429" }] } });
  eq(r.calls.map((c) => c.slot), ["fallback"]);
  eq(r.state.pause_reason, null);
});

await test("429 during the run: the key is rested in the database, the next key takes the same batch", async () => {
  const queue = units(2);
  const r = await run({
    queue,
    slots: ["primary", "fallback"],
    answer: (q) => (q.n === 1 ? { status: 429, message: "quota", reason: "RESOURCE_EXHAUSTED", retryAfterMs: 32_000 } : undefined),
  });
  eq(r.calls.length, 2);
  ok(r.calls[0].slot !== r.calls[1].slot, "the retry is on the other key");
  eq(r.calls[1].model, r.calls[0].model, "and on the same model");
  eq(r.db.calls.restKey.map(([slot, seconds]) => [slot, seconds]), [[r.calls[0].slot, 60]]);
  eq(r.stats.tagged, 2);
  eq(r.stats.gemini_calls, 2, "refused requests are requests");
  eq(r.db.failed.size, 0, "a quota refusal never counts against a question");
  eq(r.state.pause_reason, null);
});

await test("the last key refuses mid-run: its batch is an infra failure, the rest is released, the run pauses with the reason", async () => {
  const queue = units(4);
  const r = await run({ queue, env: { TOPIC_TAGGER_BATCH: "2" }, answer: () => ({ status: 429, message: "quota", retryAfterMs: 90_000 }) });
  eq(r.calls.length, 1);
  eq(r.db.calls.restKey.map(([slot, seconds]) => [slot, seconds]), [["primary", 90]]);
  eq(queue.slice(0, 2).map((u) => r.resultOf(u).kind), ["infra", "infra"]);
  has(r.resultOf(queue[0]).error, "all Gemini keys are resting");
  eq(r.released, queue.slice(2).flatMap((u) => u.question_ids), "the batch that was never sent is handed back untouched");
  eq(r.state, { paused_until: iso(T0 + 2000 + 90_000), pause_reason: "all Gemini keys resting" });
  has(r.stats.note, "paused: all Gemini keys resting");
  eq([r.stats.failed, r.stats.released], [2, 2]);
});

await test("no key configured at all: a ten-minute pause that says which secret to set", async () => {
  const r = await run({ queue: units(1), slots: [] });
  eq(r.db.order, ["beginRun", "reconcile", "finishRun"]);
  eq(r.state.paused_until, iso(T0 + 10 * MIN));
  has(r.state.pause_reason, "no Gemini key is configured");
  has(r.state.pause_reason, "GEMINI_API_KEY");
});

await test("Gemini down on every model: infra failures, a five-minute pause, and both models noted as slow", async () => {
  const queue = units(4);
  const r = await run({ queue, env: { TOPIC_TAGGER_BATCH: "2" }, answer: () => ({ status: 503, message: "The model is overloaded." }) });
  eq(queue.map((u) => r.resultOf(u).kind), ["infra", "infra", "infra", "infra"]);
  eq(r.db.failed.size, 4);
  eq(r.stats.tagged, 0);
  eq(r.state.paused_until, iso(r.clock.now() + 5 * MIN));
  has(r.state.pause_reason, "Gemini is not answering");
  has(r.state.pause_reason, "503");
  eq(Object.keys(r.state.model_notes).sort(), ["gemini-2.5-flash-lite", "gemini-3.5-flash"]);
  ok(Object.values(r.state.model_notes).every((n) => Date.parse(n.slow_until) > r.clock.now()));
  eq(r.db.calls.claim.length, 1, "more of the same would not help: the loop stops");
});

await test("a model that is 404 on every key is persisted as dead, and the next model does the work", async () => {
  const r = await run({ queue: units(2), slots: ["primary", "fallback"], answer: (q) => (q.model === "gemini-2.5-flash-lite" ? { status: 404, message: "model not found" } : undefined) });
  eq(r.calls.map((c) => c.model), ["gemini-2.5-flash-lite", "gemini-2.5-flash-lite", "gemini-3.5-flash"]);
  eq(r.stats.models, ["gemini-3.5-flash"]);
  eq(r.stats.tagged, 2);
  ok(Date.parse(r.state.model_notes["gemini-2.5-flash-lite"].dead_until) > T0 + 5 * 60 * MIN);
  eq(r.db.calls.restKey, [], "a missing model is not the key's fault");
});

await test("a model the previous run marked dead is not called", async () => {
  const r = await run({ queue: units(1), begin: { model_notes: { "gemini-2.5-flash-lite": { dead_until: iso(T0 + 60 * MIN), why: "404 on every key" } } } });
  eq(r.calls.map((c) => c.model), ["gemini-3.5-flash"]);
  ok(!("model_notes" in r.state), "nothing new was learned: the notes are not rewritten");
});

await test("a refused request shape costs one retry and is remembered for the next run", async () => {
  const r = await run({ queue: units(4), env: { TOPIC_TAGGER_BATCH: "2" }, answer: (q) => ("thinkingConfig" in q.config ? { status: 400, message: 'Unknown name "thinkingConfig"' } : undefined) });
  eq(r.calls.length, 3, "one refusal, then both batches on the lower rung");
  eq(r.state.model_notes["gemini-2.5-flash-lite"].rung, 1);
  eq(r.stats.tagged, 4);
  const next = await run({ queue: units(2), begin: { model_notes: r.state.model_notes }, answer: (q) => ("thinkingConfig" in q.config ? { status: 400, message: "no" } : undefined) });
  eq(next.calls.length, 1, "the next run starts on the rung that worked");
});

await test("with no chain configured the key's own model list decides, and the answer is persisted", async () => {
  const r = await run({ queue: units(1), env: { TOPIC_TAGGER_MODEL_CHAIN: "" }, models: ["gemini-2.5-pro", "gemini-3.5-flash", "gemini-2.5-flash-lite", "gemini-2.5-flash-image"] });
  eq(r.gemini.lists, [{ path: "/models?pageSize=1000", slot: "primary" }]);
  eq(r.state.model_chain.models, ["gemini-2.5-flash-lite", "gemini-3.5-flash"]);
  eq(r.state.model_chain.source, "discovered");
  ok(Math.abs(Date.parse(r.state.model_chain.discovered_at) - T0) < 5_000);
  eq(r.calls[0].model, "gemini-2.5-flash-lite");
  eq(r.stats.gemini_calls, 1, "listing models is not a generate call");
});

await test("a fresh persisted chain is used as it is; a stale one is asked for again", async () => {
  const fresh = await run({ queue: units(1), env: { TOPIC_TAGGER_MODEL_CHAIN: "" }, begin: { model_chain: { models: ["gemini-3.5-flash"], discovered_at: iso(T0 - 60 * MIN), source: "discovered" } } });
  eq([fresh.gemini.lists.length, fresh.calls[0].model], [0, "gemini-3.5-flash"]);
  ok(!("model_chain" in fresh.state));
  const stale = await run({ queue: units(1), env: { TOPIC_TAGGER_MODEL_CHAIN: "" }, models: ["gemini-2.5-flash-lite"], begin: { model_chain: { models: ["gemini-3.5-flash"], discovered_at: iso(T0 - 25 * 60 * MIN), source: "discovered" } } });
  eq([stale.gemini.lists.length, stale.calls[0].model], [1, "gemini-2.5-flash-lite"]);
});

await test("the model list cannot be read: the built-in chain is used, persisted as such, and the note says so", async () => {
  const r = await run({ queue: units(1), env: { TOPIC_TAGGER_MODEL_CHAIN: "" }, models: null });
  eq(r.state.model_chain.source, "static");
  eq(r.state.model_chain.models, ["gemini-2.5-flash-lite", "gemini-3.5-flash", "gemini-2.5-flash", "gemini-3.8-flash", "gemini-3-flash-preview"]);
  has(r.stats.note, "model list unavailable");
  eq(r.stats.tagged, 1, "tagging goes ahead on the fallback chain");
});

await test("a PDF import is running and there is no lite model: yield for two minutes", async () => {
  const r = await run({ queue: units(2), begin: { import_active: true }, env: { TOPIC_TAGGER_MODEL_CHAIN: "gemini-3.5-flash,gemini-2.5-flash" } });
  eq(r.db.order, ["beginRun", "reconcile", "finishRun"]);
  eq(r.state, { paused_until: iso(T0 + 2 * MIN), pause_reason: "yielding to a PDF import" });
  eq(r.calls.length, 0);
});

await test("a PDF import is running and a lite model exists: carry on, on lite models only", async () => {
  const r = await run({ queue: units(2), begin: { import_active: true }, answer: (q) => (q.model.includes("-lite") ? undefined : { status: 500 }) });
  eq(r.calls.map((c) => c.model), ["gemini-2.5-flash-lite"]);
  has(r.stats.note, "lite models only");
  eq(r.stats.tagged, 2);
  const dead = await run({ queue: units(1), begin: { import_active: true, model_notes: { "gemini-2.5-flash-lite": { dead_until: iso(T0 + 60 * MIN) } } } });
  eq(dead.state.pause_reason, "yielding to a PDF import", "a lite model that is dead is no reason to take the importer's quota");
});

await test("TOPIC_TAGGER_YIELD_TO_IMPORTS=off ignores the import", async () => {
  const r = await run({ queue: units(1), begin: { import_active: true }, env: { TOPIC_TAGGER_MODEL_CHAIN: "gemini-3.5-flash", TOPIC_TAGGER_YIELD_TO_IMPORTS: "off" } });
  eq([r.calls.length, r.stats.tagged, r.state.pause_reason], [1, 1, null]);
});

await test("a run started by an admin while paused clears the pause when it finds nothing wrong", async () => {
  const r = await run({ trigger: "admin", queue: units(1) });
  eq(r.state, { paused_until: null, pause_reason: null }, "an old reason must not outlive the condition it described");
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n5. What a failure means: the question's, or everything else's");

await test("the reply skips a question and garbles another: ONE more call with only those two; the one still missing fails as 'question'", async () => {
  const queue = units(4);
  const r = await run({
    queue,
    answer: (q) => (q.n === 1 ? [{ q: 1, t: 1 }, { q: 2, t: 99 }, { q: 4, t: 3 }] : [{ q: 1, t: 2 }]),
  });
  eq(r.calls.length, 2);
  eq(r.calls[1].units, [queue[1].unit, queue[2].unit], "the retry carries the garbled and the skipped question, renumbered from 1");
  eq(queue.map((u) => r.resultOf(u).topic_id ?? r.resultOf(u).kind), ["t-rivers", "t-soil", "question", "t-mughal"]);
  has(r.resultOf(queue[2]).error, "no usable answer after a retry: the reply skipped this question");
  eq([r.stats.tagged, r.stats.failed], [3, 1]);
});

await test("a retry that still answers nonsense reports what was wrong with it", async () => {
  const queue = units(1);
  const r = await run({ queue, answer: () => [{ q: 1, t: 0, c: 1, nt: "Miscellaneous" }] });
  eq(r.calls.length, 2);
  eq(r.resultOf(queue[0]).kind, "question");
  has(r.resultOf(queue[0]).error, "catch-all");
});

await test("a declined batch is halved; what is still unresolved is RELEASED, and the next round corners the one question", async () => {
  const queue = units(4);
  queue[2].text = queue[2].text.replace("Which", "POISON which");
  const r = await run({ queue, answer: (q) => (q.prompt.includes("POISON") ? { blocked: "SAFETY" } : undefined) });
  eq(r.calls.map((c) => c.units), [
    [queue[0].unit, queue[1].unit, queue[2].unit, queue[3].unit],
    [queue[0].unit, queue[2].unit],
    [queue[1].unit, queue[3].unit],
    [queue[0].unit, queue[2].unit],
    [queue[0].unit],
    [queue[2].unit],
  ], "halved by alternating positions, one level per claim");
  eq(r.db.calls.release, [[[...queue[0].question_ids, ...queue[2].question_ids]]], "after one halving the pair is handed back — neither is blamed");
  eq(queue.map((u) => r.resultOf(u).topic_id ?? r.resultOf(u).kind), ["t-rivers", "t-rivers", "question", "t-rivers"]);
  has(r.resultOf(queue[2]).error, "Gemini declined the request (SAFETY)");
  eq([r.stats.claimed, r.stats.tagged, r.stats.failed, r.stats.released], [6, 3, 1, 2]);
  eq(r.db.failed.size, 1, "exactly one question carries the failure");
});

await test("an unreadable reply is treated like a declined one; a single question with one fails as 'question'", async () => {
  const single = units(1);
  const r = await run({ queue: single, answer: () => ({ raw: "I'm sorry, I can't classify that." }) });
  eq(r.calls.length, 1);
  eq(r.resultOf(single[0]).kind, "question");
  has(r.resultOf(single[0]).error, "could not be read as JSON");
  const pair = units(2);
  const halved = await run({ queue: pair, answer: (q) => (q.n === 1 ? { raw: "```json\n{\"items\": oops" } : undefined) });
  eq(halved.calls.map((c) => c.units.length), [2, 1, 1]);
  eq(halved.stats.tagged, 2);
});

await test("a model that answers unreadably twice in a run is set aside for the next model", async () => {
  const queue = units(2);
  const r = await run({ queue, env: { TOPIC_TAGGER_BATCH: "1" }, answer: (q) => (q.model === "gemini-2.5-flash-lite" ? { raw: "not json" } : undefined) });
  ok(r.state.model_notes["gemini-2.5-flash-lite"].slow_until, "the lite model must be noted as slow");
  has(r.state.model_notes["gemini-2.5-flash-lite"].why, "could not be read");
  eq(queue.map((u) => r.resultOf(u).kind), ["question", "question"]);
});

await test("a cut-off reply still counts for the questions it finished", async () => {
  const queue = units(3);
  const r = await run({ queue, answer: (q) => (q.n === 1 ? { raw: '{"items":[{"q":1,"t":2},{"q":2,"t":1},{"q":3,"t' } : undefined) });
  eq(r.calls.map((c) => c.units.length), [3, 1], "only the unfinished question is asked again");
  eq(queue.map((u) => r.resultOf(u).topic_id), ["t-soil", "t-rivers", "t-rivers"]);
});

await test("a question with nothing readable in it fails as 'empty:' without spending a call", async () => {
  const blank = unit({ text: "<p>&nbsp;</p>", options: null });
  const stranded = unit({ text: '<p><img src="blob:http://localhost/1"></p>' });
  const fine = unit();
  const r = await run({ queue: [blank, stranded, fine] });
  eq(r.calls.length, 1);
  eq(r.calls[0].units, [fine.unit]);
  for (const u of [blank, stranded]) {
    eq(r.resultOf(u).kind, "question");
    ok(r.resultOf(u).error.startsWith("empty:"), "the admin's needs-attention list finds these by their 'empty:' prefix");
  }
  eq(r.stats.tagged, 1);
});

await test("a round of nothing but such failures does not stop the run: the queue has moved", async () => {
  const queue = [unit({ text: "" }), unit({ text: "<br>" }), unit(), unit()];
  const r = await run({ queue, env: { TOPIC_TAGGER_CLAIM: "2" } });
  eq(r.db.calls.claim.length, 3);
  eq([r.stats.failed, r.stats.tagged], [2, 2]);
});

await test("the database refusing a result is counted and noted, not retried in a loop", async () => {
  const queue = units(3);
  const r = await run({ queue, statusOf: { [queue[0].unit]: "rejected", [queue[1].unit]: "kept_manual" } });
  eq(r.stats.tagged, 1);
  has(r.stats.note, "1 sent back (exam or question changed mid-flight)");
  has(r.stats.note, "1 kept as set by hand");
});

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n6. "Not this subject", new entries, and the guards around them');

await test('"t": -1 sends a unit back through Stage A once, with every subject, then through Stage B with no way out', async () => {
  const ga = unit();
  const maths = unit({ text: "<p>{MATHS} A shopkeeper marks an article 40% above cost and allows a discount of 25%. Find the gain per cent.</p>" });
  maths.text = maths.text.replace("{MATHS}", `{${maths.unit}} MATHS`);
  const r = await run({
    queue: [ga, maths],
    answer: (q) => {
      if (q.stage === "A") return q.questions.map(({ q: n }) => ({ q: n, s: 2 }));
      if (q.subject === "General Awareness") return q.questions.map(({ q: n, line }) => (line.includes("MATHS") ? { q: n, t: -1 } : { q: n, t: 1 }));
      return undefined;
    },
  });
  eq(r.stages, "BAB");
  has(r.calls[0].prompt, 'does not belong to this subject at all: {"q":<question number>,"t":-1}');
  eq(r.calls[1].units, [maths.unit], "only the rejected unit goes back");
  has(r.calls[1].prompt, "Subjects:\n1 General Awareness\n2 Numerical Ability\n");
  has(r.calls[1].prompt, '(not "General Awareness")');
  eq([r.calls[2].subject, r.calls[2].units], ["Numerical Ability", [maths.unit]]);
  lacks(r.calls[2].prompt, '"t":-1');
  eq([r.resultOf(ga).topic_id, r.resultOf(maths).topic_id], ["t-rivers", "t-pct"]);
});

await test("if Stage A insists on the same subject, Stage B must choose — the unit is not bounced again", async () => {
  const stubborn = unit();
  const r = await run({
    queue: [stubborn],
    answer: (q) => {
      if (q.stage === "A") return [{ q: 1, s: 1 }];
      return q.prompt.includes('"t":-1') ? [{ q: 1, t: -1 }] : [{ q: 1, t: 2 }];
    },
  });
  eq(r.stages, "BAB");
  eq(r.resultOf(stubborn).topic_id, "t-soil");
});

await test('"t": -1 offered to a mixed batch is honoured from a unit Stage A placed there too: rerouted, not failed', async () => {
  const assumed = unit();
  const placed = unit({ section_name: "Part A", section_subject_id: null });
  const r = await run({
    queue: [assumed, placed],
    answer: (q) => {
      if (q.stage === "A") return q.questions.map(({ q: n, line }) => ({ q: n, s: line.includes('not "General Awareness"') ? 2 : 1 }));
      if (q.subject === "General Awareness") return q.questions.map(({ q: n, unit: u }) => ({ q: n, t: u === placed.unit ? -1 : 1 }));
      return undefined;
    },
  });
  eq(r.stages, "ABAB", "Stage A placed it, Stage B (offered -1 for the batch) sent it back, Stage A again, Stage B");
  eq([r.resultOf(assumed).topic_id, r.resultOf(placed).topic_id], ["t-rivers", "t-pct"]);
  eq(r.db.failed.size, 0, "a correct 'wrong subject' answer is not held against the question");
});

await test("a picture-only question whose image cannot be downloaded after Gemini refused its URL fails against the question, not as infra", async () => {
  const pic = unit({ text: "<p></p>", options: null, image_urls: ["https://cdn.test/q/dead.png"] });
  const r = await run({
    queue: [pic],
    fetch: async () => {
      throw new TypeError("fetch failed: getaddrinfo ENOTFOUND cdn.test");
    },
    answer: (q) => (q.n === 1 ? { status: 400, message: "Invalid or unsupported file uri: https://cdn.test/q/dead.png", reason: "INVALID_ARGUMENT" } : undefined),
  });
  const res = r.resultOf(pic);
  eq(res.kind, "question", "attempts count and backoff applies, so it reaches 'needs attention' instead of looping every 30 s");
  has(res.error, "image unreachable");
});

await test("a database error after Gemini calls were spent pauses the worker; one before any call does not", async () => {
  const r = await run({ queue: units(2), fail: { apply: "canceling statement due to statement timeout" } });
  ok(r.stats.gemini_calls > 0, "Gemini was paid");
  has(r.stats.error, "statement timeout");
  ok(Date.parse(r.state.paused_until) > T0, `paused: ${JSON.stringify(r.state)}`);
  has(r.state.pause_reason, "database error after Gemini calls");
  const early = await run({ queue: units(1), fail: { claim: "connection reset" } });
  eq(early.stats.gemini_calls, 0);
  ok(!("paused_until" in early.state), "nothing was paid for: no pause is written");
});

await test("while yielding to a PDF import, the notes of the models it does not use are kept", async () => {
  const r = await run({
    queue: units(1),
    slots: ["primary", "fallback"],
    begin: { import_active: true, model_notes: { "gemini-3.5-flash": { inline: true, inline_at: iso(T0) } } },
    answer: () => ({ status: 503, message: "The model is overloaded." }),
  });
  ok(r.state.model_notes?.["gemini-2.5-flash-lite"]?.slow_until, "the run learned something, so the notes were written back");
  eq(r.state.model_notes["gemini-3.5-flash"]?.inline, true, "flash's 'send bytes' note survives a lite-only run");
});

await test('"t": -1 where it was not offered is just a wrong answer: retried, then failed', async () => {
  const queue = units(1, { section_subject_id: null });
  const r = await run({ queue, answer: (q) => (q.stage === "A" ? [{ q: 1, s: 1 }] : [{ q: 1, t: -1 }]) });
  eq(r.stages, "ABB");
  eq(r.resultOf(queue[0]).kind, "question");
  has(r.resultOf(queue[0]).error, "-1 was not offered");
});

await test("new entries go down the create path: ids where they exist, names where they do not", async () => {
  const queue = units(4);
  const r = await run({
    queue,
    answer: () => [
      { q: 1, t: 0, c: 1, nt: "Lakes of India" },
      { q: 2, t: 0, nc: "Indian Polity", nt: "Fundamental Rights" },
      { q: 3, t: 0, c: 1, nt: "rivers of india." },
      { q: 4, t: 0, nc: "GEOGRAPHY", nt: "Deserts" },
    ],
  });
  const base = (u) => ({ unit: u.unit, question_ids: u.question_ids, root_id: "root-ssc" });
  eq(r.applied, [
    { ...base(queue[0]), topic_name: "Lakes of India", subject_id: "s-ga", chapter_id: "c-geo" },
    { ...base(queue[1]), topic_name: "Fundamental Rights", subject_id: "s-ga", chapter_name: "Indian Polity" },
    { ...base(queue[2]), topic_id: "t-rivers" },
    { ...base(queue[3]), topic_name: "Deserts", subject_id: "s-ga", chapter_id: "c-geo" },
  ], 'a "new" name that is in the list is the listed entry; a "new" chapter that exists is that chapter');
  eq(r.stats.new_nodes, 4, "Lakes of India, Indian Polity + Fundamental Rights, Deserts");
  eq(r.calls.length, 1, "four chapters and two topics are too few siblings for a confirm call");
});

await test("a proposal is in the list the very next batch chooses from — picked by number, not reworded", async () => {
  const queue = units(3);
  const r = await run({
    queue,
    env: { TOPIC_TAGGER_BATCH: "2" },
    answer: (q) => {
      if (q.n === 1) return [{ q: 1, t: 0, c: 1, nt: "Lakes of India" }, { q: 2, t: 0, nc: "Indian Polity", nt: "Fundamental Rights" }];
      const number = Number(/^ {2}(\d+) Fundamental Rights$/m.exec(q.prompt)?.[1]);
      return [{ q: 1, t: number }];
    },
  });
  has(r.calls[1].prompt, "C1 Geography\n  1 Rivers of India\n  2 Soils\n  3 Lakes of India\nC2 History\n  4 Mughal Empire\nC3 Indian Polity\n  5 Fundamental Rights\n");
  eq(r.resultOf(queue[2]), { unit: queue[2].unit, question_ids: queue[2].question_ids, root_id: "root-ssc", topic_name: "Fundamental Rights", subject_id: "s-ga", chapter_name: "Indian Polity" });
  eq(r.stats.new_nodes, 3, "the third question created nothing: it reused the proposal");
});

await test("once the database has created a proposal, later claims of the run tag with its id", async () => {
  const queue = units(2);
  const r = await run({
    queue,
    env: { TOPIC_TAGGER_CLAIM: "1" },
    answer: (q) => (q.n === 1 ? [{ q: 1, t: 0, c: 1, nt: "Lakes of India" }] : [{ q: 1, t: Number(/^ {2}(\d+) Lakes of India$/m.exec(q.prompt)?.[1]) }]),
  });
  eq(r.db.calls.tree.length, 1, "the syllabus is not re-read: the working copy already has the entry");
  eq(r.resultOf(queue[1]), { unit: queue[1].unit, question_ids: queue[1].question_ids, root_id: "root-ssc", topic_id: "id-of(Lakes of India)" });
});

await test("a proposal the database refuses is taken off the list before another unit can pick it", async () => {
  const queue = units(2);
  const r = await run({
    queue,
    env: { TOPIC_TAGGER_CLAIM: "1" },
    statusOf: { [queue[0].unit]: "failed" },
    answer: (q) => (q.n === 1 ? [{ q: 1, t: 0, c: 1, nt: "Bad Proposal" }] : undefined),
  });
  lacks(r.calls[1].prompt, "Bad Proposal");
});

await test("a new subject is proposed by Stage A and built by Stage B's cold-start prompt", async () => {
  const queue = units(2, { section_subject_id: null, section_name: "Computer Knowledge" });
  const r = await run({
    queue,
    answer: (q) =>
      q.stage === "A"
        ? [{ q: 1, s: 0, new: "Computer Awareness" }, { q: 2, s: 0, new: "computer awareness" }]
        : [{ q: 1, t: 0, nc: "Computer Fundamentals", nt: "Input and Output Devices" }, { q: 2, t: 0, nc: "Computer Fundamentals", nt: "Memory Units" }],
  });
  eq(r.stages, "AB", "both questions land in ONE new subject: the second spelling folds into the first");
  has(r.calls[1].prompt, "Subject: Computer Awareness. This subject has no chapters yet.");
  has(r.calls[1].prompt, "REUSE exactly the same chapter name");
  eq(r.applied.map((x) => [x.subject_name, x.chapter_name, x.topic_name]), [
    ["Computer Awareness", "Computer Fundamentals", "Input and Output Devices"],
    ["Computer Awareness", "Computer Fundamentals", "Memory Units"],
  ]);
  ok(r.applied.every((x) => !("subject_id" in x) && !("chapter_id" in x) && !("topic_id" in x)));
});

await test("an exam with no subjects at all: Stage A's cold-start prompt names them", async () => {
  const empty = { root: { id: "root-new", name: "Others" }, subjects: [] };
  const queue = units(2, { root_id: "root-new", root_name: "Others", section_subject_id: null });
  const r = await run({
    queue,
    trees: { "root-new": empty },
    answer: (q) => (q.stage === "A" ? q.questions.map(({ q: n }) => ({ q: n, s: 0, new: "General Knowledge" })) : q.questions.map(({ q: n }) => ({ q: n, t: 0, nc: "Indian Geography", nt: "Rivers" }))),
  });
  has(r.calls[0].prompt, "This exam has no subjects yet.");
  eq(r.stages, "AB");
  eq(r.applied.map((x) => x.subject_name), ["General Knowledge", "General Knowledge"]);
});

await test("runaway guard: more than 40% of a batch 'new' against a real list → ask the NEXT model once and take its answer", async () => {
  const queue = Array.from({ length: 5 }, () => jee());
  const r = await run({
    queue,
    env: { TOPIC_TAGGER_CONFIRM_NEW: "off" },
    answer: (q) =>
      q.model === "gemini-2.5-flash-lite"
        ? q.questions.map(({ q: n }) => (n <= 3 ? { q: n, t: 0, c: 1, nt: `Reworded Concept ${n}` } : { q: n, t: n }))
        : q.questions.map(({ q: n }) => ({ q: n, t: n + 6 })),
  });
  eq(r.calls.map((c) => c.model), ["gemini-2.5-flash-lite", "gemini-3.5-flash"]);
  eq(r.calls[1].prompt, r.calls[0].prompt, "the same question, asked of another model");
  eq(queue.map((u) => r.resultOf(u).topic_id), ["t-2-1", "t-2-2", "t-2-3", "t-2-4", "t-2-5"], "the second answer is the one that counts");
  eq(r.stats.new_nodes, 0, "the discarded proposals never reached the database");
  ok(r.logs.some((l) => l.includes("runaway")), "the re-ask is logged");
});

await test("the guard does not fire at 40% exactly, in a small batch, in a small subject, or with no other model", async () => {
  const fortyPercent = await run({
    queue: Array.from({ length: 5 }, () => jee()),
    env: { TOPIC_TAGGER_CONFIRM_NEW: "off" },
    answer: (q) => q.questions.map(({ q: n }) => (n <= 2 ? { q: n, t: 0, c: 1, nt: `Fresh Idea ${n}` } : { q: n, t: n })),
  });
  eq(fortyPercent.calls.length, 1, "2 of 5 is not MORE than 40%");
  const small = await run({
    queue: Array.from({ length: 4 }, () => jee()),
    env: { TOPIC_TAGGER_CONFIRM_NEW: "off" },
    answer: (q) => q.questions.map(({ q: n }) => ({ q: n, t: 0, c: 1, nt: `Fresh Idea ${n}` })),
  });
  eq(small.calls.length, 1, "four questions are not a trend");
  const thin = await run({
    queue: units(5),
    env: { TOPIC_TAGGER_CONFIRM_NEW: "off" },
    answer: (q) => q.questions.map(({ q: n }) => ({ q: n, t: 0, c: 1, nt: `Fresh Idea ${n}` })),
  });
  eq(thin.calls.length, 1, "a subject with three topics SHOULD be growing");
  const alone = await run({
    queue: Array.from({ length: 5 }, () => jee()),
    env: { TOPIC_TAGGER_CONFIRM_NEW: "off", TOPIC_TAGGER_MODEL_CHAIN: "gemini-2.5-flash-lite" },
    answer: (q) => q.questions.map(({ q: n }) => ({ q: n, t: 0, c: 1, nt: `Fresh Idea ${n}` })),
  });
  eq([alone.calls.length, alone.stats.new_nodes], [1, 5], "with one model there is nobody else to ask: the answer stands");
});

await test("confirm-new maps a proposal onto an existing entry, onto another proposal, or leaves it new", async () => {
  const queue = Array.from({ length: 4 }, () => jee());
  const r = await run({
    queue,
    answer: (q) => {
      if (q.stage === "B") {
        return [
          { q: 1, t: 0, nc: "Rotational Dynamics", nt: "Torque" },
          { q: 2, t: 0, nc: "Rotation Dynamics", nt: "Angular Momentum" },
          { q: 3, t: 0, c: 1, nt: "Pseudo Forces" },
          { q: 4, t: 1 },
        ];
      }
      return [{ p: "A", same: 3 }, { p: "B", as: "A" }, { p: "C", same: 2 }];
    },
  });
  eq(r.stages, "BC");
  const confirm = r.calls[1];
  has(confirm.prompt, "Existing chapters:\nC1 Laws of Motion\nC2 Work and Energy\nC3 Rotational Motion\nC4 Gravitation\nC5 Thermodynamics\nC6 Optics\n");
  has(confirm.prompt, "Existing topics of C1 Laws of Motion:\n  1 Concept 1.1\n  2 Concept 1.2\n");
  eq(confirm.proposals, [
    { p: "A", kind: "chapter", chapter: null, name: "Rotational Dynamics" },
    { p: "B", kind: "chapter", chapter: null, name: "Rotation Dynamics" },
    { p: "C", kind: "topic", chapter: 1, name: "Pseudo Forces" },
  ]);
  const base = (u) => ({ unit: u.unit, question_ids: u.question_ids, root_id: "root-jee" });
  eq(r.applied, [
    { ...base(queue[0]), topic_name: "Torque", subject_id: "s-phy", chapter_id: "c-3" },
    { ...base(queue[1]), topic_name: "Angular Momentum", subject_id: "s-phy", chapter_id: "c-3" },
    { ...base(queue[2]), topic_id: "t-1-2" },
    { ...base(queue[3]), topic_id: "t-1-1" },
  ], "A is chapter 3 under another name; B is A; C is topic 2 of its own chapter");
  eq(r.stats.new_nodes, 2, "two topics — and no new chapter");
});

await test("confirm-new is advisory: a failed, unreadable or nonsensical answer leaves every proposal as proposed", async () => {
  const proposals = () => [{ q: 1, t: 0, nc: "Fluid Mechanics", nt: "Viscosity" }, { q: 2, t: 0, c: 1, nt: "Pseudo Forces" }];
  for (const [label, reply] of [
    ["an outage", { status: 503, message: "busy" }],
    ["prose", { raw: "They all look new to me!" }],
    ["out-of-range numbers and unknown letters", [{ p: "A", same: 99 }, { p: "B", same: 31 }, { p: "Q", same: 1 }, { p: "B", as: "B" }]],
    ["a topic mapped into another chapter", [{ p: "B", same: 7 }]],
  ]) {
    const queue = [jee(), jee()];
    const r = await run({ queue, answer: (q) => (q.stage === "B" ? proposals() : reply) });
    eq(r.applied.map((x) => [x.chapter_name ?? x.chapter_id, x.topic_name]), [["Fluid Mechanics", "Viscosity"], ["c-1", "Pseudo Forces"]], label);
    eq(r.db.failed.size, 0, `${label}: nothing fails because a confirmation did`);
  }
});

await test("confirm-new is skipped when it is off, and when the parent has too few siblings to confuse anything with", async () => {
  const answer = (q) => (q.stage === "B" ? [{ q: 1, t: 0, nc: "Fluid Mechanics", nt: "Viscosity" }] : undefined);
  const off = await run({ queue: [jee()], env: { TOPIC_TAGGER_CONFIRM_NEW: "off" }, answer });
  eq(off.stages, "B");
  const few = await run({ queue: [jee()], trees: { "root-jee": bigTree(4) }, answer });
  eq(few.stages, "B", "four chapters: a new one is cheap to review by eye");
  const on = await run({ queue: [jee()], answer });
  eq(on.stages, "BC");
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n7. Pictures");

await test("a figure-only question is sent with its picture, in a batch of its own", async () => {
  const text = units(2);
  const figure = unit({ text: '<p><img src="https://cdn.test/q/fig-7.png"></p>', image_urls: [] });
  const column = unit({ text: "<p>Find x.</p>", image_urls: ["https://cdn.test/q/col.jpg"] });
  const r = await run({ queue: [text[0], figure, text[1], column] });
  eq(r.calls.length, 2, "text units in one call, picture units in another");
  eq(r.calls[0].parts.length, 1);
  eq(r.calls[1].parts.slice(1), [
    { text: "Image 1:" },
    { file_data: { mime_type: "image/png", file_uri: "https://cdn.test/q/fig-7.png" } },
    { text: "Image 2:" },
    { file_data: { mime_type: "image/jpeg", file_uri: "https://cdn.test/q/col.jpg" } },
  ]);
  has(r.calls[1].prompt, "[Q1] (section: General Awareness) (see image 1) Options: Ganga | Godavari | Yamuna | Narmada");
  has(r.calls[1].prompt, "[Q2] (section: General Awareness) (see image 2) Find x.");
  eq(r.stats.tagged, 4);
});

await test("the image batch knob keeps picture calls small", async () => {
  const queue = Array.from({ length: 5 }, (_, i) => unit({ text: `<p><img src="https://cdn.test/q/${i}.png"></p>` }));
  const r = await run({ queue, env: { TOPIC_TAGGER_IMAGE_BATCH: "2" } });
  eq(r.calls.map((c) => c.questions.length), [2, 2, 1]);
});

await test("the URL route refused: the picture is downloaded and sent as bytes; one that is too big fails ITS question only", async () => {
  const small = unit({ text: '<p><img src="https://cdn.test/q/small.png"></p>' });
  const huge = unit({ text: '<p><img src="https://cdn.test/q/huge.png"></p>' });
  const fetched = [];
  const fetch = async (url) => {
    fetched.push(url);
    return url.includes("huge")
      ? new Response("x", { status: 200, headers: { "content-length": String(5 * 1024 * 1024), "content-type": "image/png" } })
      : new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "image/png" } });
  };
  const r = await run({
    queue: [small, huge],
    fetch,
    answer: (q) => (q.parts.some((p) => p.file_data) ? { status: 400, message: "Unsupported file uri: https://cdn.test/q/small.png" } : undefined),
  });
  eq(r.calls.length, 2, "one refusal, one retry with bytes");
  eq(fetched.sort(), ["https://cdn.test/q/huge.png", "https://cdn.test/q/small.png"]);
  eq(r.calls[1].parts.slice(1), [{ text: "Image 1:" }, { inline_data: { mime_type: "image/png", data: "AQID" } }, { text: "Image 2: (not available)" }]);
  eq(r.resultOf(small).topic_id, "t-rivers");
  eq(r.resultOf(huge).kind, "question", "its only content could not be sent: whatever Gemini said about it is a guess");
  has(r.resultOf(huge).error, "empty: the image is larger than 3 MB and the question has no text");
  eq(r.state.model_notes["gemini-2.5-flash-lite"].inline, true, "the next run sends bytes without asking first");
});

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n8. "Not a real question"');

/** The production example: "dsfs" with answer options a / b / c / d. Its line carries the word GIBBERISH for the scripted Gemini. */
const gibberish = (over = {}) => {
  const u = unit({ options: ["a", "b", "c", "d"], ...over });
  u.text = `<p>{${u.unit}} GIBBERISH dsfs</p>`;
  return u;
};
const isJunk = (line) => line.includes("GIBBERISH");
/** The reserved path as the database would have it after a first verdict. */
const JUNK = { id: "s-junk", name: "Unclassified", chapters: [{ id: "c-junk", name: "Unclassified", topics: [{ id: "t-junk", name: "Not a Real Question" }] }] };
const withJunk = (tree) => ({ ...tree, subjects: [...tree.subjects, structuredClone(JUNK)] });
const NAMES = { topic_name: "Not a Real Question", subject_name: "Unclassified", chapter_name: "Unclassified" };

await test("Stage B's verdict files the unit down the create path under the three reserved names, and nothing else is created", async () => {
  const queue = [unit(), gibberish(), unit()];
  const r = await run({ queue, answer: (q) => q.questions.map(({ q: n, line }) => (isJunk(line) ? { q: n, t: -2 } : { q: n, t: 1 })) });
  eq(r.stages, "B", "one call: the verdict is a valid answer, not something to retry");
  eq(r.resultOf(queue[1]), { unit: queue[1].unit, question_ids: queue[1].question_ids, root_id: "root-ssc", ...NAMES });
  eq([r.resultOf(queue[0]).topic_id, r.resultOf(queue[2]).topic_id], ["t-rivers", "t-rivers"], "the rest of the batch is tagged as usual");
  eq(r.stats.new_nodes, 3, "Unclassified, Unclassified, Not a Real Question — and nothing else");
  eq(r.stats.tagged, 3);
  has(r.stats.note, "1 not a real question");
});

await test("when the reserved entries already exist, the verdict is tagged with their id", async () => {
  const queue = [gibberish(), unit()];
  const r = await run({
    queue,
    trees: { "root-ssc": withJunk(TREE) },
    answer: (q) => q.questions.map(({ q: n, line }) => (isJunk(line) ? { q: n, t: -2 } : { q: n, t: 1 })),
  });
  eq(r.resultOf(queue[0]), { unit: queue[0].unit, question_ids: queue[0].question_ids, root_id: "root-ssc", topic_id: "t-junk" });
  eq(r.stats.new_nodes, 0);
  const partial = { ...TREE, subjects: [...TREE.subjects, { id: "s-junk", name: "Unclassified", chapters: [] }] };
  const p = await run({ queue: [gibberish()], trees: { "root-ssc": partial }, answer: () => [{ q: 1, t: -2 }] });
  eq(p.applied[0], { unit: p.applied[0].unit, question_ids: p.applied[0].question_ids, root_id: "root-ssc", topic_name: "Not a Real Question", subject_id: "s-junk", chapter_name: "Unclassified" }, "ids where they exist, names where they do not");
});

await test("the verdict is not a NEW entry: it neither trips the runaway guard nor goes to confirm-new", async () => {
  // Physics has 36 topics and six chapters: 3 'new' answers of 5 would be a
  // runaway, and new chapters would be sent to confirm.
  const queue = [jee(), gibberish({ root_id: "root-jee", root_name: "JEE Main", section_name: "Physics", section_subject_id: "s-phy" }), jee(), jee(), jee()];
  queue[2].text = queue[2].text.replace("Which", "GIBBERISH which");
  queue[3].text = queue[3].text.replace("Which", "GIBBERISH which");
  const r = await run({ queue, answer: (q) => q.questions.map(({ q: n, line }) => (isJunk(line) ? { q: n, t: -2 } : { q: n, t: 1 })) });
  eq(r.calls.map((c) => [c.stage, c.model]), [["B", "gemini-2.5-flash-lite"]], "no re-ask on another model, no confirm call");
  eq(queue.map((u) => r.resultOf(u).topic_id ?? r.resultOf(u).topic_name), ["t-1-1", "Not a Real Question", "Not a Real Question", "Not a Real Question", "t-1-1"]);
  ok(!r.logs.some((l) => l.includes("runaway")), "nothing was logged as a runaway");
  has(r.stats.note, "3 not real questions");
});

await test("Stage A's verdict ends the unit there: no Stage B request is spent on it, the others go on as usual", async () => {
  const queue = [unit({ section_subject_id: null, section_name: "Session I" }), gibberish({ section_subject_id: null, section_name: "Session I" }), unit({ section_subject_id: null, section_name: "Session I" })];
  const r = await run({
    queue,
    answer: (q) =>
      q.stage === "A" ? q.questions.map(({ q: n, line }) => (isJunk(line) ? { q: n, s: -2 } : { q: n, s: n === 3 ? 2 : 1 })) : undefined,
  });
  eq(r.stages, "ABB");
  const sentToB = r.calls.filter((c) => c.stage === "B").flatMap((c) => c.units);
  eq(sentToB.sort(), [queue[0].unit, queue[2].unit].sort(), "the gibberish unit is in no Stage B request");
  eq(r.resultOf(queue[1]), { unit: queue[1].unit, question_ids: queue[1].question_ids, root_id: "root-ssc", ...NAMES });
  eq([r.resultOf(queue[0]).topic_id, r.resultOf(queue[2]).topic_id], ["t-rivers", "t-pct"]);
  has(r.stats.note, "1 not a real question");
});

await test("the reserved subject is never listed: not to Stage A, not in a Stage B syllabus, even when it exists in the tree", async () => {
  const queue = [unit({ section_subject_id: null, section_name: "Session I" }), gibberish({ section_subject_id: null, section_name: "Session I" })];
  const r = await run({
    queue,
    trees: { "root-ssc": withJunk(TREE) },
    answer: (q) => (q.stage === "A" ? q.questions.map(({ q: n, line }) => (isJunk(line) ? { q: n, s: -2 } : { q: n, s: 1 })) : undefined),
  });
  has(r.calls[0].prompt, "Subjects:\n1 General Awareness\n2 Numerical Ability\n\n", "two subjects, numbered as before");
  for (const c of r.calls) {
    lacks(c.prompt, "Unclassified", `call ${c.n} (${c.stage}) must not print the reserved subject`);
    lacks(c.prompt, "Not a Real Question", `call ${c.n} (${c.stage}) must not print the reserved topic`);
  }
  eq(r.resultOf(queue[1]).topic_id, "t-junk");
});

await test("the reserved subject is not a subject of the exam: alone it is 'no subjects yet', beside one other it is not a second", async () => {
  const lonely = { root: { id: "root-new", name: "Others" }, subjects: [structuredClone(JUNK)] };
  const queue = units(1, { root_id: "root-new", root_name: "Others", section_subject_id: null });
  const r = await run({
    queue,
    trees: { "root-new": lonely },
    answer: (q) => (q.stage === "A" ? [{ q: 1, s: 0, new: "General Knowledge" }] : [{ q: 1, t: 0, nc: "Indian Geography", nt: "Rivers" }]),
  });
  eq(r.stages, "AB", "Stage A runs, as it would for an exam with no subjects");
  has(r.calls[0].prompt, "This exam has no subjects yet.");
  eq(r.resultOf(queue[0]).subject_name, "General Knowledge");
  const one = await run({ queue: [jee({ section_subject_id: null })], trees: { "root-jee": withJunk(bigTree()) } });
  eq([one.stages, one.calls[0].subject], ["B", "Physics"], "an exam with one real subject still skips Stage A");
  const named = await run({ queue: [jee({ section_name: "Unclassified", section_subject_id: "s-junk" })], trees: { "root-jee": withJunk(bigTree()) } });
  eq([named.stages, named.calls[0].subject], ["B", "Physics"], "a section called Unclassified does not lead into the reserved subject");
});

await test('the over-half guard: 4 of 6 "not a real question" → ONE re-ask on the next model, whose answers are the ones applied', async () => {
  const queue = Array.from({ length: 6 }, () => jee());
  const r = await run({
    queue,
    answer: (q) =>
      q.model === "gemini-2.5-flash-lite"
        ? q.questions.map(({ q: n }) => (n <= 4 ? { q: n, t: -2 } : { q: n, t: 1 }))
        : q.questions.map(({ q: n }) => ({ q: n, t: n + 6 })),
  });
  eq(r.calls.map((c) => c.model), ["gemini-2.5-flash-lite", "gemini-3.5-flash"]);
  eq(r.calls[1].prompt, r.calls[0].prompt, "the same question, asked of another model");
  eq(queue.map((u) => r.resultOf(u).topic_id), ["t-2-1", "t-2-2", "t-2-3", "t-2-4", "t-2-5", "t-2-6"], "the second answer is the one that counts");
  eq(r.stats.new_nodes, 0, "the discarded verdicts never reached the database");
  ok(r.logs.some((l) => l.includes('came back "not a real question"')), "the re-ask is logged");
  lacks(r.stats.note, "not a real question");
});

await test("the over-half guard accepts with one model, and does not fire at half or in a small batch", async () => {
  const fourOfSix = (q) => q.questions.map(({ q: n }) => (n <= 4 ? { q: n, t: -2 } : { q: n, t: 1 }));
  const alone = await run({ queue: Array.from({ length: 6 }, () => jee()), env: { TOPIC_TAGGER_MODEL_CHAIN: "gemini-2.5-flash-lite" }, answer: fourOfSix });
  eq(alone.calls.length, 1, "nobody else to ask: the answer stands");
  eq(alone.applied.filter((x) => x.topic_name === "Not a Real Question").length, 4);
  has(alone.stats.note, "4 not real questions");
  const half = await run({ queue: Array.from({ length: 6 }, () => jee()), answer: (q) => q.questions.map(({ q: n }) => (n <= 3 ? { q: n, t: -2 } : { q: n, t: 1 })) });
  eq(half.calls.length, 1, "3 of 6 is not MORE than half");
  const small = await run({ queue: Array.from({ length: 5 }, () => jee()), answer: (q) => q.questions.map(({ q: n }) => ({ q: n, t: -2 })) });
  eq(small.calls.length, 1, "five questions are under the guard's minimum batch");
  const stageA = await run({
    queue: units(6, { section_subject_id: null, section_name: "Session I" }),
    answer: (q) => (q.stage === "A" ? q.questions.map(({ q: n }) => (n <= 4 ? { q: n, s: -2 } : { q: n, s: 1 })) : undefined),
  });
  eq(stageA.calls.map((c) => `${c.stage}:${c.model}`), ["A:gemini-2.5-flash-lite", "A:gemini-3.5-flash", "B:gemini-2.5-flash-lite"], "Stage A has the same guard");
});

await test("a question filed as 'not a real question' and since edited is shown with no current tag", async () => {
  const edited = unit({ reason: "edited", current_topic_id: "t-junk", current_path: "Unclassified > Unclassified > Not a Real Question" });
  const r = await run({ queue: [edited], trees: { "root-ssc": withJunk(TREE) }, answer: () => [{ q: 1, t: 1 }] });
  lacks(r.calls[0].prompt, "(currently:", "the creator has just changed the text: the verdict is not a tag to keep");
  lacks(r.calls[0].prompt, "keep the current topic");
  eq(r.resultOf(edited).topic_id, "t-rivers");
});

await test("an invented name that folds to a reserved name is rejected like any other bad name: retried, then failed", async () => {
  const a = await run({ queue: units(1, { section_subject_id: null }), answer: (q) => (q.stage === "A" ? [{ q: 1, s: 0, new: "Unclassified" }] : undefined) });
  eq(a.stages, "AA");
  eq(a.applied[0].kind, "question");
  has(a.applied[0].error, "reserved");
  const b = await run({ queue: units(1), answer: () => [{ q: 1, t: 0, c: 1, nt: "Not Real Questions" }] });
  eq(b.stages, "BB");
  has(b.applied[0].error, "reserved");
  eq(b.stats.new_nodes, 0);
});

await test("the bucket merged into a real subject by an admin is still never listed, never kept as a current tag, and still the verdict's home", async () => {
  // admin_syllabus_merge keeps "unclassified" as an alias of Physics, so the
  // database would resolve the verdict's names into Physics > Unclassified.
  const merged = bigTree();
  merged.subjects[0].chapters.push(structuredClone(JUNK.chapters[0]));
  const edited = jee({ reason: "edited", current_topic_id: "t-junk", current_path: "Physics > Unclassified > Not a Real Question" });
  const queue = [edited, jee(), gibberish({ root_id: "root-jee", root_name: "JEE Main", section_name: "Physics", section_subject_id: "s-phy" })];
  const r = await run({
    queue,
    trees: { "root-jee": merged },
    answer: (q) =>
      q.stage === "B"
        ? q.questions.map(({ q: n, line }) => (isJunk(line) ? { q: n, t: -2 } : n === 2 ? { q: n, t: 0, nc: "Fluid Mechanics", nt: "Viscosity" } : { q: n, t: 1 }))
        : undefined,
  });
  eq(r.stages, "BC", "Stage B, then confirm-new for the proposed chapter");
  for (const c of r.calls) {
    lacks(c.prompt, "Unclassified", `call ${c.n} (${c.stage}) must not offer the bucket chapter`);
    lacks(c.prompt, "Not a Real Question", `call ${c.n} (${c.stage}) must not offer the bucket topic`);
  }
  has(r.calls[0].prompt, "C6 Optics\n  31 Concept 6.1", "the real syllabus is numbered as it was");
  lacks(r.calls[0].prompt, "(currently:", "a question in the bucket, wherever the bucket sits, has no tag to keep");
  eq(r.resultOf(edited).topic_id, "t-1-1");
  eq(r.resultOf(queue[2]).topic_id, "t-junk", "the verdict finds the bucket where the admin put it");
  has(r.stats.note, "1 not a real question");
});

await test("with the bucket chapter sitting FIRST in a real subject, what is picked by number is still what was printed", async () => {
  // The printed list, the number → topic map and the chapter indexes must skip
  // the bucket TOGETHER. One of them off by one would mis-tag real questions
  // without a single error anywhere.
  const merged = bigTree();
  merged.subjects[0].chapters.unshift(structuredClone(JUNK.chapters[0]));
  // …and the bucket's topic, under another spelling, in the middle of a real chapter.
  merged.subjects[0].chapters[2].topics.splice(2, 0, { id: "t-junk-b", name: "Not Real Questions" });
  const queue = [jee(), jee(), jee(), jee()];
  const r = await run({
    queue,
    trees: { "root-jee": merged },
    answer: (q) =>
      q.stage === "B"
        ? q.questions.map(({ q: n }) =>
            n === 1 ? { q: n, t: 1 } : n === 2 ? { q: n, t: 36 } : n === 3 ? { q: n, t: 0, c: 1, nt: "Banking of Roads" } : { q: n, t: 9 })
        : undefined,
  });
  has(r.calls[0].prompt, "C1 Laws of Motion\n  1 Concept 1.1", "the first real chapter is C1 and its first topic is 1");
  has(r.calls[0].prompt, "  8 Concept 2.2\n  9 Concept 2.3", "the hidden topic takes no number inside a real chapter");
  has(r.calls[0].prompt, "C6 Optics\n  31 Concept 6.1");
  lacks(r.calls[0].prompt, "C7 ", "six real chapters, and no seventh for the bucket");
  lacks(r.calls[0].prompt, "Not Real Questions");
  eq(r.resultOf(queue[0]).topic_id, "t-1-1", "number 1 is the first real topic, not the bucket's");
  eq(r.resultOf(queue[1]).topic_id, "t-6-6", "the last number is the last real topic");
  const made = r.resultOf(queue[2]);
  eq([made.chapter_id, made.topic_name], ["c-1", "Banking of Roads"], "a new topic in chapter 1 goes to the first REAL chapter");
  eq(r.resultOf(queue[3]).topic_id, "t-2-3", "the number after the hidden topic is the topic printed beside it");
});

await test("the bucket's subject renamed by an admin is still not a subject of the exam", async () => {
  const renamed = withJunk(bigTree());
  renamed.subjects[1].name = "Junk Questions";
  const queue = [jee({ section_subject_id: null }), gibberish({ root_id: "root-jee", root_name: "JEE Main", section_name: "Physics", section_subject_id: null })];
  const r = await run({ queue, trees: { "root-jee": renamed }, answer: (q) => q.questions.map(({ q: n, line }) => (isJunk(line) ? { q: n, t: -2 } : { q: n, t: 1 })) });
  eq([r.stages, r.calls[0].subject], ["B", "Physics"], "one real subject: Stage A is still skipped");
  lacks(r.calls[0].prompt, "Junk Questions");
  eq(r.resultOf(queue[1]).topic_id, "t-junk", "tagged into the renamed bucket by id, not re-created under the old name");
  eq(r.stats.new_nodes, 0);
  const listed = await run({
    queue: [unit({ section_subject_id: null, section_name: "Session I" })],
    trees: { "root-ssc": (() => { const t = withJunk(TREE); t.subjects[2].name = "Junk Questions"; return t; })() },
  });
  has(listed.calls[0].prompt, "Subjects:\n1 General Awareness\n2 Numerical Ability\n\n", "Stage A lists the two real subjects only");
});

await test("a short question whose picture cannot be sent is marked as such, and never filed as 'not a real question'", async () => {
  // A relative path and a blob: URL mean nothing outside the browser that made them.
  const lost = unit({ text: "<p>{LOST} Question 5</p>", options: ["1", "2", "3", "4"], image_urls: ["/uploads/q5.png"] });
  const inline = unit({ text: '<p>{INLINE} Question 6 <img src="blob:http://localhost/abc"></p>', options: ["1", "2", "3", "4"] });
  const long = unit({ image_urls: ["/uploads/q7.png"] });
  const r = await run({
    queue: [lost, inline, long],
    answer: (q) => q.questions.map(({ q: n, line }) => (line.includes("Question") ? { q: n, t: -2 } : { q: n, t: 1 })),
  });
  has(r.calls[0].prompt, "(section: General Awareness) (its picture could not be attached) {LOST} Question 5");
  has(r.calls[0].prompt, "(its picture could not be attached) {INLINE} Question 6");
  eq(r.calls[0].prompt.split("could not be attached").length - 1, 2, "a long text stands without its picture: no note");
  eq(r.stages, "B", "no retry: like a picture that never reached Gemini, the answer is a guess");
  for (const u of [lost, inline]) {
    eq(r.resultOf(u).kind, "question");
    has(r.resultOf(u).error, "image unreachable");
  }
  eq(r.resultOf(long).topic_id, "t-rivers");
  eq(r.stats.new_nodes, 0, "nothing was filed in the bucket");
  lacks(r.stats.note ?? "", "not a real question");
  const sent = await run({ queue: [unit({ text: "<p>asdsa</p>", options: ["a", "b", "c", "d"], image_urls: ["https://cdn.test/q/ticket.jpg"] })], answer: () => [{ q: 1, t: -2 }] });
  lacks(sent.calls[0].prompt, "could not be attached", "a picture that is sent needs no note");
  eq(sent.applied[0].topic_name, "Not a Real Question", "gibberish beside a picture that WAS sent is filed as usual");
});

await test("a short question whose picture was lost ON THE WAY is not filed as 'not a real question' either", async () => {
  // The address looked sendable, Gemini refused it and the download failed, so
  // the model saw "Question 5" beside "Image 1: (not available)".
  const dead = () => unit({ text: "<p>Question 5</p>", options: ["1", "2", "3", "4"], image_urls: ["https://cdn.test/q/dead.png"] });
  const refused = { status: 400, message: "Invalid or unsupported file uri: https://cdn.test/q/dead.png", reason: "INVALID_ARGUMENT" };
  const noNetwork = async () => {
    throw new TypeError("fetch failed: getaddrinfo ENOTFOUND cdn.test");
  };
  const q5 = dead();
  const r = await run({ queue: [q5], fetch: noNetwork, answer: (q) => (q.n === 1 ? refused : [{ q: 1, t: -2 }]) });
  has(r.calls[1].prompt, "Question 5");
  eq(r.calls[1].parts.slice(1), [{ text: "Image 1: (not available)" }], "the second request went without the picture");
  const res = r.resultOf(q5);
  eq(res.kind, "question", "counted against the question: backoff, then 'needs attention'");
  has(res.error, "image unreachable");
  eq(r.stats.new_nodes, 0, "nothing was filed in the bucket");
  lacks(r.stats.note ?? "", "not a real question");
  // Only the VERDICT is distrusted. A topic given from the text alone is taken.
  const other = dead();
  const placed = await run({ queue: [other], fetch: noNetwork, answer: (q) => (q.n === 1 ? refused : [{ q: 1, t: 1 }]) });
  eq(placed.resultOf(other).topic_id, "t-rivers");
});

await test("the bucket TOPIC moved into a real chapter by an admin is still the bucket: hidden, not a tag to keep, and reused", async () => {
  const moved = bigTree(2);
  moved.subjects[0].chapters[1].topics.push({ id: "t-junk", name: "Not a Real Question" });
  const edited = jee({ reason: "edited", current_topic_id: "t-junk", current_path: "Physics > Work and Energy > Not a Real Question" });
  const junk = gibberish({ root_id: "root-jee", root_name: "JEE Main", section_name: "Physics", section_subject_id: "s-phy" });
  const r = await run({
    queue: [edited, junk],
    trees: { "root-jee": moved },
    answer: (q) => q.questions.map(({ q: n, line }) => (isJunk(line) ? { q: n, t: -2 } : { q: n, t: 12 })),
  });
  lacks(r.calls[0].prompt, "Not a Real Question", "never offered by number, in whatever chapter it sits");
  lacks(r.calls[0].prompt, "(currently:", "a tag the list does not offer is not shown as one to keep");
  eq(r.resultOf(edited).topic_id, "t-2-6", "twelve real topics are numbered; the hidden one takes no number");
  eq(r.resultOf(junk).topic_id, "t-junk", "the verdict reuses the bucket where the admin put it");
  eq(r.stats.new_nodes, 0, "and does not make a second one");
});

await test("only a subject NAMED for the bucket, or holding nothing else, is left out — a real one beside it is still a subject", async () => {
  // A section that names a real subject is believed even while that subject
  // holds only a bucket chapter an admin moved into it.
  const english = bigTree(2);
  english.subjects.push({ id: "s-eng", name: "English", chapters: [structuredClone(JUNK.chapters[0])] });
  const synonym = unit({ root_id: "root-jee", root_name: "JEE Main", section_name: "English", section_subject_id: "s-eng" });
  const r = await run({
    queue: [synonym],
    trees: { "root-jee": english },
    answer: (q) => (q.stage === "B" ? [{ q: 1, t: 0, nc: "Vocabulary", nt: "Synonyms and Antonyms" }] : undefined),
  });
  eq(r.calls[0].subject, "English", "Stage B is asked about English, not about the exam's other subject");
  lacks(r.calls[0].prompt, "Unclassified");
  const res = r.resultOf(synonym);
  eq([res.subject_id, res.chapter_name, res.topic_name], ["s-eng", "Vocabulary", "Synonyms and Antonyms"]);
  // A real subject whose only chapter is an EMPTY one called "Unclassified" is
  // not the bucket: it is still listed, so Stage A still has two subjects to choose from.
  const chemistry = bigTree(2);
  chemistry.subjects.push({ id: "s-chem", name: "Chemistry", chapters: [{ id: "c-x", name: "Unclassified", topics: [] }] });
  const anySection = unit({ root_id: "root-jee", root_name: "JEE Main", section_name: "Session I", section_subject_id: null });
  const two = await run({ queue: [anySection], trees: { "root-jee": chemistry } });
  eq(two.stages[0], "A", "two real subjects: nothing may be assumed into Physics");
  has(two.calls[0].prompt, "Subjects:\n1 Physics\n2 Chemistry\n");
});

await test("a subject proposed by the first batch — no chapters yet — is in the list the second batch chooses from", async () => {
  const queue = units(2, { section_subject_id: null, section_name: "Session I" });
  let asked = 0;
  const r = await run({
    queue,
    env: { TOPIC_TAGGER_BATCH: "1" },
    answer: (q) =>
      q.stage === "A"
        ? ++asked === 1 ? [{ q: 1, s: 0, new: "General Knowledge" }] : [{ q: 1, s: 3 }]
        : q.questions.map(({ q: n }) => ({ q: n, t: 0, nc: "Indian Geography", nt: "Rivers of India" })),
  });
  const stageA = r.calls.filter((c) => c.stage === "A");
  eq(stageA.length, 2, "one question per batch");
  has(stageA[1].prompt, "Subjects:\n1 General Awareness\n2 Numerical Ability\n3 General Knowledge\n", "a proposal has no chapters; that must not make it look like the bucket");
  eq(r.applied.map((x) => x.subject_name), ["General Knowledge", "General Knowledge"], "both land in the one new subject");
});

// ─── Results ────────────────────────────────────────────────────────────────
console.log("\n" + "─".repeat(60));
console.log(`  ${passed} passed, ${failed} failed`);
if (failures.length > 0) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  • ${f.name}\n    ${f.error}`);
}
console.log("─".repeat(60) + "\n");
process.exit(failed > 0 ? 1 : 0);
