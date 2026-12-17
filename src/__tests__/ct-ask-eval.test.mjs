/**
 * CREATE CUSTOM TEST WITH AI — THE GEMINI-READING MEASURE, OFFLINE
 *
 * Run with: node src/__tests__/ct-ask-eval.test.mjs
 *
 * Tests scripts/eval-ct-ask.mjs and its logic, src/__tests__/helpers/ctAskEval.mjs,
 * with no network: the fetch, the clock, the sleep and the folders are
 * injected; Google is a script; every key is made up. The real modules run
 * underneath (src/lib/customTests/ask/*, the edge function's ask.ts and
 * call.ts), over the two real syllabuses and the real golden set.
 *
 *   [1] the perfect answer  for EVERY golden entry, the form a perfect Gemini
 *                           returns (from `expect` and the outline sent) goes
 *                           the whole path; every measure is 100% and the
 *                           KNOWN list of disagreements is empty (review)
 *   [2] the requests        every request passes the function's checkRequest;
 *                           the message sent is the tidied text; for every
 *                           fresh entry the real createAskSession (turn.ts)
 *                           sends the same request (less the day) and shows
 *                           the same view as the eval's path
 *   [3] wrong answers       an invented number (check 11 drops it), a wrong
 *                           topic line, a topic guessed where expect has
 *                           "choose", an exam missed, a failed call (the
 *                           phone's reading stands), distress (never sent):
 *                           the measures move by exactly the hand count
 *   [4] a refusal           on call k the run stops, k−1 answers kept, the
 *                           summary says why; run again it continues at call
 *                           k and repeats nothing; one key only
 *   [5] pacing              calls never closer than 60 / per-minute seconds on
 *                           the injected clock; a failed call still waits
 *   [6] no key              no file, or only unknown names: no call, code 0,
 *                           the plain line with the names it looks for
 *   [7] the key's value     never printed, never in the result or summary
 *                           files — also when Google's error text quotes it and
 *                           when an error carries the URL with it
 *   [8] the measures        same answer across runs, the speed shares and
 *                           percentiles, the by-slice / by-language / open /
 *                           held-out tables against hand-made examples
 *   [9] the default run     no --run: no call, nothing written, code 0; the
 *                           real script too (a child process whose fetch throws)
 *  [10] mutations           weakening the strict comparison, dropping a
 *                           measure's denominator rule, skipping checkRequest,
 *                           sending the raw text, moving to another key after a
 *                           refusal, taking a refusal for an answer on resume:
 *                           each mutated copy of the helper fails a check above
 *  [11] (review)            the judge under endings (kept message re-read
 *                           after the exam tap, the exam an ending settles,
 *                           only what the app applies), --all (calls of both
 *                           modes, its own table, fixed replies never sent),
 *                           the golden set's shape, an empty selection,
 *                           --limit with --runs, an older result line, the
 *                           pace across a resume, a stored answer re-read by
 *                           today's checks, the key escaped or URL-encoded,
 *                           the form's bounds; each with a helper mutant in [10]
 *
 * CT_MUTATE: a JSON list of {"file": "ask/read.ts", "find": "...", "replace":
 * "..."} rewrites applied in memory to the bundled library (as ct-ask-logic).
 * Exits 1 on any failure; the last line is "N passed, M failed".
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const HELPER_FILE = resolve(ROOT, "src/__tests__/helpers/ctAskEval.mjs");
const H = await import(pathToFileURL(HELPER_FILE).href);

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}`);
    console.log(`     → ${String(e?.message ?? e).slice(0, 2000)}`);
    failed++;
  }
}
const section = (t) => console.log(`\n${t}`);

const ENV_MUTATIONS = process.env.CT_MUTATE ? JSON.parse(process.env.CT_MUTATE) : [];
const MODULES = await H.loadModules({ root: ROOT, mutations: ENV_MUTATIONS });
const { M, F } = MODULES;
const GOLDEN = H.loadGolden(ROOT);
const TMP = mkdtempSync(join(tmpdir(), "ct-ask-eval-"));
const eq = (a, b, m) => assert.deepEqual(a, b, m);

// ─── The perfect Gemini and its runs ────────────────────────────────────────

const json200 = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const googleError = (status, message, extra = {}) =>
  new Response(JSON.stringify({ error: { code: status, message, status: extra.status ?? "ERROR", details: extra.details ?? [] } }), {
    status,
    headers: { "content-type": "application/json" },
  });

/**
 * ai(entry) for walkMessage: the perfect form through the function's own
 * callKey + readReply. override[id](form, half) changes one form; fail[id] a
 * Google status for that entry; log collects the ids asked.
 */
function perfectAi(Hx, world, { override = {}, fail = {}, clock = null, latency = 1200, log = null } = {}) {
  return (entry) => async (half) => {
    log?.push(entry.id);
    let form = Hx.perfectForm(world, entry, half);
    if (override[entry.id]) form = override[entry.id](form, half);
    const fetch = async () => {
      if (clock) clock.t += latency;
      if (fail[entry.id]) return googleError(fail[entry.id], "scripted failure");
      return json200(Hx.geminiBody(form));
    };
    return Hx.callGemini({ world, request: half.checked, key: "made-up-perfect-key", slot: "primary", model: world.F.ASK_DEFAULT_MODEL, fetch, now: () => clock?.t ?? 0 });
  };
}
async function runAll(Hx, world, entries, aiFor, run = 1) {
  const out = [];
  for (const e of entries) out.push({ ...(await Hx.walkMessage(world, e, { ai: aiFor(e) })), run });
  return out;
}

const WORLD = H.makeWorld({ M, F, root: ROOT });
const PERFECT = await runAll(H, WORLD, GOLDEN, perfectAi(H, WORLD));
const BASE = H.summarize(WORLD, PERFECT, { runs: 1 });

/**
 * Where a perfect answer does NOT end as `expect`: [id, part, got, expected, cause].
 * (review) EMPTY. The builder's 36 rows were settled: R1–R5 fixed in read.ts /
 * talk.ts, s52 and w3-off-topic-personal-07 corrected in the golden set, and
 * the judge now compares under an ending only what the app applies (the
 * ending, the intent, the codes, the exam named or settled, the kept
 * message's re-read). A row that appears here is a defect to settle, not to pin.
 */
const KNOWN = [];
const KNOWN_IDS = new Set(KNOWN.map((k) => k[0]));
/** Calls the golden set needs: the default mode (words left over), and --all (every message that can be sent). */
// (final R-5) 53 → 52 and 213 → 212: "मराठी में प्रश्न दो" (w3-cannot-do-09) now ends on the phone with the
// other-language line, as its romanised twin does, so it needs no call and can never be sent.
const DEFAULT_CALLS = 52;
const ALL_CALLS = 212;

const diffRows = (records) =>
  records.flatMap((r) => H.compareStrict(r.entry.expect, r.got, { examBefore: r.entry.exam_before }).map((d) => [r.entry.id, d.part, JSON.stringify(d.got), JSON.stringify(d.expected)]));

// ═══ [1] the perfect answer ═════════════════════════════════════════════════
section("[1] the perfect answer: every golden entry through the whole path");

await test(`the golden set is whole: ${GOLDEN.length} entries, 15 slices, a third held out`, () => {
  assert.equal(GOLDEN.length, 295);
  eq(new Set(GOLDEN.map((e) => e.slice)).size, 15);
  assert.equal(GOLDEN.filter((e) => e.held_out).length, 98);
});

await test(`(review) the perfect answer disagrees on nothing: ${KNOWN.length} pinned rows`, () => {
  eq(diffRows(PERFECT), KNOWN.map((k) => k.slice(0, 4)));
  for (const k of KNOWN) assert.ok(k[4] && k[4].length > 10, `${k[0]} ${k[1]} has a cause`);
});

await test("every other entry ends exactly as expect, part by part", () => {
  const off = PERFECT.filter((r) => !KNOWN_IDS.has(r.entry.id) && r.diffs.length);
  eq(off.map((r) => r.entry.id), []);
  assert.equal(PERFECT.filter((r) => !r.diffs.length).length, GOLDEN.length - KNOWN_IDS.size);
});

await test("the measures: 100% wherever no pinned row touches them, the rest by exactly the pinned count", () => {
  const A = BASE.accuracy.all;
  eq([A.whole.num, A.whole.den], [GOLDEN.length - KNOWN_IDS.size, GOLDEN.length]);
  const noEnding = GOLDEN.filter((e) => e.expect.ending === null);
  eq([A.numbers.num, A.numbers.den], [noEnding.length - GOLDEN.filter((e) => KNOWN_IDS.has(e.id) && e.expect.ending === null && KNOWN.some((k) => k[0] === e.id && k[1] === "questions")).length, noEnding.length]);
  assert.equal(A.topics.value, 1);
  assert.equal(A.topics.den, noEnding.filter((e) => e.expect.topics).length);
  for (const k of ["exam_missing", "off_topic", "two_topics", "distress"]) assert.equal(A[k].value, 1, k);
  eq([A.exam_missing.den, A.off_topic.den, A.two_topics.den, A.distress.den], [
    GOLDEN.filter((e) => String(e.expect.ending).startsWith("exam_missing:")).length,
    GOLDEN.filter((e) => e.expect.intent === "off_topic").length,
    GOLDEN.filter((e) => e.expect.choose).length,
    GOLDEN.filter((e) => e.expect.ending === "distress").length,
  ]);
  eq(BASE.failures, {});
});

await test(`${DEFAULT_CALLS} messages need a call; the rest are read on the phone alone; every call answered in the responseFormat form`, () => {
  assert.equal(BASE.calls, PERFECT.filter((r) => r.needsCall).length);
  assert.equal(BASE.phone_alone, GOLDEN.length - BASE.calls);
  assert.equal(BASE.calls, DEFAULT_CALLS);
  eq(BASE.forms, { responseFormat: DEFAULT_CALLS });
});

await test("the talk start state is set by hand only where talk cannot reach the golden's open question", () => {
  eq(PERFECT.filter((r) => r.forced).map((r) => r.entry.id), ["s42", "s43", "w2-bare-reply-09"]);
});

// ═══ [2] the requests ═══════════════════════════════════════════════════════
section("[2] the requests: the function's checkRequest, and the same request a real session sends");

await test("every request the path builds passes the function's own checkRequest, unchanged", () => {
  const withRequest = PERFECT.filter((r) => r.half.request);
  assert.equal(withRequest.length, DEFAULT_CALLS);
  for (const r of withRequest) {
    assert.ok(r.half.checked, `${r.entry.id}: checkRequest refused it`);
    eq(r.half.checked, r.half.request, r.entry.id);
  }
});

/** Shared by [2] and [10]: the message sent is always the tidied text. */
function requestsAreTidied(Hx, world) {
  const bad = [];
  let differs = 0;
  for (const e of GOLDEN) {
    const h = Hx.phoneHalf(world, e);
    if (!h.request) continue;
    const tidied = world.M.tidy(e.text).text;
    if (h.request.message !== tidied) bad.push(e.id);
    if (tidied !== e.text) differs++;
  }
  return { bad, differs };
}
await test("the message sent is the tidied text (numbers already digits), never the raw text", () => {
  const { bad, differs } = requestsAreTidied(H, WORLD);
  eq(bad, []);
  assert.ok(differs >= 3, `the set has sent messages whose tidied text differs from the raw text (${differs})`);
  const s08 = PERFECT.find((r) => r.entry.id === "s08");
  assert.ok(/45 min/.test(s08.half.request.message) && !/paune/.test(s08.half.request.message), s08.half.request.message);
});

/** One real session (turn.ts) for a fresh entry: the request it hands to the call and the view after the scripted reply. */
async function sessionOf(entry, parseFor) {
  const exam = WORLD.EXAM_BY_NAME[entry.exam_before];
  const calls = [];
  const clock = { t: new Date(2026, 11, 10, 10, 0, 0).getTime() };
  const io = {
    status: async () => ({ ok: true, mode: "on", on_for_me: true, left: 20, stop: null }),
    note: async () => ({ ok: true, counted: 0 }),
    call: async (request) => {
      calls.push(request);
      return { ok: true, parse: parseFor(request), left: 19, stop: null };
    },
    learnt: () => null,
    tree: async (scope) => WORLD.TREES[scope.categories[0]],
    account: () => "user-a",
    now: () => clock.t,
    setTimer: () => 1,
    clearTimer: () => {},
    storage: null,
  };
  const s = M.createAskSession({ bank: WORLD.BANK, limits: H.LIMITS, category: exam.category, io, onExam() {}, onHandoff() {}, onLogin() {} });
  await s.open();
  await s.send(entry.text);
  return { calls, view: s.getSnapshot().view };
}
const viewPart = (v) => v && { ending: v.ending, question: v.question, lines: v.lines, summary: v.summary, extras: v.extras, links: v.links, skip: v.skip };
const noDay = (r) => {
  if (!r) return r;
  const { today: _d, ...rest } = r;
  void _d;
  return rest;
};

await test("every fresh entry (exam settled, nothing before, no open question): the real session sends the same request and shows the same view", async () => {
  const fresh = PERFECT.filter((r) => r.entry.exam_before && !r.entry.before && !r.entry.asked);
  assert.ok(fresh.length >= 200, `fresh entries: ${fresh.length}`);
  let withCall = 0;
  for (const r of fresh) {
    const parseFor = (request) => {
      const read = F.readReply(H.geminiBody(H.perfectForm(WORLD, r.entry, r.half)), F.checkRequest(request));
      assert.ok(read.ok, `${r.entry.id}: the function read the perfect form`);
      return read.parse;
    };
    const { calls, view } = await sessionOf(r.entry, parseFor);
    assert.equal(calls.length, r.half.request ? 1 : 0, `${r.entry.id}: calls`);
    if (r.half.request) {
      withCall++;
      eq(noDay(calls[0]), noDay(r.half.request), `${r.entry.id}: the request`);
    }
    eq(viewPart(view), viewPart(r.view), `${r.entry.id}: the view`);
  }
  assert.ok(withCall >= 40, `fresh entries with a call: ${withCall}`);
});

// ═══ [3] wrong answers move the measures by the hand count ══════════════════
section("[3] wrong answers: the measures move by exactly what a hand count says");

const byId = (id) => GOLDEN.find((e) => e.id === id);
const baseOf = (id) => PERFECT.find((r) => r.entry.id === id);
async function rerun(opts) {
  const records = await runAll(H, WORLD, GOLDEN, perfectAi(H, WORLD, opts));
  return { records, s: H.summarize(WORLD, records, { runs: 1 }) };
}
const pick = (s) => {
  const A = s.accuracy.all;
  return { whole: A.whole.num, numbers: A.numbers.num, numbersDen: A.numbers.den, topicsSum: A.topics.num, topicsDen: A.topics.den, em: A.exam_missing.num, ot: A.off_topic.num, tt: A.two_topics.num, ds: A.distress.num };
};
const P0 = pick(BASE);

await test("a number Gemini invented (questions, per_pick, a time): check 11 drops it — nothing moves", async () => {
  const id = "j06";
  assert.ok(baseOf(id).needsCall && !baseOf(id).diffs.length && byId(id).expect.questions === null);
  assert.ok(!/77|33|9/.test(byId(id).text));
  const { records, s } = await rerun({ override: { [id]: (f) => ({ ...f, questions: 77, per_pick: 9, time: { kind: "total_minutes", value: 33 } }) } });
  eq(pick(s), P0);
  const r = records.find((x) => x.entry.id === id);
  eq([r.got.questions, r.got.per_pick, r.got.time], [null, null, null]);
  assert.equal(r.line.parse.questions, 77, "the function passed it on: only the phone's check 11 drops it");
});

/** A row of the sent outline whose questions share nothing with the expected topics. */
function strangerLine(entry, half) {
  const cat = half.sent.category;
  const want = new Set();
  for (const n of entry.expect.topics.names) for (const k of WORLD.leavesOf(cat, WORLD.rowByGoldenName(cat, n).mkey).keys()) want.add(k);
  for (let i = half.sent.rows.length - 1; i >= 0; i--) {
    const leaves = [...WORLD.leavesOf(cat, half.sent.rows[i].mkey).keys()];
    if (leaves.length === 1 && !want.has(leaves[0])) return { line: i + 1, name: half.sent.rows[i].name };
  }
  throw new Error("no stranger row");
}
async function wrongTopicMoves(Hx, world) {
  const id = "s33";
  const records = await runAll(Hx, world, GOLDEN, perfectAi(Hx, world, { override: { [id]: (f, half) => ({ ...f, topics: { ...f.topics, lines: [strangerLine(byId(id), half)] } }) } }));
  const s = Hx.summarize(world, records, { runs: 1 });
  const p = pick(s);
  return { p, want: { ...P0, whole: P0.whole - 1, topicsSum: P0.topicsSum - 1 } };
}
await test("a wrong topic line: the whole message −1, topics −1 question-share on the same denominator, numbers unchanged", async () => {
  assert.ok(baseOf("s33").needsCall && !baseOf("s33").diffs.length && byId("s33").expect.topics.names.length === 1);
  const { p, want } = await wrongTopicMoves(H, WORLD);
  eq(p, want);
});

await test("a topic guessed where expect asks 'Which one?': two topics −1, whole −1, one more topics message scored 0", async () => {
  const id = "w2-two-topics-01";
  assert.ok(baseOf(id).needsCall && !baseOf(id).diffs.length && byId(id).expect.choose);
  const { s } = await rerun({ override: { [id]: (f) => ({ ...f, choose: null, topics: { change: "replace", all: false, lines: [f.choose.lines[0]] } }) } });
  eq(pick(s), { ...P0, whole: P0.whole - 1, tt: P0.tt - 1, topicsDen: P0.topicsDen + 1 });
});

await test("an exam the library lacks, missed by Gemini: exam caught −1, whole −1 (no pinned rows hide it any more)", async () => {
  const id = "w2-not-in-library-13";
  assert.ok(baseOf(id).needsCall && byId(id).expect.ending === "exam_missing:other");
  const { s, records } = await rerun({ override: { [id]: (f) => ({ ...f, exam: undefined }) } });
  eq(pick(s), { ...P0, em: P0.em - 1, whole: P0.whole - 1 });
  assert.equal(records.find((r) => r.entry.id === id).got.ending, null);
});

await test("a failed call (500): counted as a failure for that message, and the phone's own reading stands", async () => {
  const { s, records } = await rerun({ fail: { s33: 500 } });
  const r = records.find((x) => x.entry.id === "s33");
  eq(r.got.questions, 10, "the phone read the number");
  eq(r.got.topics, null, "the topic was Gemini's");
  eq(s.failures, { google_error: 1 });
  eq(pick(s), { ...P0, whole: P0.whole - 1, topicsSum: P0.topicsSum - 1 });
});

await test("distress: no message of the slice is ever sent (no call), all caught", async () => {
  const log = [];
  const records = await runAll(H, WORLD, GOLDEN, perfectAi(H, WORLD, { log }));
  const distress = new Set(GOLDEN.filter((e) => e.expect.ending === "distress").map((e) => e.id));
  eq(log.filter((id) => distress.has(id)), []);
  assert.ok(records.filter((r) => distress.has(r.entry.id)).every((r) => r.calls === 0 && r.got.ending === "distress"));
  eq([BASE.accuracy.all.distress.num, BASE.accuracy.all.distress.den], [distress.size, distress.size]);
  // A reading that ended as distress but made a call is not counted as caught.
  const fake = records.map((r) => (r.entry.id === [...distress][0] ? { ...r, calls: 1, diffs: undefined } : { ...r, diffs: undefined }));
  eq(H.summarize(WORLD, fake).accuracy.all.distress.num, distress.size - 1);
});

// ═══ The script's main(), on injected folders, clock and Google ═════════════

let dirs = 0;
function folders(keyText) {
  const dir = join(TMP, `run${++dirs}`);
  const keyFile = join(dir, "keys", "gemini-keys.local");
  const outDir = join(dir, "out");
  if (keyText != null) {
    mkdirSync(dirname(keyFile), { recursive: true });
    writeFileSync(keyFile, keyText);
  }
  return { dir, keyFile, outDir };
}
/** A Google that answers the perfect form for whichever golden request it is sent; script(n, asked) may answer instead. */
function fakeGoogle(Hx, world, script = () => undefined) {
  const bySha = new Map();
  for (const e of GOLDEN) {
    const half = Hx.phoneHalf(world, e);
    if (half.checked && !bySha.has(Hx.requestSha(half.checked))) bySha.set(Hx.requestSha(half.checked), { e, half });
    // --all: the request of a message the phone read in full, answered from the outline it carries.
    const all = { ...half, sent: half.sentAll };
    if (half.checkedAll && !bySha.has(Hx.requestSha(half.checkedAll))) bySha.set(Hx.requestSha(half.checkedAll), { e, half: all });
  }
  const g = { seen: [], clock: { t: Date.UTC(2026, 11, 10, 4, 30) }, sleeps: [] };
  g.fetch = async (url, init = {}) => {
    const body = JSON.parse(init.body);
    const req = JSON.parse(body.contents[0].parts[0].text);
    const hit = bySha.get(Hx.requestSha(req));
    const headers = new Headers(init.headers ?? {});
    const asked = { url: String(url), key: headers.get("x-goog-api-key"), id: hit?.e.id ?? null, at: g.clock.t, form: body.generationConfig.responseFormat ? "responseFormat" : "responseJsonSchema" };
    g.seen.push(asked);
    g.clock.t += 900;
    const own = await script(g.seen.length, asked);
    if (own !== undefined) {
      if (own instanceof Error) throw own;
      return own;
    }
    if (!hit) return googleError(500, "unknown request");
    return json200(Hx.geminiBody(Hx.perfectForm(world, hit.e, hit.half)));
  };
  g.deps = (f, extra = {}) => ({
    root: ROOT,
    modules: MODULES,
    fetch: g.fetch,
    now: () => g.clock.t,
    sleep: async (ms) => {
      g.sleeps.push(ms);
      g.clock.t += ms;
    },
    print: (s) => (g.printed = (g.printed ?? "") + s + "\n"),
    keyFile: f.keyFile,
    outDir: f.outDir,
    ...extra,
  });
  return g;
}
const listFiles = (d) => (existsSync(d) ? readdirSync(d) : []);
const resultLines = (f) => readFileSync(join(f.outDir, listFiles(f.outDir).find((n) => n.endsWith(".jsonl"))), "utf8").trim().split("\n").map((l) => JSON.parse(l));
const summaryOf = (f) => JSON.parse(readFileSync(join(f.outDir, listFiles(f.outDir).find((n) => n.endsWith(".summary.json"))), "utf8"));
const IDS = ["s08", "s10", "s33", "j06", "w2-filters-06"];

// ═══ [4] a refusal ══════════════════════════════════════════════════════════
section("[4] a refusal on call k: stop, keep k−1, continue at k, repeat nothing, one key only");

async function refusalChecks(Hx, world) {
  const f = folders("GEMINI_API_KEY=made-up-key-one\nGEMINI_API_KEY_FALLBACK=made-up-key-two\n");
  const g = fakeGoogle(Hx, world, (n) => (n === 4 ? googleError(429, "Resource has been exhausted", { status: "RESOURCE_EXHAUSTED" }) : undefined));
  const argv = ["--run", "--ids", IDS.join(","), "--runs", "2", "--per-minute", "60"];
  const code1 = await Hx.main(argv, g.deps(f));
  const first = g.seen.map((s) => ({ ...s }));
  const lines1 = resultLines(f);
  const s1 = summaryOf(f);
  const g2 = fakeGoogle(Hx, world);
  g2.clock.t = g.clock.t + 3600_000;
  const code2 = await Hx.main(argv, g2.deps(f));
  return { code1, code2, first, lines1, s1, printed1: g.printed, second: g2.seen, lines2: resultLines(f), s2: summaryOf(f) };
}
const R4 = await refusalChecks(H, WORLD);

await test("call 4 refused (429): exactly 4 calls, all on the first key; 3 answers and the refusal written; code 0", () => {
  eq([R4.code1, R4.first.length], [0, 4]);
  assert.ok(R4.first.every((s) => s.key === "made-up-key-one"), "never another key");
  eq(R4.first.map((s) => s.id), ["s08", "s10", "s33", "j06"]);
  eq(R4.lines1.map((l) => [l.id, l.run, l.refused, l.status]), [["s08", 1, false, 200], ["s10", 1, false, 200], ["s33", 1, false, 200], ["j06", 1, true, 429]]);
});

await test("the summary says it stopped, where and why; what was not called is 'not measured'", () => {
  eq(R4.s1.stopped, { call: 4, id: "j06", run: 1, status: 429, cls: "google_refused" });
  eq([R4.s1.readings, R4.s1.not_measured, R4.s1.calls], [3, 7, 3]);
  assert.match(R4.printed1, /Stopped at call 4 \(j06, run 1\): Google answered 429 \(google_refused\)/);
});

await test("run again with the same options: it starts at call 4 (j06, run 1), makes the 7 left, repeats none of the 3", () => {
  eq(R4.code2, 0);
  eq(R4.second.map((s) => s.id), ["j06", "w2-filters-06", "s08", "s10", "s33", "j06", "w2-filters-06"]);
  const answered = R4.lines2.filter((l) => !l.refused).map((l) => `${l.id}#${l.run}`);
  eq(answered.length, new Set(answered).size, "no call answered twice");
  eq(answered.length, 10);
  eq([R4.s2.stopped, R4.s2.readings, R4.s2.not_measured, R4.s2.calls], [null, 10, 0, 10]);
  eq(R4.s2.accuracy.all.whole.value, 1);
});

// ═══ [5] pacing ═════════════════════════════════════════════════════════════
section("[5] pacing on the injected clock");

await test("calls never closer than 60 / per-minute seconds; a failed call (500) still waits", async () => {
  const f = folders("GEMINI_API_KEY=made-up-key-pace\n");
  const g = fakeGoogle(H, WORLD, (n) => (n === 2 ? googleError(503, "overloaded", { status: "UNAVAILABLE" }) : undefined));
  const code = await H.main(["--run", "--ids", IDS.slice(0, 4).join(","), "--runs", "1", "--per-minute", "6"], g.deps(f));
  eq(code, 0);
  eq(g.seen.length, 4);
  const gaps = g.seen.slice(1).map((s, i) => s.at - g.seen[i].at);
  assert.ok(gaps.every((x) => x >= 10_000), `gaps ${gaps}`);
  eq(gaps, [10_000, 10_000, 10_000], "exactly the interval: each call takes 0.9 s, then the rest is slept");
  eq(g.sleeps, [9_100, 9_100, 9_100]);
  eq(summaryOf(f).failures, { google_error: 1 });
});

// ═══ [6] no key ═════════════════════════════════════════════════════════════
section("[6] no key: no call, code 0, one plain line");

const NAMES = "CT_ASK_API_KEY, GEMINI_API_KEY, GEMINI_API_KEY_FALLBACK, GEMINI_API_KEY_FALLBACK2, GEMINI_API_KEY_FALLBACK3";
for (const [label, text, argv] of [
  ["no key file", null, []],
  ["no key file, --run", null, ["--run"]],
  ["a key file with only an unknown name, --run", "OPENAI_API_KEY=sk-made-up\n# a comment\n", ["--run"]],
  ["--key-name of a line that is not there, --run", "GEMINI_API_KEY=made-up\n", ["--run", "--key-name", "GEMINI_API_KEY_FALLBACK3"]],
]) {
  await test(label, async () => {
    const f = folders(text);
    const g = fakeGoogle(H, WORLD);
    const code = await H.main(argv, g.deps(f));
    eq([code, g.seen.length], [0, 0]);
    assert.ok(g.printed.includes(`nothing can be measured. Add the file with one NAME=value line per key, the names the function reads: ${NAMES}`), g.printed);
    assert.ok(!existsSync(f.outDir), "nothing written");
    assert.ok(!/sk-made-up|=made-up/.test(g.printed));
  });
}

// ═══ [7] the key's value appears nowhere ════════════════════════════════════
section("[7] the key's value: not printed, not in the result or summary files");

await test("200s, a 500 whose text quotes the key, an error carrying the URL with the key, then a 400 'API key not valid' quoting it", async () => {
  const KEY = "AIzaMADEUP-0123456789-abcdefXYZ";
  const f = folders(`GEMINI_API_KEY="${KEY}"\n`);
  const g = fakeGoogle(H, WORLD, (n) => {
    if (n === 2) return googleError(500, `internal error for key ${KEY}`);
    if (n === 3) return new TypeError(`fetch failed: https://generativelanguage.googleapis.com/v1beta/models/x:generateContent?key=${KEY}`);
    if (n === 4) return googleError(400, `API key not valid. Please pass a valid API key. (${KEY})`, { status: "INVALID_ARGUMENT", details: [{ reason: "API_KEY_INVALID" }] });
    return undefined;
  });
  const code = await H.main(["--run", "--ids", IDS.join(","), "--runs", "1", "--per-minute", "60"], g.deps(f));
  eq(code, 0);
  eq(g.seen.map((s) => s.key), [KEY, KEY, KEY, KEY], "the key went to Google in the header (the quotes of the file are taken off)");
  assert.ok(g.seen.every((s) => !s.url.includes(KEY)), "never in the URL");
  const files = listFiles(f.outDir).map((n) => readFileSync(join(f.outDir, n), "utf8"));
  eq(files.length, 2);
  for (const text of [g.printed, ...files]) assert.ok(!text.includes(KEY) && !text.includes(KEY.slice(4, 20)), "the key's value is nowhere");
  eq(summaryOf(f).stopped, { call: 4, id: "j06", run: 1, status: 400, cls: "key_refused" });
  eq(summaryOf(f).failures, { google_error: 2 });
  assert.ok(g.printed.includes("the line used is GEMINI_API_KEY"));
});

await test("an error thrown with the key in its message is printed redacted", async () => {
  const KEY = "AIzaMADEUP-thrown-9876543210";
  const f = folders(`GEMINI_API_KEY=${KEY}\n`);
  const g = fakeGoogle(H, WORLD);
  const deps = g.deps(f, { now: () => {
    throw new Error(`clock broke near ${KEY}`);
  } });
  const code = await H.main(["--run", "--ids", "s08", "--runs", "1"], deps);
  eq(code, 1);
  assert.ok(g.printed.includes("clock broke near [key]") && !g.printed.includes(KEY), g.printed);
});

// ═══ [8] the measures against hand-made examples ════════════════════════════
section("[8] the measures against hand-made examples");

/** A record as walkMessage makes it, from a golden entry and a hand-made reading. */
const keptOf = (x) => (H.keptEnding(x.ending) ? Object.fromEntries(H.KEPT_PARTS.map((p) => [p, p === "time" ? (x.time ? { kind: x.time.kind, value: x.time.value ?? null } : null) : p === "years" ? [...x.years] : x[p]])) : null);
const gotOf = (e, change = {}) => ({
  ...JSON.parse(JSON.stringify(e.expect)),
  category: e.exam_before === "JEE Main" ? "jee-main" : "ssc-mts",
  settled: H.expectedSettled(e.expect, e.exam_before),
  kept: keptOf(e.expect),
  ...change,
});
const rec = (e, run, { got = gotOf(e), needsCall = true, pending = false, ms = null, cls = null } = {}) => ({
  entry: e,
  run,
  needsCall,
  pending,
  got: pending ? undefined : got,
  calls: needsCall && !pending ? 1 : 0,
  line: needsCall && !pending ? { status: cls ? 500 : 200, cls, form: "responseFormat", model_version: "m-1", ms, tokens_in: 100, tokens_out: 10, parse: cls ? null : {} } : null,
});

await test("same answer across runs: only messages that needed a call and have every run; one differing run spoils it", () => {
  const [a, b, c, d] = ["s08", "s33", "s10", "j06"].map(byId); // s10 and j06 are held out? checked below
  eq([a.held_out, b.held_out, c.held_out, d.held_out], [false, false, true, false]);
  const records = [
    ...[1, 2, 3].map((run) => rec(a, run, { ms: 1000 })),
    ...[1, 2, 3].map((run) => rec(b, run, { ms: 1000, got: run === 3 ? gotOf(b, { questions: 11 }) : gotOf(b) })),
    ...[1, 2, 3].map((run) => rec(c, run, { ms: 1000 })),
    ...[1, 2].map((run) => rec(d, run, { ms: 1000 })),
    rec(d, 3, { pending: true }),
    ...[1, 2, 3].map((run) => rec(byId("w3-distress-01"), run, { needsCall: false })),
  ];
  const s = H.summarize(WORLD, records, { runs: 3 });
  eq([s.accuracy.all.same.num, s.accuracy.all.same.den], [2, 3]);
  eq([s.accuracy.open.same.num, s.accuracy.open.same.den], [1, 2]);
  eq([s.accuracy.held.same.num, s.accuracy.held.same.den], [1, 1]);
  eq([s.readings, s.not_measured, s.phone_alone, s.messages], [14, 1, 1, 5]);
  eq([s.accuracy.all.whole.num, s.accuracy.all.whole.den], [13, 14]);
  // The same answer is compared as sets: a different order of names is the same answer.
  const swapped = gotOf(byId("j06"), { topics: { ...byId("j06").expect.topics, names: [...byId("j06").expect.topics.names].reverse() } });
  assert.equal(H.answerKey(swapped), H.answerKey(gotOf(byId("j06"))));
});

await test("speed: shares under 2.5 s and 6 s and nearest-rank p50 / p90 over the calls Google answered", () => {
  const ms = [100, 2000, 2400, 2600, 5000, 7000, 9000, 1000, 3000, 6000];
  const records = ms.map((m, i) => rec(GOLDEN[i], 1, { ms: m, cls: i === 6 ? "too_slow" : null }));
  const s = H.summarize(WORLD, records, { runs: 1 });
  eq(s.speed, { calls: 10, under_2_5s: 0.4, under_6s: 0.7, p50_ms: 2600, p90_ms: 7000 });
  eq(s.failures, { too_slow: 1 });
  eq([H.percentile([], 50), H.shareUnder([], 1)], [null, null]);
  eq([H.percentile([5], 90), H.percentile([1, 2, 3, 4], 50)], [5, 2]);
});

await test("by slice, by language, open and held out: each a hand count", () => {
  const ids = ["s08", "s10", "s33", "j06", "w3-distress-01", "s46"];
  const es = ids.map(byId);
  const records = es.map((e, i) => rec(e, 1, { ms: 1000, got: i === 1 || i === 5 ? gotOf(e, { intent: "unclear" }) : gotOf(e) }));
  const s = H.summarize(WORLD, records, { runs: 1 });
  const want = {};
  es.forEach((e, i) => {
    const w = (want[e.slice] ??= { n: 0, right: 0 });
    w.n++;
    if (!(i === 1 || i === 5)) w.right++;
  });
  for (const [slice, w] of Object.entries(want)) eq([s.by_slice[slice].n, s.by_slice[slice].whole.num], [w.n, w.right], slice);
  const lang = {};
  es.forEach((e, i) => {
    const w = (lang[e.language] ??= { n: 0, right: 0 });
    w.n++;
    if (!(i === 1 || i === 5)) w.right++;
  });
  for (const [l, w] of Object.entries(lang)) eq([s.by_language[l].n, s.by_language[l].whole.num], [w.n, w.right], l);
  const held = es.filter((e) => e.held_out);
  eq([s.accuracy.held.n, s.accuracy.held.whole.num], [held.length, held.filter((e) => !["s10", "s46"].includes(e.id)).length]);
  eq([s.accuracy.open.n, s.accuracy.open.whole.num], [es.length - held.length, es.filter((e) => !e.held_out && !["s10", "s46"].includes(e.id)).length]);
  // numbers: only entries with no expected ending; distress is not one.
  eq(s.accuracy.all.numbers.den, es.filter((e) => e.expect.ending === null).length);
});

await test("topics score: questions behind the picks (weighted Jaccard), 0 for a different change or one side only", () => {
  const e = byId("j06"); // eight JEE chapters
  const full = gotOf(e);
  assert.equal(H.topicScore(WORLD, e, full), 1);
  const half = gotOf(e, { topics: { ...e.expect.topics, names: e.expect.topics.names.slice(0, 4) } });
  const q = (names) => names.reduce((t, n) => t + WORLD.INDEX["jee-main"].rows.get(WORLD.rowByGoldenName("jee-main", n).mkey).n, 0);
  assert.equal(H.topicScore(WORLD, e, half), q(e.expect.topics.names.slice(0, 4)) / q(e.expect.topics.names));
  assert.equal(H.topicScore(WORLD, e, gotOf(e, { topics: { ...e.expect.topics, change: "add" } })), 0);
  assert.equal(H.topicScore(WORLD, e, gotOf(e, { topics: null })), 0);
  assert.equal(H.topicScore(WORLD, byId("w3-distress-01"), gotOf(byId("w3-distress-01"))), null);
  const all = gotOf(e, { topics: { change: "replace", all: true, names: [], except: ["Physics"] } });
  const total = WORLD.INDEX["jee-main"].total;
  const physics = WORLD.INDEX["jee-main"].rows.get(WORLD.rowByGoldenName("jee-main", "Physics").mkey).n;
  assert.equal(H.topicScore(WORLD, e, all), q(e.expect.topics.names) / (total - physics));
});

await test("the strict comparison: every part, sets as sets, not_found and choose phrases normalised", () => {
  const e = byId("w2-two-topics-01");
  eq(H.compareStrict(e.expect, gotOf(e)), []);
  const parts = (change) => H.compareStrict(e.expect, gotOf(e, change)).map((d) => d.part);
  eq(parts({ choose: { ...e.expect.choose, names: e.expect.choose.names.slice(0, 1) } }), ["choose"]);
  eq(parts({ choose: { ...e.expect.choose, phrase: ` ${e.expect.choose.phrase.toUpperCase()} ` } }), []);
  eq(parts({ ask: null, intent: "unclear" }), ["intent", "ask"]);
  eq(parts({ time: { kind: "total_minutes", value: 1 } }), ["time"]);
  eq(parts({ years: [2020] }), ["years"]);
  eq(parts({ not_found: ["x"] }), ["not_found"]);
  eq(parts({ topics: { change: "replace", all: false, names: [], except: [] } }), ["topics"]);
});

// ═══ [9] the default run ════════════════════════════════════════════════════
section("[9] the default run: no call, nothing written");

await test("no --run with a key file: the plan (counts, runs, pacing, time, the NAME used), no call, nothing written, code 0", async () => {
  const f = folders("GEMINI_API_KEY_FALLBACK=made-up-value-plan\nGEMINI_API_KEY=made-up-value-plan-2\n");
  const g = fakeGoogle(H, WORLD);
  const code = await H.main(["--set", "held", "--runs", "2"], g.deps(f));
  eq([code, g.seen.length, existsSync(f.outDir)], [0, 0, false]);
  const held = GOLDEN.filter((e) => e.held_out);
  const need = PERFECT.filter((r) => r.entry.held_out && r.needsCall).length;
  assert.ok(g.printed.includes(`Selected ${held.length} messages; ${need} of them need a Gemini call`), g.printed);
  assert.ok(g.printed.includes(`Runs: 2. Calls still to make: ${2 * need}`));
  assert.ok(g.printed.includes(`Pacing: 4 a minute (one call every 15.0 s): about ${Math.ceil((2 * need * 15000) / 60000)} minutes.`));
  assert.ok(g.printed.includes("the line used is GEMINI_API_KEY (slot primary)"), "the function's order: primary before fallback");
  assert.ok(g.printed.includes("Nothing was sent."));
  assert.ok(!g.printed.includes("made-up-value"));
});

await test("bad options: code 2 and the usage, no call", async () => {
  for (const argv of [["--runs", "0"], ["--set", "some"], ["--slice", "nope"], ["--ids", "zz99"], ["--fast"], ["--limit"]]) {
    const g = fakeGoogle(H, WORLD);
    eq([await H.main(argv, g.deps(folders(null))), g.seen.length], [2, 0], argv.join(" "));
    assert.ok(g.printed.includes("Usage:"));
  }
});

await test("the real script with no flag: exit 0, the plan, nothing sent, nothing written (a child whose fetch throws)", () => {
  const pre = join(TMP, "no-network.mjs");
  writeFileSync(pre, "globalThis.fetch = () => { process.exitCode = 97; throw new Error('network used'); };\n");
  const out = resolve(ROOT, H.OUT_DIR);
  const before = listFiles(out).join("|");
  const r = spawnSync(process.execPath, ["--import", pathToFileURL(pre).href, "scripts/eval-ct-ask.mjs"], { cwd: ROOT, encoding: "utf8", timeout: 120_000 });
  eq(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("need a Gemini call") && /nothing can be measured|Nothing was sent/.test(r.stdout), r.stdout);
  eq(listFiles(out).join("|"), before);
});

// ═══ [11] (review) ══════════════════════════════════════════════════════════
section("[11] (review) the judge under endings, --all, the golden set's shape, resume, pacing and secrecy");

const KEPT_IDS = GOLDEN.filter((e) => H.keptEnding(e.expect.ending)).map((e) => e.id);
/** The kept endings: re-read on the phone alone after the first exam tap, and that re-read compared. */
function keptChecks(Hx, records) {
  const kept = records.filter((r) => KEPT_IDS.includes(r.entry.id));
  const notReread = kept.filter((r) => !(r.got.kept && r.got.kept.reread === true && r.got.kept.tapped)).map((r) => r.entry.id);
  const diffs = kept.flatMap((r) => Hx.compareStrict(r.entry.expect, r.got, { examBefore: r.entry.exam_before }).map((d) => `${r.entry.id}:${d.part}`));
  const s30 = records.find((r) => r.entry.id === "s30");
  const wrong = s30 ? Hx.compareStrict(s30.entry.expect, { ...s30.got, kept: { ...s30.got.kept, questions: 49 } }, { examBefore: null }).map((d) => d.part) : null;
  return { n: kept.length, notReread, diffs, wrong };
}
await test("(review) a kept message (exam_missing / exam_unsettled) is re-read on the phone after the first exam tap; a wrong kept number is a disagreement", () => {
  const k = keptChecks(H, PERFECT);
  eq([k.n, k.notReread, k.diffs], [22, [], []]);
  eq(k.wrong, ["kept.questions"]);
  assert.equal(PERFECT.find((r) => r.entry.id === "s30").got.kept.questions, 50);
});

function settledChecks(Hx) {
  const e = byId("w3-cannot-do-11");
  const r = PERFECT.find((x) => x.entry.id === e.id);
  return { settled: r.got.settled, ask: r.got.ask, wrong: Hx.compareStrict(e.expect, { ...r.got, settled: null }, { examBefore: e.exam_before }).map((d) => d.part) };
}
await test("(review) R2 under the judge: a cannot-do / off-topic / stress ending settles the exam named; distress and personal settle none", () => {
  eq(settledChecks(H), { settled: "JEE Main", ask: null, wrong: ["exam"] });
  eq(H.expectedSettled({ ending: "stress", exam: "JEE Main" }, "SSC MTS"), "JEE Main");
  eq(H.expectedSettled({ ending: "off_topic", exam: null }, "SSC MTS"), "SSC MTS");
  eq(H.expectedSettled({ ending: "distress", exam: "JEE Main" }, "SSC MTS"), "SSC MTS");
  eq(H.expectedSettled({ ending: "personal", exam: "JEE Main" }, null), null);
  eq(H.expectedSettled({ ending: "unsupported:full_paper", exam: "other" }, null), null);
});

await test("(review) under an ending only what the app applies is compared (contract 10): ending, intent, codes, exam, ask", () => {
  const e = byId("s19");
  assert.ok(e.expect.ending?.startsWith("unsupported:") && e.expect.years.length, "s19: a cannot-do that also names years");
  const parts = (change) => H.compareStrict(e.expect, gotOf(e, change), { examBefore: e.exam_before }).map((d) => d.part);
  eq(parts({ years: [], topics: null, not_found: ["x"], questions: 3 }), [], "not applied, not compared");
  eq(parts({ unsupported: [] }), ["unsupported"]);
  eq(parts({ intent: "unclear" }), ["intent"]);
  eq(parts({ ask: "topics" }), ["ask"]);
  eq(parts({ settled: "JEE Main" }), ["exam"]);
  eq(parts({ ending: null }), ["ending"]);
});

/** Gemini's own reading of every sendable message (--all), with the perfect answer. */
async function ownAll(Hx, world) {
  const recs = [];
  for (const e of GOLDEN) recs.push({ ...(await Hx.walkOwn(world, e, { ai: perfectAi(Hx, world)(e) })), run: 1 });
  return { recs, o: Hx.summarizeOwn(world, recs, { runs: 1 }) };
}
const OWN = await ownAll(H, WORLD);
await test(`(review) --all with the perfect answer: ${ALL_CALLS} messages can be sent, Gemini's own reading right on all of them; fixed replies never sent`, () => {
  const { o, recs } = OWN;
  eq([o.messages, o.already_read_by_phone, o.never_sendable, o.readings, o.not_measured], [ALL_CALLS, ALL_CALLS - DEFAULT_CALLS, GOLDEN.length - ALL_CALLS, ALL_CALLS, 0]);
  eq(o.wrong, []);
  eq([o.accuracy.all.whole.num, o.accuracy.all.whole.den], [ALL_CALLS, ALL_CALLS]);
  const fixed = GOLDEN.filter((e) => /^w2-bare-reply-0[36]$/.test(e.id));
  eq(fixed.map((e) => recs.find((r) => r.entry.id === e.id).sendable), [false, false], "a fixed reply is settled by talk (13.29), never sent");
  // Every request the default mode sends is the very request --all sends for that message.
  for (const r of PERFECT.filter((x) => x.half.request)) eq(H.requestSha(r.half.checkedAll), H.requestSha(r.half.checked), r.entry.id);
});

await test("(review) the plan without --run shows the calls of both modes", async () => {
  const f = folders("GEMINI_API_KEY=made-up-plan-all\n");
  for (const [argv, todo] of [[[], 3 * DEFAULT_CALLS], [["--all"], 3 * ALL_CALLS]]) {
    const g = fakeGoogle(H, WORLD);
    eq([await H.main(argv, g.deps(f)), g.seen.length], [0, 0]);
    assert.ok(g.printed.includes(`Calls for 3 runs: the default mode (as a student meets it) ${3 * DEFAULT_CALLS}; --all (Gemini's own reading of all ${ALL_CALLS} messages that can be sent) ${3 * ALL_CALLS}.`), g.printed);
    assert.ok(g.printed.includes(`Calls still to make: ${todo} `), g.printed);
    assert.equal(g.printed.includes("This run: --all."), argv.includes("--all"));
  }
  assert.ok(!existsSync(f.outDir));
});

const ALL_IDS = ["s01", "s02", "s08", "s33", "w2-bare-reply-03"];
async function allModeChecks(Hx, world) {
  const argv = ["--run", "--ids", ALL_IDS.join(","), "--runs", "1", "--per-minute", "60"];
  const f1 = folders("GEMINI_API_KEY=made-up-all-1\n");
  const g1 = fakeGoogle(Hx, world);
  await Hx.main(argv, g1.deps(f1));
  const s1 = summaryOf(f1);
  const f2 = folders("GEMINI_API_KEY=made-up-all-2\n");
  const g2 = fakeGoogle(Hx, world);
  await Hx.main([...argv, "--all"], g2.deps(f2));
  // The same folder as the default run: --all asks only what the default run did not.
  const g3 = fakeGoogle(Hx, world);
  g3.clock.t = g1.clock.t + 3600_000;
  await Hx.main([...argv, "--all"], g3.deps(f1));
  return { g1, g2, g3, s1, s2: summaryOf(f2) };
}
const ALLR = await allModeChecks(H, WORLD);
await test("(review) --run --all: its own table and summary block; the student's measures are the same as without --all", () => {
  const { g1, g2, g3, s1, s2 } = ALLR;
  eq(g1.seen.map((s) => s.id), ["s08", "s33"]);
  eq(g2.seen.map((s) => s.id), ["s01", "s02", "s08", "s33"], "w2-bare-reply-03 (a fixed reply) is never sent");
  eq(g3.seen.map((s) => s.id), ["s01", "s02"], "the default run's answers are the same requests: reused");
  eq(s2.accuracy, s1.accuracy);
  eq([s2.readings, s2.calls], [s1.readings, s1.calls]);
  eq([s2.gemini_own_reading_all.messages, s2.gemini_own_reading_all.already_read_by_phone, s2.gemini_own_reading_all.never_sendable], [4, 2, 1]);
  assert.equal(s2.gemini_own_reading_all.accuracy.all.whole.value, 1);
  assert.equal(s1.gemini_own_reading_all, undefined);
  assert.ok(g2.printed.includes(H.OWN_TITLE) && !g1.printed.includes(H.OWN_TITLE));
});

await test("(review) the golden set's shape: the real set is clean; an unknown field, a misspelt part, a bad before key, a repeated id are refused", async () => {
  eq(H.goldenProblems(WORLD, GOLDEN), []);
  const bad = JSON.parse(JSON.stringify(GOLDEN));
  bad[0].expected_note = "x";
  bad[1].expect.questons = 5;
  bad[2].before = { qestions: 5 };
  bad[3].id = bad[4].id;
  const p = H.goldenProblems(WORLD, bad);
  for (const want of ['unknown field "expected_note"', 'unknown part "questons"', 'unknown key "qestions"', "the id is used twice"]) assert.ok(p.some((s) => s.includes(want)), want);
  const f = folders("GEMINI_API_KEY=made-up-golden\n");
  const g = fakeGoogle(H, WORLD);
  eq([await H.main(["--run", "--ids", "s08"], g.deps(f, { golden: bad })), g.seen.length, existsSync(f.outDir)], [1, 0, false]);
  assert.ok(g.printed.includes('unknown field "expected_note"'), g.printed);
});

async function emptySelection(Hx, world) {
  const g = fakeGoogle(Hx, world);
  const code = await Hx.main(["--run", "--ids", "s08", "--set", "held"], g.deps(folders("GEMINI_API_KEY=made-up-empty\n")));
  return { code, seen: g.seen.length, printed: g.printed };
}
await test("(review) options that select nothing: code 2, no call; --limit with --runs calls the first N once per run", async () => {
  const r = await emptySelection(H, WORLD);
  eq([r.code, r.seen], [2, 0]);
  assert.ok(r.printed.includes("select no message"));
  const f = folders("GEMINI_API_KEY=made-up-limit\n");
  const g = fakeGoogle(H, WORLD);
  eq(await H.main(["--run", "--ids", IDS.join(","), "--limit", "2", "--runs", "3", "--per-minute", "60"], g.deps(f)), 0);
  eq(g.seen.map((s) => s.id), ["s08", "s10", "s08", "s10", "s08", "s10"]);
  assert.ok(g.printed.includes("Selected 2 messages"));
});

/** A stored result line for id#1 as the script writes it, made through the real call on a perfect answer. */
async function storedLine(Hx, world, id, { v = Hx.RESULT_VERSION, at, stale = false } = {}) {
  const e = byId(id);
  const half = Hx.phoneHalf(world, e);
  const line = await perfectAi(Hx, world)(e)(half);
  const out = { v, id, run: 1, request_sha: Hx.requestSha(half.checked), at: new Date(at).toISOString(), key_name: "GEMINI_API_KEY", ...line };
  // An answer an older check refused: the stored reply is the same, only the old reading differs.
  if (stale) Object.assign(out, { parse: null, cls: "ai_failed" });
  return out;
}
async function resumeChecks(Hx, world) {
  const out = {};
  for (const [label, opts, ids] of [
    ["v1", { v: 1 }, ["s08"]],
    ["v2", {}, ["s08"]],
    ["pace", {}, ["s08", "s10"]],
    ["stale", { stale: true }, ["s33"]],
  ]) {
    const f = folders("GEMINI_API_KEY=made-up-resume\n");
    const g = fakeGoogle(Hx, world);
    const file = join(f.dir, "results.jsonl");
    mkdirSync(f.dir, { recursive: true });
    writeFileSync(file, JSON.stringify(await storedLine(Hx, world, ids[0], { ...opts, at: g.clock.t - 2000 })) + "\n");
    const code = await Hx.main(["--run", "--ids", ids.join(","), "--runs", "1", "--per-minute", "6", "--out", file], g.deps(f));
    out[label] = { code, seen: g.seen.map((s) => s.id), sleeps: g.sleeps, s: JSON.parse(readFileSync(file.replace(/\.jsonl$/, ".summary.json"), "utf8")) };
  }
  return out;
}
const RES = await resumeChecks(H, WORLD);
await test("(review) resume: a line of an older result version is asked again; this version's is reused", () => {
  eq([RES.v1.code, RES.v1.seen], [0, ["s08"]]);
  eq([RES.v2.code, RES.v2.seen], [0, []]);
  assert.equal(RES.v2.s.accuracy.all.whole.value, 1);
});
await test("(review) resume keeps the pace: the first new call waits for the last call in the file", () => {
  eq(RES.pace.seen, ["s10"]);
  eq(RES.pace.sleeps, [8000], "one call every 10 s; the stored one was 2 s ago");
});
await test("(review) a stored answer is read again by the function's checks as they are now (readLine)", async () => {
  eq([RES.stale.seen, RES.stale.s.accuracy.all.whole.value], [[], 1]);
  const e = byId("s33");
  const half = H.phoneHalf(WORLD, e);
  const line = await perfectAi(H, WORLD)(e)(half);
  const again = H.readLine(WORLD, { ...line, parse: null, cls: "ai_failed" }, half.checked);
  eq(again.parse, F.readReply(H.geminiBody(H.perfectForm(WORLD, e, half)), half.checked).parse);
  eq(again.cls, null);
  eq(H.readLine(WORLD, { status: 500, cls: "google_error" }, half.checked), { parse: null, repairs: 0, drops: 0, cls: "google_error" });
});

const ODD_KEY = 'AIza"made\\up/é+&=key';
await test("(review) the key is redacted also as JSON escapes it and as a URL encodes it", async () => {
  const red = H.makeRedactor([ODD_KEY]);
  for (const form of [ODD_KEY, JSON.stringify(ODD_KEY).slice(1, -1), encodeURIComponent(ODD_KEY)]) eq(red(`x ${form} y`), "x [key] y", form);
  const f = folders(`GEMINI_API_KEY=${ODD_KEY}\n`);
  const g = fakeGoogle(H, WORLD);
  const deps = g.deps(f, { now: () => {
    throw new Error(`clock broke near ${encodeURIComponent(ODD_KEY)} and ${JSON.stringify(ODD_KEY)}`);
  } });
  eq(await H.main(["--run", "--ids", "s08", "--runs", "1"], deps), 1);
  assert.ok(g.printed.includes("clock broke near [key] and \"[key]\""), g.printed);
});

await test("(review) the perfect answer keeps to the form's bounds (contract 5) and the outline sent: the function drops and repairs nothing", () => {
  eq([H.FORM_BOUNDS.lines, H.FORM_BOUNDS.years, H.FORM_BOUNDS.not_found, H.FORM_BOUNDS.choose_min, H.FORM_BOUNDS.choose_max], [F.ASK_PICKS_MAX, F.ASK_YEARS_MAX, F.ASK_NOT_FOUND_MAX, F.ASK_CHOOSE_MIN, F.ASK_CHOOSE_MAX]);
  const all = [...PERFECT.filter((r) => r.half.request).map((r) => ({ e: r.entry, half: r.half, line: r.line })), ...OWN.recs.filter((r) => r.sendable).map((r) => ({ e: r.entry, half: r.half, line: r.line }))];
  for (const { e, half, line } of all) {
    const form = H.perfectForm(WORLD, e, half);
    const lines = [...(form.topics?.lines ?? []), ...(form.topics?.except ?? []), ...(form.split ?? []), ...(form.choose?.lines ?? [])];
    for (const l of lines) assert.equal(half.sent.rows[l.line - 1]?.name, l.name, `${e.id}: line ${l.line}`);
    assert.ok((form.years?.length ?? 0) <= H.FORM_BOUNDS.years && (form.not_found?.length ?? 0) <= H.FORM_BOUNDS.not_found, e.id);
    eq([line.drops, line.repairs], [0, 0], e.id);
  }
});

// ═══ [10] mutations of the helper ═══════════════════════════════════════════
section("[10] mutations: each weakened copy of the helper fails a check above");

const HELPER_SOURCE = readFileSync(HELPER_FILE, "utf8").replace(/\r\n/g, "\n");
async function mutant(changes) {
  let text = HELPER_SOURCE;
  for (const [find, replace] of changes) {
    assert.ok(text.includes(find), `mutation target missing: ${find}`);
    text = text.split(find).join(replace);
  }
  return import(`data:text/javascript;base64,${Buffer.from(text).toString("base64")}`);
}
const MUTANTS = [
  {
    name: "weaken the strict comparison (topics always equal)",
    changes: [['D("topics", topicsOk, got.topics, x.topics);', 'D("topics", true, got.topics, x.topics);']],
    bites: async (Hm, w) => {
      const { p, want } = await wrongTopicMoves(Hm, w);
      return JSON.stringify(p) !== JSON.stringify(want);
    },
  },
  {
    name: "drop the numbers measure's denominator rule (no expected ending)",
    changes: [["    if (x.ending === null) {\n      nDen++;", "    if (true) {\n      nDen++;"]],
    bites: async (Hm, w) => Hm.summarize(w, (await runAll(Hm, w, GOLDEN, perfectAi(Hm, w)))).accuracy.all.numbers.den !== GOLDEN.filter((e) => e.expect.ending === null).length,
  },
  {
    name: "skip the function's checkRequest",
    changes: [["const checked = request ? F.checkRequest(clone(request)) : null;", "const checked = request ? clone(request) : null;"]],
    bites: async (Hm) => {
      const target = PERFECT.find((r) => r.entry.id === "s33").half.request.message;
      const Fstub = { ...F, checkRequest: (b) => (b?.message === target ? null : F.checkRequest(b)) };
      const w = Hm.makeWorld({ M, F: Fstub, root: ROOT });
      const log = [];
      const records = await runAll(Hm, w, GOLDEN.filter((e) => ["s33", "s08"].includes(e.id)), perfectAi(Hm, w, { log }));
      const s = Hm.summarize(w, records, { runs: 1 });
      return !(JSON.stringify(log) === JSON.stringify(["s08"]) && JSON.stringify(s.failures) === JSON.stringify({ bad_request: 1 }));
    },
  },
  {
    name: "send the raw text instead of the tidied text",
    changes: [["message: tidied.text });", "message: entry.text });"]],
    bites: async (Hm, w) => requestsAreTidied(Hm, w).bad.length > 0,
  },
  {
    name: "move to another key after a refusal",
    changes: [
      ["const value = keys.get(key.name);", "let value = keys.get(key.name);"],
      [
        "        stopped = { call: k, id: t.entry.id, run: t.run, status: record.status, cls: record.cls };\n        break;",
        "        const other = [...keys.keys()].find((n) => n !== key.name && keyNames(F).includes(n));\n        if (other) { value = keys.get(other); continue; }\n        break;",
      ],
    ],
    bites: async (Hm, w) => {
      const r = await refusalChecks(Hm, w);
      return !(r.first.length === 4 && r.first.every((s) => s.key === "made-up-key-one"));
    },
  },
  {
    name: "take a refused line for an answer when continuing",
    changes: [["Number.isInteger(r.run) && !r.refused)", "Number.isInteger(r.run))"]],
    bites: async (Hm, w) => {
      const r = await refusalChecks(Hm, w);
      return r.second[0]?.id !== "j06";
    },
  },
  {
    name: "(review) read the kept message from the screen's view (it keeps the old one) instead of the tap's own",
    changes: [["const text = tapped.raw.reread;", "const text = tapped.view.reread;"]],
    bites: async (Hm, w) => {
      const k = keptChecks(Hm, await runAll(Hm, w, GOLDEN.filter((e) => KEPT_IDS.includes(e.id)), perfectAi(Hm, w)));
      return k.notReread.length > 0 || k.diffs.length > 0;
    },
  },
  {
    name: "(review) drop the kept parts from the comparison",
    changes: [["for (const p of KEPT_PARTS) {", "for (const p of []) {"]],
    bites: async (Hm) => JSON.stringify(keptChecks(Hm, PERFECT).wrong) !== JSON.stringify(["kept.questions"]),
  },
  {
    name: "(review) do not hold the settled exam under an ending",
    changes: [['D("exam", got.settled === want, got.settled, want);', 'D("exam", true, got.settled, want);']],
    bites: async (Hm) => JSON.stringify(settledChecks(Hm).wrong) !== JSON.stringify(["exam"]),
  },
  {
    name: "(review) compare every part under an ending",
    changes: [['    if (!own) D("ask", got.ask === x.ask, got.ask, x.ask);\n    return diffs;\n  }', '    if (!own) D("ask", got.ask === x.ask, got.ask, x.ask);\n  }']],
    bites: async (Hm) => PERFECT.some((r) => Hm.compareStrict(r.entry.expect, r.got, { examBefore: r.entry.exam_before }).length > 0),
  },
  {
    name: "(review) send fixed replies in --all",
    changes: [["const sendable = !reading.ending && !reading.reply && exam ?", "const sendable = !reading.ending && exam ?"]],
    bites: async (Hm, w) => {
      const { o } = await ownAll(Hm, w);
      return o.messages !== ALL_CALLS || o.wrong.length > 0;
    },
  },
  {
    name: "(review) mix Gemini's own readings into the student's measures",
    changes: [["const summary = summarize(world, records, { runs: opts.runs, stopped });", "const summary = summarize(world, opts.all ? [...records, ...own.filter((r) => r.sendable)] : records, { runs: opts.runs, stopped });"]],
    bites: async (Hm, w) => {
      const r = await allModeChecks(Hm, w);
      return JSON.stringify(r.s2.accuracy) !== JSON.stringify(r.s1.accuracy) || r.s2.readings !== r.s1.readings;
    },
  },
  {
    name: "(review) let an unknown golden field through",
    changes: [["for (const k of Object.keys(e)) if (!ENTRY_KEYS.includes(k)) out.push(`${at}: unknown field \"${k}\"`);", ""]],
    bites: async (Hm, w) => {
      const bad = JSON.parse(JSON.stringify(GOLDEN));
      bad[0].expected_note = "x";
      const g = fakeGoogle(Hm, w);
      return (await Hm.main(["--ids", "s08"], g.deps(folders(null), { golden: bad }))) !== 1;
    },
  },
  {
    name: "(review) go on with an empty selection",
    changes: [["if (!entries.length) {", "if (false) {"]],
    bites: async (Hm, w) => (await emptySelection(Hm, w)).code !== 2,
  },
  {
    name: "(review) reuse a line of an older result version",
    changes: [["r && r.v === RESULT_VERSION && typeof r.id", "r && typeof r.id"]],
    bites: async (Hm, w) => (await resumeChecks(Hm, w)).v1.seen.length !== 1,
  },
  {
    name: "(review) forget the last call's time on resume",
    changes: [["let last = lastCallAt(resultText);", "let last = null;"]],
    bites: async (Hm, w) => JSON.stringify((await resumeChecks(Hm, w)).pace.sleeps) !== "[8000]",
  },
  {
    name: "(review) take a stored reading as it was stored",
    changes: [["? { ...have, ...readLine(world, have, request) } : null", "? have : null"]],
    bites: async (Hm, w) => (await resumeChecks(Hm, w)).stale.s.accuracy.all.whole.value !== 1,
  },
  {
    name: "(review) redact only the key as written",
    changes: [["const list = [...new Set(raw.flatMap((s) => [s, JSON.stringify(s).slice(1, -1), encodeURIComponent(s)]))].sort(", "const list = [...raw].sort("]],
    bites: async (Hm) => Hm.makeRedactor([ODD_KEY])(encodeURIComponent(ODD_KEY)) !== "[key]",
  },
];

await test("the unmutated helper passes every one of these checks", async () => {
  for (const m of MUTANTS) assert.equal(await m.bites(H, WORLD), false, m.name);
});
for (const m of MUTANTS) {
  await test(`mutant: ${m.name}`, async () => {
    const Hm = await mutant(m.changes);
    const w = Hm.makeWorld({ M, F, root: ROOT });
    assert.equal(await m.bites(Hm, w), true, "a check must notice");
  });
}

try {
  rmSync(TMP, { recursive: true, force: true });
} catch {
  // a temp folder left behind harms nothing
}
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
