/**
 * TOPIC TAGGER — KEYS, MODELS AND THE REQUEST LADDER
 *
 * Run with: node src/__tests__/topic-tagger-models.test.mjs
 *
 * No Gemini key exists on the machine this was written on, so nothing below
 * the prompt could be tried against the real thing. What the importer's
 * history says WILL happen is therefore scripted here, refusal by refusal,
 * against the real keys.ts and models.ts:
 *
 *   • a model that exists on one key and answers 404 on the other three;
 *   • a model that stalls (408) or is busy (503) for an hour;
 *   • a quota that is per minute on one key and per day on the next;
 *   • an optional request field (thinkingConfig, responseSchema,
 *     responseMimeType, a file URI) that is refused with a 400.
 *
 * Each of those must move ONE logical call to the next key, the next model or
 * the next request shape — and leave a record (a rest row, a model note) so
 * the next run does not rediscover it. None of them may reach the question:
 * a refusal is never the question's fault.
 *
 * The last section puts ai-pdf-import's real gemini() in the loop (a stubbed
 * Deno.env and a fake fetch), so the wiring to the transport is exercised
 * too: one key per request, and Google's own error body parsed into a rest.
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

const TMP = mkdtempSync(join(tmpdir(), "topic-tagger-models-"));
process.on("exit", () => rmSync(TMP, { recursive: true, force: true }));
const OUT = join(TMP, "tagger.mjs");
// One bundle for both modules, so a ring made by keys.ts is the same kind of
// object models.ts expects — exactly as inside the deployed function.
await build({
  stdin: { contents: 'export * from "./keys.ts"; export * from "./models.ts";', resolveDir: FN_DIR, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "neutral",
  outfile: OUT,
  logLevel: "error",
});
const T = await import(pathToFileURL(OUT).href);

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
  if (!String(text).includes(needle)) throw new Error(msg ?? `missing ${JSON.stringify(needle)} in ${JSON.stringify(String(text).slice(0, 200))}`);
};

// ─── Fakes ───────────────────────────────────────────────────────────────────
const T0 = Date.UTC(2026, 10, 29, 12, 0, 0);
const MIN = 60_000;
const HOUR = 60 * MIN;
const iso = (ms) => new Date(ms).toISOString();

function fakeClock(start = T0) {
  let t = start;
  return { now: () => t, advance: (ms) => (t += ms) };
}

/** A generateContent reply carrying `payload` as its text. */
const reply = (payload, extra = {}) => ({
  candidates: [{ content: { parts: [{ text: typeof payload === "string" ? payload : JSON.stringify(payload) }] }, finishReason: "STOP" }],
  usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30 },
  ...extra,
});
const OK = { reply: { items: [{ q: 1, t: 1 }] } };
const refuse = (status, message = "", more = {}) => ({ status, message, ...more });

/**
 * A transport that answers from a script: an array consumed in order, or a
 * function of the call. Every call is recorded; each costs `cost` ms of the
 * fake clock.
 */
function scripted(script, { slots = ["primary"], clock = null, cost = 1000 } = {}) {
  const calls = [];
  return {
    calls,
    configuredSlots: () => slots.slice(),
    async call(path, init, slot, timeoutMs) {
      const call = {
        n: calls.length + 1,
        path,
        method: init.method ?? "GET",
        model: /\/models\/([^:/?]+):/.exec(path)?.[1] ?? null,
        slot,
        timeoutMs,
        body: init.body,
      };
      calls.push(call);
      const step = typeof script === "function" ? await script(call) : script.shift();
      if (clock) clock.advance(step?.cost ?? cost);
      if (step === undefined) throw new Error(`unscripted Gemini call #${call.n} (${call.model} on ${slot})`);
      if (step.throw) throw new Error(step.throw);
      if (step.status && step.status !== 200) {
        return { ok: false, slot, tried: 1, error: { status: step.status, message: step.message ?? "", reason: step.reason ?? "", retryAfterMs: step.retryAfterMs, quotaId: step.quotaId } };
      }
      const text = step.raw !== undefined ? step.raw : JSON.stringify(step.json ?? reply(step.reply ?? { items: [] }));
      return { ok: true, res: new Response(text, { status: 200 }), slot, tried: 1 };
    },
  };
}

function fakeStore() {
  const store = {
    rests: [],
    clears: [],
    restKey: async (slot, seconds, reason) => void store.rests.push({ slot, seconds, reason }),
    clearKey: async (slot) => void store.clears.push(slot),
  };
  return store;
}

const CHAIN = ["gemini-2.5-flash-lite", "gemini-3.5-flash", "gemini-2.5-flash"];
const REQUEST = { prompt: "classify these", schema: { type: "OBJECT" } };

function setup({ script = [], slots = ["primary", "fallback"], chain = CHAIN, notes = {}, resting = [], maxCalls = 50, callTimeoutMs = 40_000, cost = 1000, fetchImage, seed = 0 } = {}) {
  const clock = fakeClock();
  const store = fakeStore();
  const transport = scripted(script, { slots, clock, cost });
  const logs = [];
  const ring = T.createKeyRing({ configured: slots, resting, now: clock.now, store, seed, log: (l) => logs.push(l) });
  const caller = T.createCaller({ transport, ring, chain, notes, now: clock.now, maxCalls: () => maxCalls, callTimeoutMs, fetchImage, log: (l) => logs.push(l) });
  return { clock, store, transport, ring, caller, notes, logs, hops: () => transport.calls.map((c) => `${c.model}@${c.slot}`) };
}

console.log("\nTOPIC TAGGER — KEYS, MODELS AND THE REQUEST LADDER\n");

// ─────────────────────────────────────────────────────────────────────────────
console.log("1. The model chain: discovered, never assumed");

const LISTING = [
  ["gemini-2.5-flash"], ["gemini-2.5-flash-lite"], ["gemini-2.0-flash"], ["gemini-2.0-flash-001"], ["gemini-2.0-flash-lite"],
  ["gemini-3.5-flash"], ["gemini-3-flash-preview"], ["gemini-2.5-flash-preview-09-2025"], ["gemini-2.5-flash-lite-preview-06-17"],
  ["gemini-2.5-flash-image"], ["gemini-2.5-flash-preview-tts"], ["gemini-2.5-flash-native-audio-latest"], ["gemini-2.0-flash-live-001"],
  ["gemini-2.0-flash-exp"], ["gemini-2.0-flash-thinking-exp"], ["gemini-embedding-001", ["embedContent"]], ["gemini-2.5-pro"],
  ["gemini-flash-latest"], ["gemini-3.8-flash", ["countTokens"]], ["text-bison-001"], ["gemini-2.5-flash"],
].map(([id, methods]) => ({ name: `models/${id}`, supportedGenerationMethods: methods ?? ["generateContent", "countTokens"] }));

await test("only gemini-<version>-flash[-lite][-preview…] that can generateContent is a candidate", () => {
  eq(T.parseModel("models/gemini-2.5-flash-lite"), { major: 2, minor: 5, lite: true, preview: false });
  eq(T.parseModel("gemini-3-flash-preview"), { major: 3, minor: 0, lite: false, preview: true });
  eq(T.parseModel("gemini-2.5-flash-lite-preview-06-17"), { major: 2, minor: 5, lite: true, preview: true });
  for (const no of ["gemini-2.5-pro", "gemini-2.0-flash-001", "gemini-flash-latest", "gemini-2.5-flash-image", "gemini-2.5-flash-preview-tts",
    "gemini-2.5-flash-native-audio-latest", "gemini-2.0-flash-live-001", "gemini-2.0-flash-exp", "gemini-2.0-flash-thinking-exp", "gemini-embedding-001", "text-bison-001", ""]) {
    eq(T.parseModel(no), null, no);
  }
});

await test("ranking: stable lite newest first, then stable flash newest first, then previews — capped at six", () => {
  eq(T.rankModels(LISTING), ["gemini-2.5-flash-lite", "gemini-2.0-flash-lite", "gemini-3.5-flash", "gemini-2.5-flash", "gemini-2.0-flash", "gemini-3-flash-preview"]);
  eq(T.rankModels(LISTING.filter((m) => /preview/.test(m.name))), ["gemini-3-flash-preview", "gemini-2.5-flash-lite-preview-06-17", "gemini-2.5-flash-preview-09-2025"]);
  eq(T.rankModels(LISTING.filter((m) => m.name.includes("3.8"))), [], "a model that cannot generateContent is not in the chain");
  eq(T.rankModels(null), []);
  eq(T.rankModels([{ name: 7 }, null, "x"]), []);
  eq(T.CHAIN_CAP, 6);
});

await test("TOPIC_TAGGER_MODEL_CHAIN is a comma list; rubbish in it is dropped, not sent to Google", () => {
  eq(T.chainFromEnv(" gemini-2.5-flash-lite , models/gemini-3.5-flash,, bad name!, gemini-2.5-flash-lite"), ["gemini-2.5-flash-lite", "gemini-3.5-flash"]);
  eq(T.chainFromEnv(""), null);
  eq(T.chainFromEnv(undefined), null);
  eq(T.chainFromEnv(" , "), null);
});

await test("a persisted chain is trusted for a day; a static fallback only for an hour", () => {
  const stored = (age, source) => ({ models: ["gemini-2.5-flash-lite", "gemini-3.5-flash"], discovered_at: iso(T0 - age), source });
  eq(T.storedChain(stored(23 * HOUR, "discovered"), T0), ["gemini-2.5-flash-lite", "gemini-3.5-flash"]);
  eq(T.storedChain(stored(25 * HOUR, "discovered"), T0), null, "older than 24 h: ask again");
  eq(T.storedChain(stored(30 * MIN, "static"), T0), ["gemini-2.5-flash-lite", "gemini-3.5-flash"]);
  eq(T.storedChain(stored(2 * HOUR, "static"), T0), null, "the fallback list is retried sooner");
  eq(T.storedChain(stored(23 * HOUR), T0), ["gemini-2.5-flash-lite", "gemini-3.5-flash"], "no source recorded reads as discovered");
  for (const bad of [null, undefined, "x", {}, { models: [] }, { models: ["a"] }, { models: ["a"], discovered_at: "soon" }, { models: "a", discovered_at: iso(T0) }, stored(-HOUR, "discovered")]) {
    eq(T.storedChain(bad, T0), null, JSON.stringify(bad));
  }
});

await test("the static chain is five names, lite first — a fallback, not a choice", () => {
  eq(T.STATIC_CHAIN, ["gemini-2.5-flash-lite", "gemini-3.5-flash", "gemini-2.5-flash", "gemini-3.8-flash", "gemini-3-flash-preview"]);
});

await test("discovery asks a key for its model list and walks to the next key when one refuses", async () => {
  const clock = fakeClock();
  const transport = scripted([refuse(403, "suspended"), { json: { models: LISTING } }], { slots: ["primary", "fallback"], clock });
  const found = await T.discoverChain(transport, ["primary", "fallback"], { now: clock.now, budgetMs: 12_000 });
  eq(found.models?.slice(0, 2), ["gemini-2.5-flash-lite", "gemini-2.0-flash-lite"]);
  eq(transport.calls.map((c) => [c.method, c.path, c.slot]), [["GET", "/models?pageSize=1000", "primary"], ["GET", "/models?pageSize=1000", "fallback"]]);
  ok(transport.calls.every((c) => c.timeoutMs <= 6_000), "a model list is not worth more than a few seconds per key");
});

await test("discovery that fails says why and never throws", async () => {
  const clock = fakeClock();
  const none = await T.discoverChain(scripted([{ json: { models: [{ name: "models/gemini-2.5-pro", supportedGenerationMethods: ["generateContent"] }] } }], { clock }), ["primary"], { now: clock.now, budgetMs: 12_000 });
  has(none.error, "no usable Flash model");
  const down = await T.discoverChain(scripted([refuse(503, "unavailable"), { throw: "socket hang up" }], { clock }), ["primary", "fallback"], { now: clock.now, budgetMs: 12_000 });
  has(down.error, "socket hang up");
  const slow = scripted([refuse(408, "timeout", { cost: 11_000 }), { json: { models: LISTING } }], { clock });
  const late = await T.discoverChain(slow, ["primary", "fallback"], { now: clock.now, budgetMs: 12_000 });
  ok(late.error && slow.calls.length === 1, "a second key is not asked when the discovery budget is spent");
  eq((await T.discoverChain(scripted([]), [], { now: clock.now, budgetMs: 12_000 })).error, "no usable key");
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n2. The request: a ladder of shapes, nothing optional is load-bearing");

await test("rung 0 is JSON mode + schema + thinking off (a budget for 2.x, a level for 3.x)", () => {
  const schema = { type: "OBJECT" };
  const body = T.buildBody("gemini-2.5-flash-lite", 0, "the prompt", schema);
  eq(body, {
    contents: [{ parts: [{ text: "the prompt" }] }],
    generationConfig: { temperature: 0, maxOutputTokens: 4096, responseMimeType: "application/json", responseSchema: schema, thinkingConfig: { thinkingBudget: 0 } },
  });
  eq(T.buildBody("gemini-3.5-flash", 0, "p", schema).generationConfig, { maxOutputTokens: 8192, responseMimeType: "application/json", responseSchema: schema, thinkingConfig: { thinkingLevel: "low" } },
    "Gemini 3 keeps its default temperature (lower can loop) and gets room for its thinking tokens");
  eq(T.buildBody("gemini-3-flash-preview", 0, "p", schema).generationConfig.thinkingConfig, { thinkingLevel: "low" });
  eq(T.buildBody("gemini-2.0-flash", 0, "p", schema).generationConfig.thinkingConfig, { thinkingBudget: 0 });
  eq(T.thinkingConfigFor("some-future-model"), { thinkingLevel: "low" });
});

await test("each rung drops exactly one field: thinkingConfig, then responseSchema, then responseMimeType", () => {
  const keys = (rung) => Object.keys(T.buildBody("gemini-2.5-flash", rung, "p", { type: "OBJECT" }).generationConfig);
  eq(keys(0), ["temperature", "maxOutputTokens", "responseMimeType", "responseSchema", "thinkingConfig"]);
  eq(keys(1), ["temperature", "maxOutputTokens", "responseMimeType", "responseSchema"]);
  eq(keys(2), ["temperature", "maxOutputTokens", "responseMimeType"]);
  eq(keys(3), ["temperature", "maxOutputTokens"]);
  eq(T.LAST_RUNG, 3);
  const parts = T.buildBody("gemini-2.5-flash", 3, "p", null, [{ text: "Image 1:" }, { file_data: { mime_type: "image/png", file_uri: "https://x/y.png" } }]).contents[0].parts;
  eq(parts.length, 3, "image parts follow the prompt on every rung");
});

await test("a declined reply is told apart from a failed request, and thought parts are not the answer", () => {
  eq(T.blockedReason({ promptFeedback: { blockReason: "SAFETY" } }), "Gemini declined the request (SAFETY)");
  eq(T.blockedReason({ candidates: [{ finishReason: "RECITATION", content: { parts: [{ text: "{" }] } }] }), "Gemini declined to answer (RECITATION)");
  eq(T.blockedReason({ candidates: [{ finishReason: "PROHIBITED_CONTENT" }] }), "Gemini declined to answer (PROHIBITED_CONTENT)");
  for (const fine of [reply({ items: [] }), { candidates: [{ finishReason: "MAX_TOKENS" }] }, { promptFeedback: { blockReason: "BLOCK_REASON_UNSPECIFIED" } }, {}, null]) {
    eq(T.blockedReason(fine), null);
  }
  eq(T.replyText({ candidates: [{ content: { parts: [{ text: "thinking…", thought: true }, { text: '{"items":' }, { text: "[]}" }, { inlineData: {} }] } }] }), '{"items":[]}');
  eq(T.replyText({}), "");
  eq(T.replyText({ candidates: [{ finishReason: "STOP" }] }), "");
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n3. Keys: round-robin, and a refusal is remembered in the database");

await test("how long a refusal rests a key", () => {
  const e = (status, more = {}) => ({ status, message: "", reason: "", ...more });
  eq(T.restMsFor(e(429)), 60_000, "no retry delay given: a minute");
  eq(T.restMsFor(e(429, { retryAfterMs: 32_000 })), 60_000, "never under a minute");
  eq(T.restMsFor(e(429, { retryAfterMs: 5 * MIN })), 5 * MIN);
  eq(T.restMsFor(e(429, { retryAfterMs: 40 * MIN })), 15 * MIN, "never over fifteen");
  eq(T.restMsFor(e(429, { retryAfterMs: 32_000, quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" })), 4 * HOUR, "a daily quota is not back in a minute");
  eq(T.restMsFor(e(429, { quotaId: "PerDay (from message)" })), 4 * HOUR);
  eq(T.restMsFor(e(403)), 30 * MIN);
  eq(T.restMsFor(e(401)), 30 * MIN);
  eq(T.restMsFor(e(400, { reason: "API_KEY_INVALID" })), 30 * MIN);
  eq(T.restMsFor(e(400, { message: "API key not valid. Please pass a valid API key." })), 30 * MIN);
  for (const status of [400, 404, 408, 500, 502, 503, 504]) eq(T.restMsFor(e(status)), null, `${status} is not about the key`);
});

await test("each logical call opens one key further along; resting keys are skipped", async () => {
  const { ring, clock } = setup({ slots: ["primary", "fallback", "fallback2"], resting: [{ slot: "fallback", until: iso(T0 + 90_000), reason: "429" }, { slot: "fallback3", until: iso(T0 + HOUR) }] });
  const seen = [];
  for (let i = 0; i < 4; i++) {
    seen.push(ring.pick());
    ring.advance();
  }
  eq(seen, ["primary", "fallback2", "fallback2", "primary"], "positions run over the configured chain; a resting key hands its turn on");
  eq(ring.usable(), ["primary", "fallback2"]);
  eq(ring.earliestRestEnd(), T0 + 90_000, "a rest row for a slot with no key is ignored");
  eq(ring.pick((slot) => slot !== "primary" && slot !== "fallback2"), null);
  clock.advance(91_000);
  eq(ring.usable(), ["primary", "fallback", "fallback2"], "a rest that has run out puts the key back");
  eq(ring.earliestRestEnd(), null);
});

await test("the starting key follows the seed, so runs do not all open on 'primary'", () => {
  const first = (seed) => setup({ slots: ["primary", "fallback", "fallback2"], seed }).ring.pick();
  eq([0, 1, 2, 3].map(first), ["primary", "fallback", "fallback2", "primary"]);
});

await test("a rest is written to the database; a success clears only a key that had a row", async () => {
  const { ring, store, clock } = setup({ slots: ["primary", "fallback"], resting: [{ slot: "fallback", until: iso(T0 + 30_000), reason: "old" }] });
  await ring.rest("primary", 90_500, "429 RESOURCE_EXHAUSTED");
  eq(store.rests, [{ slot: "primary", seconds: 91, reason: "429 RESOURCE_EXHAUSTED" }]);
  eq(ring.usable(), []);
  eq(ring.earliestRestEnd(), T0 + 30_000);
  clock.advance(31_000);
  eq(ring.usable(), ["fallback"]);
  await ring.answered("fallback");
  await ring.answered("fallback");
  eq(store.clears, ["fallback"], "cleared once");
  clock.advance(2 * MIN);
  await ring.answered("primary");
  eq(store.clears, ["fallback", "primary"], "a key rested in this run has a row too");
  const fresh = setup({ slots: ["primary"] });
  await fresh.ring.answered("primary");
  eq(fresh.store.clears, [], "no row, nothing to clear — no database call per success");
});

await test("a reply to a request that left before the rest began does not lift the rest", async () => {
  // Calls run in parallel: one gets the 429 while another, already on its way
  // to the same key, still lands. That late success used to clear the fresh
  // rest row, and the very next call went straight back to the refused key.
  const { ring, store, clock } = setup({ slots: ["primary", "fallback"] });
  await ring.rest("primary", 90_000, "429 RESOURCE_EXHAUSTED");
  await ring.answered("primary");
  eq(store.clears, [], "the row stays");
  eq(ring.usable(), ["fallback"], "and the key stays out of the rotation");
  clock.advance(91_000);
  await ring.answered("primary");
  eq(store.clears, ["primary"], "once the rest has run out, an answer clears the stale row");
});

await test("a database that cannot record a rest does not cost the run its work", async () => {
  const { ring, logs } = setup({ slots: ["primary", "fallback"] });
  const broken = T.createKeyRing({ configured: ["primary", "fallback"], resting: [], now: () => T0, store: { restKey: async () => { throw new Error("db down"); }, clearKey: async () => { throw new Error("db down"); } }, log: (l) => logs.push(l) });
  await broken.rest("primary", 60_000, "429");
  eq(broken.usable(), ["fallback"], "the rest still holds for this run");
  await broken.answered("primary");
  ok(logs.some((l) => l.includes("db down")), "the failure is logged");
  ok(ring);
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n4. One logical call: what each refusal does");

await test("the plain case: one request, rung 0, the first model, the whole call deadline", async () => {
  const s = setup({ script: [{ reply: { items: [{ q: 1, t: 3 }] } }] });
  const out = await s.caller.call(REQUEST);
  eq([out.ok, out.text, out.model, out.finish], [true, '{"items":[{"q":1,"t":3}]}', "gemini-2.5-flash-lite", "STOP"]);
  eq(out.usage, { promptTokenCount: 120, candidatesTokenCount: 30 });
  eq(out.missing, []);
  const [call] = s.transport.calls;
  eq([call.method, call.path, call.timeoutMs], ["POST", "/models/gemini-2.5-flash-lite:generateContent", 40_000]);
  eq(call.body, T.buildBody("gemini-2.5-flash-lite", 0, REQUEST.prompt, REQUEST.schema));
  eq(s.caller.stats, { calls: 1, ok: 1, blocked: 0, infra: 0, lastInfra: "", byModel: { "gemini-2.5-flash-lite": 1 } });
  eq(s.caller.notesChanged(), false);
  eq(s.store.rests.length + s.store.clears.length, 0);
});

await test("429 with a retry delay: rest that key (clamped), next key, SAME model", async () => {
  const s = setup({ script: [refuse(429, "You exceeded your current quota.", { reason: "RESOURCE_EXHAUSTED", retryAfterMs: 32_000, quotaId: "GenerateRequestsPerMinutePerProject-FreeTier" }), OK] });
  const out = await s.caller.call(REQUEST);
  eq(out.ok, true);
  eq(s.hops(), ["gemini-2.5-flash-lite@fallback", "gemini-2.5-flash-lite@primary"], "seed 0, first call advanced to position 1");
  eq(s.store.rests.map((r) => [r.slot, r.seconds]), [["fallback", 60]]);
  has(s.store.rests[0].reason, "429 RESOURCE_EXHAUSTED (GenerateRequestsPerMinutePerProject-FreeTier) on gemini-2.5-flash-lite");
  eq(s.ring.usable(), ["primary"]);
  eq(s.caller.notesChanged(), false, "a project-wide quota is the key's business, not the model's");
  eq(s.caller.stats.calls, 2, "both requests count as Gemini calls");
});

await test("429 on a PER-MODEL quota rests only that model on that key: the other models keep the key", async () => {
  const s = setup({
    script: [
      refuse(429, "quota", { reason: "RESOURCE_EXHAUSTED", quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }),
      refuse(429, "quota", { reason: "RESOURCE_EXHAUSTED", quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }),
      OK,
    ],
  });
  const out = await s.caller.call(REQUEST);
  eq([out.ok, out.model], [true, "gemini-3.5-flash"], "the next model answers on the same keys");
  eq(s.hops(), ["gemini-2.5-flash-lite@fallback", "gemini-2.5-flash-lite@primary", "gemini-3.5-flash@fallback"]);
  eq(s.store.rests, [], "no key is rested");
  eq(s.ring.usable(), ["primary", "fallback"]);
  eq(s.notes["gemini-2.5-flash-lite"].rest, { fallback: iso(T0 + 1000 + 4 * HOUR), primary: iso(T0 + 2000 + 4 * HOUR) }, "the pairs, for four hours");
  eq(s.caller.notesChanged(), true, "remembered across runs");
  eq(Object.keys(T.tidyNotes(s.notes, CHAIN, s.clock.now())["gemini-2.5-flash-lite"]), ["rest"], "and kept when the notes are written back");
  // The next call does not ask the exhausted model again.
  s.transport.calls.length = 0;
  const again = setup({ notes: s.notes, script: [OK] });
  again.clock.advance(s.clock.now() - again.clock.now());
  eq((await again.caller.call(REQUEST)).model, "gemini-3.5-flash");
  eq(again.transport.calls.length, 1, "no request is spent on the resting pairs");
  // Every model out on every key: the call ends without a request and says why.
  const none = setup({ chain: ["gemini-2.5-flash-lite"], notes: s.notes, script: [] });
  none.clock.advance(s.clock.now() - none.clock.now());
  const out2 = await none.caller.call(REQUEST);
  eq([out2.ok, out2.kind, out2.hops], [false, "infra", 0]);
  has(out2.error, "every model is out on every usable key");
});

await test("429 without a delay rests a minute; a long delay is capped; a DAILY quota rests four hours", async () => {
  const one = setup({ script: [refuse(429), OK] });
  await one.caller.call(REQUEST);
  eq(one.store.rests[0].seconds, 60);
  const long = setup({ script: [refuse(429, "", { retryAfterMs: 40 * MIN }), OK] });
  await long.caller.call(REQUEST);
  eq(long.store.rests[0].seconds, 900);
  const daily = setup({ script: [refuse(429, "quota", { retryAfterMs: 20_000, quotaId: "GenerateRequestsPerDayPerProject-FreeTier" }), OK] });
  await daily.caller.call(REQUEST);
  eq(daily.store.rests[0].seconds, 14_400);
});

await test("403 and an invalid key rest thirty minutes and move on", async () => {
  const s = setup({ slots: ["primary", "fallback", "fallback2"], script: [refuse(403, "The caller does not have permission"), refuse(400, "API key not valid. Please pass a valid API key.", { reason: "API_KEY_INVALID" }), OK] });
  const out = await s.caller.call(REQUEST);
  eq(out.ok, true);
  eq(s.store.rests.map((r) => [r.slot, r.seconds]), [["fallback", 1800], ["fallback2", 1800]]);
  eq(s.transport.calls.map((c) => c.model), Array(3).fill("gemini-2.5-flash-lite"), "an invalid key is not a refused request shape: same model, same rung");
  eq(s.notes, {}, "no rung was given up for a key's problem");
});

await test("when the last usable key refuses, the call ends as infra and says the keys are resting", async () => {
  const s = setup({ slots: ["primary"], script: [refuse(429, "quota")] });
  const out = await s.caller.call(REQUEST);
  eq([out.ok, out.kind, out.hops], [false, "infra", 1]);
  has(out.error, "all Gemini keys are resting");
  has(out.error, "429", "Gemini's own words are kept");
  eq(s.caller.stats.infra, 1);
  const next = await s.caller.call(REQUEST);
  eq([next.kind, next.hops], ["infra", 0], "nothing is sent while no key is usable");
  eq(s.transport.calls.length, 1);
});

await test("404 on one key: the next key has the model, only the pair is recorded, the pair is remembered", async () => {
  const s = setup({ script: [refuse(404, "models/gemini-2.5-flash-lite is not found"), OK, OK, OK] });
  eq((await s.caller.call(REQUEST)).ok, true);
  eq(s.hops(), ["gemini-2.5-flash-lite@fallback", "gemini-2.5-flash-lite@primary"]);
  eq(s.notes, { "gemini-2.5-flash-lite": { rest: { fallback: iso(T0 + 1000 + 6 * HOUR) } } },
    "one key's 404 says nothing about the model, only about that pair (so later runs do not pay to ask again)");
  eq(s.store.rests, [], "and nothing about the key");
  await s.caller.call(REQUEST);
  await s.caller.call(REQUEST);
  eq(s.hops().slice(2), ["gemini-2.5-flash-lite@primary", "gemini-2.5-flash-lite@primary"], "the key that said 404 is not asked for this model again in this run");
});

await test("404 on EVERY key: the model is dead for six hours and the next model answers", async () => {
  const s = setup({ script: [refuse(404, "not found"), refuse(404, "not found"), OK] });
  const out = await s.caller.call(REQUEST);
  eq([out.ok, out.model], [true, "gemini-3.5-flash"]);
  eq(s.hops(), ["gemini-2.5-flash-lite@fallback", "gemini-2.5-flash-lite@primary", "gemini-3.5-flash@fallback"]);
  eq(s.notes["gemini-2.5-flash-lite"].dead_until, iso(s.clock.now() - 1000 + 6 * HOUR), "dead_until = the moment of the last 404 + 6 h");
  has(s.notes["gemini-2.5-flash-lite"].why, "404 on every key");
  eq(s.caller.notesChanged(), true);
  eq(s.caller.liveChain(), ["gemini-3.5-flash", "gemini-2.5-flash"]);
  eq(s.store.rests, []);
});

await test("a 404 from the usable keys while another key rests is not proof: the model is skipped, not declared dead", async () => {
  const s = setup({ resting: [{ slot: "fallback", until: iso(T0 + HOUR) }], script: [refuse(404, "not found"), OK] });
  const out = await s.caller.call(REQUEST);
  eq([out.ok, out.model], [true, "gemini-3.5-flash"]);
  const note = s.notes["gemini-2.5-flash-lite"];
  eq([note.dead_until, Object.keys(note.rest)], [undefined, ["primary"]], "the resting key was never asked — it may well carry the model; only the pair that said 404 is out");
});

await test("503 / 408: one more key, then the model steps aside for ten minutes and the next model answers", async () => {
  for (const status of [503, 408, 500, 502, 504]) {
    const s = setup({ script: [refuse(status, "The model is overloaded."), refuse(status, "The model is overloaded."), OK] });
    const out = await s.caller.call(REQUEST);
    eq([out.ok, out.model], [true, "gemini-3.5-flash"], String(status));
    eq(s.hops(), ["gemini-2.5-flash-lite@fallback", "gemini-2.5-flash-lite@primary", "gemini-3.5-flash@fallback"], String(status));
    eq(s.notes["gemini-2.5-flash-lite"].slow_until, iso(s.clock.now() - 1000 + 10 * MIN));
    ok(!s.notes["gemini-2.5-flash-lite"].dead_until);
    eq(s.store.rests, [], "a stall is not the key's fault");
  }
});

await test("one stall, then an answer on the next key: nothing is held against the model", async () => {
  const s = setup({ script: [refuse(503, "busy"), OK] });
  const out = await s.caller.call(REQUEST);
  eq([out.ok, out.model], [true, "gemini-2.5-flash-lite"]);
  eq(s.notes, {});
});

await test("with a single key, a stall moves to the next model at once; the second stall in the run sets the model aside", async () => {
  const s = setup({ slots: ["primary"], script: [refuse(408, "Gemini did not answer within 40s."), OK, refuse(503, "busy"), OK, OK] });
  const first = await s.caller.call(REQUEST);
  eq([first.ok, first.model], [true, "gemini-3.5-flash"]);
  eq(s.notes, {}, "one stall is a bad minute");
  const second = await s.caller.call(REQUEST);
  eq([second.ok, second.model], [true, "gemini-3.5-flash"]);
  ok(s.notes["gemini-2.5-flash-lite"].slow_until, "twice in one run is a bad hour");
  await s.caller.call(REQUEST);
  eq(s.hops()[4], "gemini-3.5-flash@primary", "a slow model is not tried first any more");
});

await test("a transport that throws, and a 200 that is not JSON, are bad minutes — not answers", async () => {
  const thrown = setup({ script: [{ throw: "fetch failed" }, OK] });
  eq((await thrown.caller.call(REQUEST)).ok, true);
  eq(thrown.hops().length, 2);
  const html = setup({ script: [{ raw: "<html>502 Bad Gateway</html>" }, { raw: "null" }, OK] });
  const out = await html.caller.call(REQUEST);
  eq([out.ok, out.model], [true, "gemini-3.5-flash"]);
  ok(html.notes["gemini-2.5-flash-lite"].slow_until);
});

await test("400 on thinkingConfig: retried one rung down on the SAME key, and the rung is remembered", async () => {
  const s = setup({ script: [refuse(400, `Invalid JSON payload received. Unknown name "thinkingConfig" at 'generation_config': Cannot find field.`, { reason: "INVALID_ARGUMENT" }), OK, OK] });
  const out = await s.caller.call(REQUEST);
  eq([out.ok, out.model], [true, "gemini-2.5-flash-lite"]);
  eq(s.hops(), ["gemini-2.5-flash-lite@fallback", "gemini-2.5-flash-lite@fallback"], "the key did nothing wrong");
  ok("thinkingConfig" in s.transport.calls[0].body.generationConfig);
  eq(Object.keys(s.transport.calls[1].body.generationConfig), ["temperature", "maxOutputTokens", "responseMimeType", "responseSchema"]);
  eq([s.notes["gemini-2.5-flash-lite"].rung, s.notes["gemini-2.5-flash-lite"].rung_at], [1, iso(T0 + 1000)]);
  eq(s.caller.notesChanged(), true);
  eq(s.store.rests, []);
  await s.caller.call(REQUEST);
  ok(!("thinkingConfig" in s.transport.calls[2].body.generationConfig), "the next call starts on the rung that worked");
  eq(s.transport.calls.length, 3, "…with no request wasted on the refused shape");
});

await test("a remembered rung comes from the notes of an earlier run — and is forgotten after a week", async () => {
  const remembered = setup({ notes: { "gemini-2.5-flash-lite": { rung: 2, rung_at: iso(T0 - 2 * 24 * HOUR) } }, script: [OK] });
  await remembered.caller.call(REQUEST);
  eq(Object.keys(remembered.transport.calls[0].body.generationConfig), ["temperature", "maxOutputTokens", "responseMimeType"]);
  const stale = setup({ notes: { "gemini-2.5-flash-lite": { rung: 2, rung_at: iso(T0 - 8 * 24 * HOUR) } }, script: [OK] });
  await stale.caller.call(REQUEST);
  ok("thinkingConfig" in stale.transport.calls[0].body.generationConfig, "a refusal from last week is worth one request to re-check");
});

await test("every shape refused: the ladder is walked to its end, the model is dead for 6 h, the next model answers", async () => {
  const s = setup({ script: [refuse(400, "bad request"), refuse(400, "bad request"), refuse(400, "bad request"), refuse(400, "Request contains an invalid argument."), OK] });
  const out = await s.caller.call(REQUEST);
  eq([out.ok, out.model], [true, "gemini-3.5-flash"]);
  eq(s.transport.calls.map((c) => Object.keys(c.body.generationConfig).length), [5, 4, 3, 2, 4], "rungs 0-3 on the first model, rung 0 on the next (a 3.x model has no temperature)");
  const note = s.notes["gemini-2.5-flash-lite"];
  ok(Date.parse(note.dead_until) > T0 + 5 * HOUR);
  has(note.why, "every request shape was refused");
  ok(note.rung === undefined, "a dead model starts from rung 0 when it comes back");
  eq(s.transport.calls.length, 5, "five requests is the limit of one logical call");
});

await test("two calls in flight that are both refused at rung 0 give up ONE rung, not two", async () => {
  const s = setup({ script: (call) => (call.n <= 2 ? refuse(400, 'Unknown name "thinkingConfig"') : OK) });
  const [a, b] = await Promise.all([s.caller.call(REQUEST), s.caller.call(REQUEST)]);
  eq([a.ok, b.ok], [true, true]);
  eq(s.notes["gemini-2.5-flash-lite"].rung, 1);
  ok(s.transport.calls.slice(2).every((c) => "responseSchema" in c.body.generationConfig), "the schema must not be dropped because two refusals arrived together");
});

await test("at most five requests per logical call, all inside one deadline", async () => {
  const s = setup({ script: () => refuse(503, "busy") });
  const out = await s.caller.call(REQUEST);
  eq([out.ok, out.kind, out.hops], [false, "infra", 5]);
  eq(s.hops(), ["gemini-2.5-flash-lite@fallback", "gemini-2.5-flash-lite@primary", "gemini-3.5-flash@fallback", "gemini-3.5-flash@primary", "gemini-2.5-flash@fallback"]);
  has(out.error, "gave up after 5 requests");
  has(out.error, "503");
  eq(s.transport.calls.map((c) => c.timeoutMs), [40_000, 39_000, 38_000, 37_000, 36_000], "each request gets what is LEFT of the call's deadline");
});

await test("a request that used up the deadline leaves no time for another", async () => {
  const s = setup({ script: [refuse(408, "Gemini did not answer within 40s.", { cost: 40_000 }), OK] });
  const out = await s.caller.call(REQUEST);
  eq([out.ok, out.kind, out.hops], [false, "infra", 1]);
  has(out.error, "deadline");
  eq(s.transport.calls.length, 1);
});

await test("the run's call budget is a hard cap, checked before every request", async () => {
  const s = setup({ maxCalls: 2, script: [refuse(503, "busy"), refuse(503, "busy"), OK] });
  const out = await s.caller.call(REQUEST);
  eq([out.ok, out.kind, out.hops], [false, "infra", 2]);
  has(out.error, "call budget");
  const next = await s.caller.call(REQUEST);
  eq([next.kind, next.hops], ["infra", 0], "zero requests sent: the batch was never attempted");
  eq(s.transport.calls.length, 2);
  eq(s.caller.stats.calls, 2);
});

await test("a declined answer is 'blocked' — about the content, so no key rests and no model is blamed", async () => {
  const s = setup({ script: [{ json: { promptFeedback: { blockReason: "PROHIBITED_CONTENT" } } }, { json: reply("{", { candidates: [{ finishReason: "SAFETY", content: { parts: [{ text: "{" }] } }] }) }] });
  const one = await s.caller.call(REQUEST);
  eq([one.ok, one.kind, one.hops, one.model], [false, "blocked", 1, "gemini-2.5-flash-lite"]);
  has(one.error, "PROHIBITED_CONTENT");
  const two = await s.caller.call(REQUEST);
  eq([two.kind], ["blocked"]);
  eq(s.caller.stats, { calls: 2, ok: 0, blocked: 2, infra: 0, lastInfra: "", byModel: {} });
  eq([s.notes, s.store.rests], [{}, []]);
  eq(s.transport.calls.length, 2, "a declined prompt is not retried on another key: the answer would be the same");
});

await test("a key that answers again has its rest row cleared — once", async () => {
  const s = setup({ resting: [{ slot: "fallback", until: iso(T0 + 30_000), reason: "429" }], script: [OK, OK, OK] });
  await s.caller.call(REQUEST);
  eq(s.hops(), ["gemini-2.5-flash-lite@primary"], "resting: not asked");
  eq(s.store.clears, []);
  s.clock.advance(60_000);
  await s.caller.call(REQUEST);
  await s.caller.call(REQUEST);
  ok(s.hops().includes("gemini-2.5-flash-lite@fallback"), "rest over: back in the rotation");
  eq(s.store.clears, ["fallback"]);
});

await test("the runaway re-ask starts on the NEXT model", async () => {
  const s = setup({ script: [OK] });
  const out = await s.caller.call({ ...REQUEST, avoidModel: "gemini-2.5-flash-lite" });
  eq(out.model, "gemini-3.5-flash");
  eq(s.caller.otherModelAvailable("gemini-2.5-flash-lite"), true);
  const alone = setup({ chain: ["gemini-2.5-flash-lite"], script: [] });
  eq(alone.caller.otherModelAvailable("gemini-2.5-flash-lite"), false);
  const none = await alone.caller.call({ ...REQUEST, avoidModel: "gemini-2.5-flash-lite" });
  eq([none.kind, none.hops], ["infra", 0]);
});

await test("dead and slow models are skipped — unless that would leave nothing to call", async () => {
  const notes = {
    "gemini-2.5-flash-lite": { dead_until: iso(T0 + HOUR), why: "404 on every key" },
    "gemini-3.5-flash": { slow_until: iso(T0 + 5 * MIN) },
    "gemini-2.5-flash": { slow_until: iso(T0 - MIN) },
  };
  const s = setup({ notes, script: [OK] });
  eq(s.caller.liveChain(), ["gemini-2.5-flash"], "an expired note no longer counts");
  eq((await s.caller.call(REQUEST)).model, "gemini-2.5-flash");
  const all = setup({ notes: { a: { dead_until: iso(T0 + HOUR) }, b: { slow_until: iso(T0 + HOUR) } }, chain: ["a", "b"], script: [OK] });
  eq(all.caller.liveChain(), ["a", "b"], "an empty chain would mean never tagging again over a guess");
  eq((await all.caller.call(REQUEST)).model, "a");
  eq(T.sidelined(notes, "gemini-3.5-flash", T0), true);
  eq(T.sidelined(notes, "gemini-2.5-flash", T0), false);
  eq(T.sidelined(notes, "unknown", T0), false);
});

await test("a model whose replies cannot be read twice in a run steps aside", () => {
  const s = setup();
  s.caller.unreadable("gemini-2.5-flash-lite");
  eq(s.notes, {});
  s.caller.unreadable("gemini-2.5-flash-lite");
  ok(s.notes["gemini-2.5-flash-lite"].slow_until);
  has(s.notes["gemini-2.5-flash-lite"].why, "could not be read");
  eq(s.caller.liveChain(), ["gemini-3.5-flash", "gemini-2.5-flash"]);
});

await test("the notes written back hold live facts only", () => {
  const notes = {
    "gemini-2.5-flash-lite": { dead_until: iso(T0 - MIN), slow_until: iso(T0 + MIN), why: "busy", rung: 1, rung_at: iso(T0 - HOUR) },
    "gemini-3.5-flash": { rung: 2, rung_at: iso(T0 - 9 * 24 * HOUR), inline: true, inline_at: iso(T0 - HOUR) },
    "gemini-2.5-flash": { dead_until: iso(T0 - HOUR), why: "old" },
    "gemini-1.5-flash": { rung: 1, rung_at: iso(T0) },
    "gemini-9-flash": { dead_until: iso(T0 + HOUR), why: "404 on every key" },
    junk: "x",
  };
  eq(T.tidyNotes(notes, CHAIN, T0), {
    "gemini-2.5-flash-lite": { slow_until: iso(T0 + MIN), why: "busy", rung: 1, rung_at: iso(T0 - HOUR) },
    "gemini-3.5-flash": { inline: true, inline_at: iso(T0 - HOUR) },
    "gemini-9-flash": { dead_until: iso(T0 + HOUR), why: "404 on every key" },
  });
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n5. Pictures: a URL first, bytes only when the URL is refused");

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 3]);
const PNG_B64 = Buffer.from(PNG).toString("base64");
function imageHost(files) {
  const fetched = [];
  const fetchImage = async (url) => {
    fetched.push(url);
    const file = files[url];
    if (file === undefined) return new Response("nope", { status: 404 });
    if (file instanceof Error) throw file;
    if (typeof file === "number") return new Response("x", { status: 200, headers: { "content-length": String(file), "content-type": "image/png" } });
    return new Response(file.bytes ?? PNG, { status: file.status ?? 200, headers: { "content-type": file.type ?? "image/png" } });
  };
  return { fetched, fetchImage };
}
const IMAGES = ["https://cdn.test/q/one.png", "https://cdn.test/q/two.jpg?v=3"];

await test("a picture goes out as file_data with its public URL — no download, no base64", async () => {
  const host = imageHost({});
  const s = setup({ script: [OK], fetchImage: host.fetchImage });
  const out = await s.caller.call({ ...REQUEST, images: IMAGES });
  eq(out.ok, true);
  eq(s.transport.calls[0].body.contents[0].parts, [
    { text: REQUEST.prompt },
    { text: "Image 1:" },
    { file_data: { mime_type: "image/png", file_uri: "https://cdn.test/q/one.png" } },
    { text: "Image 2:" },
    { file_data: { mime_type: "image/jpeg", file_uri: "https://cdn.test/q/two.jpg?v=3" } },
  ]);
  eq(host.fetched, [], "the platform caps CPU at about two seconds: bytes only when there is no other way");
});

await test("a 400 that names the file URI: the same request goes again with the bytes, and that is remembered", async () => {
  const host = imageHost({ [IMAGES[0]]: {}, [IMAGES[1]]: { type: "image/jpeg; charset=binary" } });
  const s = setup({ script: [refuse(400, "Invalid or unsupported file uri: https://cdn.test/q/one.png", { reason: "INVALID_ARGUMENT" }), OK, OK], fetchImage: host.fetchImage });
  const out = await s.caller.call({ ...REQUEST, images: IMAGES });
  eq([out.ok, out.missing], [true, []]);
  eq(s.hops(), ["gemini-2.5-flash-lite@fallback", "gemini-2.5-flash-lite@fallback"], "same key: it was the route, not the key");
  eq(s.transport.calls[1].body.contents[0].parts.slice(1), [
    { text: "Image 1:" },
    { inline_data: { mime_type: "image/png", data: PNG_B64 } },
    { text: "Image 2:" },
    { inline_data: { mime_type: "image/jpeg", data: PNG_B64 } },
  ]);
  ok("thinkingConfig" in s.transport.calls[1].body.generationConfig, "no rung is given up over a picture");
  eq(s.notes["gemini-2.5-flash-lite"].inline, true);
  ok(s.notes["gemini-2.5-flash-lite"].rung === undefined);
  host.fetched.length = 0;
  await s.caller.call({ ...REQUEST, images: [IMAGES[0]] });
  ok("inline_data" in s.transport.calls[2].body.contents[0].parts[2], "the next picture call sends bytes at once");
  eq(s.transport.calls.length, 3);
});

// Google's own wording for a file it may not read, and for a key it will not serve.
const FILE_DENIED = refuse(403, "You do not have permission to access the File https://cdn.test/q/one.png or it may not exist.", { reason: "PERMISSION_DENIED" });
const KEY_DENIED = refuse(403, "The caller does not have permission", { reason: "PERMISSION_DENIED" });

await test("which 403 is about a file: only one that names it, and never one whose reason is the key's", () => {
  for (const [message, reason] of [
    ["You do not have permission to access the File abc123 or it may not exist.", "PERMISSION_DENIED"],
    ["Permission denied while fetching the URL https://x.supabase.co/storage/v1/object/public/q/1.png", "PERMISSION_DENIED"],
    ["Cannot fetch content from the provided URL.", ""],
    ["Failed to retrieve the file_uri", "PERMISSION_DENIED"],
  ]) {
    eq(T.refusesTheFile({ status: 403, message, reason }), true, message);
  }
  for (const [message, reason] of [
    ["The caller does not have permission", "PERMISSION_DENIED"],
    ["Permission denied: Consumer 'api_key:AIza' has been suspended.", "CONSUMER_SUSPENDED"],
    ["Generative Language API has not been used in project 123 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/generativelanguage.googleapis.com/overview?project=123 then retry.", "SERVICE_DISABLED"],
    ["Generative Language API has not been used in project 123 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/generativelanguage.googleapis.com/overview?project=123 then retry.", "PERMISSION_DENIED"],
    ["Your API key was reported as leaked. Please use another API key.", "PERMISSION_DENIED"],
    ["Requests to this API generativelanguage.googleapis.com method GenerateContent are blocked.", "API_KEY_SERVICE_BLOCKED"],
    ["Method doesn't allow unregistered callers (callers without established identity).", "PERMISSION_DENIED"],
    ["You do not have permission to access the File abc123 or it may not exist.", "API_KEY_SERVICE_BLOCKED"],
    ["", ""],
  ]) {
    eq(T.refusesTheFile({ status: 403, message, reason }), false, `${reason}: ${message}`);
  }
  eq(T.refusesTheFile({ status: 400, message: "Invalid or unsupported file uri", reason: "INVALID_ARGUMENT" }), false, "a 400 has its own route");
  eq(T.refusesTheFile({ status: 403 }), false);
});

await test("a 403 that says nothing of a file rests the key at once, picture or not — one request per bad key", async () => {
  // The common case: a suspended key. No re-ask, no download, nothing learned.
  const host = imageHost({ [IMAGES[0]]: {} });
  const one = setup({ script: [KEY_DENIED, OK], fetchImage: host.fetchImage });
  const out = await one.caller.call({ ...REQUEST, images: [IMAGES[0]] });
  eq(out.ok, true);
  eq(one.hops(), ["gemini-2.5-flash-lite@fallback", "gemini-2.5-flash-lite@primary"]);
  eq(one.store.rests.map((r) => [r.slot, r.seconds]), [["fallback", 1800]]);
  ok("file_data" in one.transport.calls[1].body.contents[0].parts[2], "the next key is sent the URL");
  eq(host.fetched, [], "nothing was downloaded for a key that is simply suspended");
  eq(one.notes, {});
  // Every key suspended: four requests rest four keys, and the call says so.
  const all = setup({ slots: ["primary", "fallback", "fallback2", "fallback3"], script: [KEY_DENIED, KEY_DENIED, KEY_DENIED, KEY_DENIED], fetchImage: host.fetchImage });
  const none = await all.caller.call({ ...REQUEST, images: [IMAGES[0]] });
  eq([none.ok, none.kind, none.hops], [false, "infra", 4]);
  has(none.error, "all Gemini keys are resting");
  eq(all.store.rests.map((r) => r.slot).sort(), ["fallback", "fallback2", "fallback3", "primary"]);
  eq(host.fetched, []);
});

await test("a 403 that names the file is asked again with the bytes before the key is blamed", async () => {
  // Google answers "permission denied" for a file it may not read. Resting the
  // key for that would rest every key in turn and stop all tagging — text
  // included — for as long as that picture heads the queue.
  const host = imageHost({ [IMAGES[0]]: {} });
  const s = setup({
    script: [FILE_DENIED, OK],
    fetchImage: host.fetchImage,
  });
  const out = await s.caller.call({ ...REQUEST, images: [IMAGES[0]] });
  eq([out.ok, out.missing], [true, []]);
  eq(s.hops(), ["gemini-2.5-flash-lite@fallback", "gemini-2.5-flash-lite@fallback"], "same key: nothing says the key is at fault");
  ok("file_data" in s.transport.calls[0].body.contents[0].parts[2]);
  ok("inline_data" in s.transport.calls[1].body.contents[0].parts[2], "the second request carries the bytes");
  eq(s.store.rests, [], "no key rests over a picture's address");
  eq(s.ring.usable(), ["primary", "fallback"]);
  eq(s.notes["gemini-2.5-flash-lite"].inline, true, "the route is remembered, as after a 400");
});

await test("a 403 that comes back with the bytes too IS about the key: it rests, and the next key is sent the URL again", async () => {
  const host = imageHost({ [IMAGES[0]]: {} });
  const denied = KEY_DENIED;
  const s = setup({ script: [FILE_DENIED, denied, OK], fetchImage: host.fetchImage });
  const out = await s.caller.call({ ...REQUEST, images: [IMAGES[0]] });
  eq([out.ok, out.missing], [true, []]);
  eq(s.hops(), ["gemini-2.5-flash-lite@fallback", "gemini-2.5-flash-lite@fallback", "gemini-2.5-flash-lite@primary"]);
  eq(s.store.rests.map((r) => [r.slot, r.seconds]), [["fallback", 1800]], "one extra request, then the thirty minutes a key problem earns");
  ok("inline_data" in s.transport.calls[1].body.contents[0].parts[2], "the re-ask carries the bytes");
  ok("file_data" in s.transport.calls[2].body.contents[0].parts[2], "the bytes were for the re-ask only: the next key gets the URL, as it did before this rule existed");
  eq(s.notes, {}, "nothing was learned about the route: a suspended key must not teach the model to send bytes for a week");
  eq(s.caller.notesChanged(), false);
  eq(host.fetched, [IMAGES[0]], "the picture was downloaded once");
  // With no picture in the request there is nothing else a 403 could be about.
  const text = setup({ script: [denied, OK] });
  await text.caller.call(REQUEST);
  eq(text.hops(), ["gemini-2.5-flash-lite@fallback", "gemini-2.5-flash-lite@primary"], "a text request rests the key at once");
  eq(text.store.rests.map((r) => r.slot), ["fallback"]);
});

await test("a picture too large to send as bytes is not withheld from the key after a suspended one", async () => {
  // The re-ask on the suspended key has to go without the picture (over 3 MB).
  // The healthy key must still be given its URL — that is how it reads it.
  const host = imageHost({ [IMAGES[0]]: 4 * 1024 * 1024 });
  const s = setup({ script: [FILE_DENIED, KEY_DENIED, OK], fetchImage: host.fetchImage });
  const out = await s.caller.call({ ...REQUEST, images: [IMAGES[0]] });
  eq([out.ok, out.missing], [true, []], "Gemini saw the picture: nothing is reported missing");
  eq(s.transport.calls[1].body.contents[0].parts.slice(1), [{ text: "Image 1: (not available)" }], "the re-ask could not carry it");
  eq(s.transport.calls[2].body.contents[0].parts.slice(1), [
    { text: "Image 1:" },
    { file_data: { mime_type: "image/png", file_uri: IMAGES[0] } },
  ]);
  eq(s.transport.calls[2].slot, "primary");
});

await test("the re-ask after a 403 goes to the SAME key, even when parallel calls have moved the ring on", async () => {
  // Calls run three at a time and each one advances the ring. Only the key
  // that refused can say whether the refusal was about itself or the picture.
  const host = imageHost({ [IMAGES[0]]: {} });
  const box = { s: null, n: 0 };
  const s = setup({
    slots: ["primary", "fallback", "fallback2"],
    script: async () => {
      box.n++;
      if (box.n > 1) return OK;
      box.s.ring.advance(); // another call opened meanwhile
      return refuse(403, "You do not have permission to access the File or it may not exist.", { reason: "PERMISSION_DENIED" });
    },
    fetchImage: host.fetchImage,
  });
  box.s = s;
  const out = await s.caller.call({ ...REQUEST, images: [IMAGES[0]] });
  eq(out.ok, true);
  const first = s.transport.calls[0].slot;
  eq(s.transport.calls.map((c) => c.slot), [first, first], "the same key, not the one the ring points at now");
  ok("inline_data" in s.transport.calls[1].body.contents[0].parts[2]);
  eq(s.store.rests, [], "the key answered the bytes: it was never at fault");
  eq(s.notes["gemini-2.5-flash-lite"].inline, true, "the SAME key refused the URL and took the bytes: that is a fact about the route");
});

await test("'send bytes' is learned only when a picture that HAS a URL went as bytes — a pasted data: image proves nothing", async () => {
  // The pasted image is bytes on every route. The picture with a URL could not
  // be downloaded, so the re-ask went without it: nothing was shown about the route.
  const pasted = `data:image/png;base64,${PNG_B64}`;
  const host = imageHost({ [IMAGES[0]]: { status: 403 } });
  const s = setup({ script: [FILE_DENIED, OK], fetchImage: host.fetchImage });
  const out = await s.caller.call({ ...REQUEST, images: [pasted, IMAGES[0]] });
  eq(out.ok, true);
  eq(out.missing.map((m) => m.image), [2], "the picture with a URL is reported missing");
  ok("inline_data" in s.transport.calls[1].body.contents[0].parts[2], "the pasted image went as bytes, as it always does");
  eq(s.notes, {}, "no week-long 'send bytes' note from a request that sent no URL picture as bytes");
  eq(s.caller.notesChanged(), false);
});

await test("a 400 that names a config field is about the ladder even when the request carries a picture", async () => {
  const host = imageHost({ [IMAGES[0]]: {} });
  const s = setup({ script: [refuse(400, 'Unknown name "responseSchema" at generation_config'), OK], fetchImage: host.fetchImage });
  await s.caller.call({ ...REQUEST, images: [IMAGES[0]] });
  eq(host.fetched, [], "the picture was not the problem");
  eq(s.notes["gemini-2.5-flash-lite"].rung, 1);
  ok("file_data" in s.transport.calls[1].body.contents[0].parts[2]);
});

await test("a 200 whose body stalls is a timeout on that key, not a hang that outlives the run", async () => {
  const clock = fakeClock();
  let n = 0;
  const transport = {
    configuredSlots: () => ["primary", "fallback"],
    async call(_path, _init, slot) {
      n++;
      if (n === 1) {
        clock.advance(2_000);
        const stalled = new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode('{"candidates":')) });
        return { ok: true, slot, tried: 1, res: new Response(stalled, { status: 200 }) };
      }
      return { ok: true, slot, tried: 1, res: new Response(JSON.stringify(reply(OK.reply)), { status: 200 }) };
    },
  };
  const ring = T.createKeyRing({ configured: ["primary", "fallback"], resting: [], now: clock.now, store: fakeStore(), seed: 0 });
  const caller = T.createCaller({ transport, ring, chain: CHAIN, notes: {}, now: clock.now, maxCalls: () => 10, callTimeoutMs: 4_000 });
  const started = Date.now();
  const out = await caller.call(REQUEST);
  eq([out.ok, n], [true, 2], "the stalled key counts as a timeout; the next key answers");
  ok(Date.now() - started < 4_000, "the body read gave up at the call's deadline");
});

await test("a picture Gemini cannot read (refused as URL AND as bytes) is the question's problem: declined content, no rung, no dead model", async () => {
  const host = imageHost({ [IMAGES[0]]: { type: "image/svg+xml" } });
  const s = setup({
    script: [refuse(400, "Unsupported MIME type: image/svg+xml", { reason: "INVALID_ARGUMENT" }), refuse(400, "Unable to process input image.", { reason: "INVALID_ARGUMENT" })],
    fetchImage: host.fetchImage,
  });
  const out = await s.caller.call({ ...REQUEST, images: [IMAGES[0]] });
  eq([out.ok, out.kind, out.hops], [false, "blocked", 2], "blocked: the batch is halved and the one question fails on its own");
  has(out.error, "Unable to process input image");
  eq(s.notes, {}, "no rung saved, nothing set aside, no 'send bytes' note learned from a picture that failed both ways");
  eq(s.caller.notesChanged(), false);
  eq([s.caller.stats.blocked, s.caller.stats.infra], [1, 0]);
});

await test("an oversized, missing or unreachable picture is reported, not sent — and the request still goes", async () => {
  const host = imageHost({ [IMAGES[0]]: 4 * 1024 * 1024, "https://cdn.test/big-body.png": { bytes: new Uint8Array(3 * 1024 * 1024 + 1) }, "https://cdn.test/down.png": new Error("ECONNRESET"), "https://cdn.test/busy.png": { status: 503 } });
  const images = [IMAGES[0], "https://cdn.test/gone.png", "https://cdn.test/big-body.png", "https://cdn.test/down.png", "https://cdn.test/busy.png"];
  const s = setup({ notes: { "gemini-2.5-flash-lite": { inline: true, inline_at: iso(T0) } }, script: [OK], fetchImage: host.fetchImage });
  const out = await s.caller.call({ ...REQUEST, images });
  eq(out.ok, true);
  eq(out.missing.map((m) => [m.image, m.permanent]), [[1, true], [2, true], [3, true], [4, false], [5, false]]);
  has(out.missing[0].why, "larger than 3 MB");
  has(out.missing[1].why, "HTTP 404");
  has(out.missing[2].why, "larger than 3 MB");
  eq(s.transport.calls[0].body.contents[0].parts.slice(1).map((p) => p.text), [1, 2, 3, 4, 5].map((n) => `Image ${n}: (not available)`));
  eq(T.MAX_IMAGE_BYTES, 3 * 1024 * 1024);
});

await test("a pasted data: image is sent as the bytes it already is", async () => {
  const s = setup({ script: [OK] });
  await s.caller.call({ ...REQUEST, images: [`data:image/webp;base64,${PNG_B64}`] });
  eq(s.transport.calls[0].body.contents[0].parts.slice(1), [{ text: "Image 1:" }, { inline_data: { mime_type: "image/webp", data: PNG_B64 } }]);
  const big = setup({ script: [OK] });
  const out = await big.caller.call({ ...REQUEST, images: ["data:image/png;base64," + "A".repeat(4 * 1024 * 1024 + 8)] });
  eq(out.missing.map((m) => [m.image, m.permanent]), [[1, true]]);
});

await test("base64 is right at every length, including across the chunk boundary", () => {
  for (const n of [0, 1, 2, 3, 4, 0x7fff, 0x8000, 0x8001, 70_000]) {
    const bytes = new Uint8Array(n).map((_, i) => (i * 31 + 7) & 255);
    eq(T.toBase64(bytes), Buffer.from(bytes).toString("base64"), `length ${n}`);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n6. The real transport in the loop (ai-pdf-import/gemini.ts, a stubbed Deno.env, a fake fetch)");

const realEnv = { GEMINI_API_KEY: "key-primary", GEMINI_API_KEY_FALLBACK: " key-fallback " };
const keep = { Deno: globalThis.Deno, fetch: globalThis.fetch, warn: console.warn };
function withRealTransport(responder) {
  const requests = [];
  globalThis.Deno = { env: { get: (name) => realEnv[name] } };
  globalThis.fetch = async (url, init) => {
    const request = { url: String(url), method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : null };
    requests.push(request);
    return responder(request, requests.length);
  };
  console.warn = () => {}; // gemini.ts narrates every refusal with the importer's prefix
  return requests;
}
const restore = () => {
  globalThis.Deno = keep.Deno;
  globalThis.fetch = keep.fetch;
  console.warn = keep.warn;
};
const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

await test("the production transport reads the configured slots and sends ONE request on ONE key", async () => {
  const requests = withRealTransport(() => jsonResponse(reply({ items: [{ q: 1, s: 1 }] })));
  try {
    const transport = T.geminiTransport();
    eq(transport.configuredSlots(), ["primary", "fallback"]);
    const clock = fakeClock();
    const store = fakeStore();
    const ring = T.createKeyRing({ configured: transport.configuredSlots(), resting: [], now: clock.now, store, seed: 0 });
    const caller = T.createCaller({ transport, ring, chain: CHAIN, notes: {}, now: clock.now, maxCalls: () => 10, callTimeoutMs: 5_000 });
    const out = await caller.call(REQUEST);
    eq([out.ok, out.text, out.slot], [true, '{"items":[{"q":1,"s":1}]}', "fallback"]);
    eq(requests.length, 1);
    eq(requests[0].url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent");
    eq(requests[0].method, "POST");
    eq(requests[0].headers["x-goog-api-key"], "key-fallback", "the key of the slot that was picked, trimmed");
    ok(!requests[0].url.includes("key="), "the key never rides in the URL");
    eq(requests[0].body, T.buildBody("gemini-2.5-flash-lite", 0, REQUEST.prompt, REQUEST.schema));
  } finally {
    restore();
  }
});

await test("Google's own 429 body becomes a rest row: per-minute by its RetryInfo, per-day by its quota id", async () => {
  const quota = (quotaId, retryDelay) => ({
    error: {
      code: 429,
      message: "You exceeded your current quota, please check your plan and billing details.",
      status: "RESOURCE_EXHAUSTED",
      details: [
        { "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaMetric: "generativelanguage.googleapis.com/generate_content_free_tier_requests", quotaId }] },
        { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay },
      ],
    },
  });
  const requests = withRealTransport((_request, n) =>
    n === 1 ? jsonResponse(quota("GenerateRequestsPerDayPerProjectPerModel-FreeTier", "17s"), 429)
      : n === 2 ? jsonResponse(quota("GenerateRequestsPerMinutePerProjectPerModel-FreeTier", "95s"), 429)
        : jsonResponse(reply({ items: [] }))
  );
  try {
    const transport = T.geminiTransport();
    const clock = fakeClock();
    const store = fakeStore();
    const ring = T.createKeyRing({ configured: transport.configuredSlots(), resting: [], now: clock.now, store, seed: 0 });
    const notes = {};
    const caller = T.createCaller({ transport, ring, chain: CHAIN, notes, now: clock.now, maxCalls: () => 10, callTimeoutMs: 5_000 });
    const out = await caller.call(REQUEST);
    eq([out.ok, out.model], [true, "gemini-3.5-flash"], "both quota ids are per model: the next model answers on the same keys");
    eq(requests.length, 3, "allowFallback is off: gemini() itself must not walk to another key");
    eq(requests.slice(0, 2).map((r) => r.headers["x-goog-api-key"]), ["key-fallback", "key-primary"], "the walk is the tagger's, one request per key");
    eq(store.rests, [], "a per-model quota rests no key");
    const rest = notes["gemini-2.5-flash-lite"].rest;
    eq([Date.parse(rest.fallback) - clock.now(), Date.parse(rest.primary) - clock.now()], [14_400_000, 95_000],
      "per-day by its quota id, per-minute by its RetryInfo");
  } finally {
    restore();
  }
});

await test("discovery through the real transport is a GET of the key's own model list", async () => {
  const requests = withRealTransport(() => jsonResponse({ models: LISTING }));
  try {
    const found = await T.discoverChain(T.geminiTransport(), ["primary"], { now: Date.now, budgetMs: 5_000 });
    eq(found.models, ["gemini-2.5-flash-lite", "gemini-2.0-flash-lite", "gemini-3.5-flash", "gemini-2.5-flash", "gemini-2.0-flash", "gemini-3-flash-preview"]);
    eq([requests[0].method, requests[0].url], ["GET", "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000"]);
    eq(requests[0].headers["x-goog-api-key"], "key-primary");
  } finally {
    restore();
  }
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
