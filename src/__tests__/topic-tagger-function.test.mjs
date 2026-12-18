/**
 * TOPIC TAGGER — THE FUNCTION AS IT IS DEPLOYED
 *
 * Run with: node src/__tests__/topic-tagger-function.test.mjs
 *
 * Nothing on this machine can run Deno, call Gemini or reach the live
 * database, and the importer's history says what that costs: a function that
 * was "deployed" four times and stale every time, SQL that parsed and then
 * failed at runtime for days, a request field that was accepted until the day
 * it was not. So this file pins everything about supabase/functions/
 * topic-tagger that CAN be proven here:
 *
 *   1. the split holds — index.ts is the only file that touches Deno,
 *      EdgeRuntime or an https:// import, so every other module is the real
 *      code under test in Node;
 *   2. db.ts is the only file that names an RPC, and each of its methods is
 *      exactly one client.rpc() with the argument NAMES of the migration
 *      (PostgREST matches a function by them);
 *   3. the whole function bundles (https imports left external), i.e. every
 *      import resolves and every file parses;
 *   4. the FRONT DOOR is executed — the real index.ts with a stubbed Deno and a
 *      stubbed supabase-js — because verify_jwt is off for this function and
 *      the 401s below are the only thing between the internet and a Gemini key;
 *   5. the function's TypeScript type-checks (strict) with the installed
 *      compiler and a three-line Deno shim: the repo's own `tsc` never sees
 *      supabase/functions;
 *   6. config.toml and the deploy workflow say what the function relies on.
 */

import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "fs";
import { createRequire } from "module";
import { tmpdir } from "os";
import { dirname, join, resolve } from "path";
import { fileURLToPath, pathToFileURL } from "url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(resolve(ROOT, "package.json"));
const FN_DIR = "supabase/functions/topic-tagger";
const read = (p) => readFileSync(resolve(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1");

let build;
try {
  ({ build } = require("esbuild"));
} catch (e) {
  console.log(`\n  ⏭  ${e?.message?.split("\n")[0] ?? e} — skipping (the tagger's modules need a bundle step)`);
  process.exit(0);
}

// Bundles go to the OS temp dir, not the repo root: several suites may run at
// once in this checkout, and a crash must not leave a stray file behind.
const TMP = mkdtempSync(join(tmpdir(), "topic-tagger-function-"));
process.on("exit", () => rmSync(TMP, { recursive: true, force: true }));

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
  if (!text.includes(needle)) throw new Error(msg ?? `missing: ${needle}`);
};
const lacks = (text, needle, msg) => {
  if (text.includes(needle)) throw new Error(msg ?? `must not contain: ${needle}`);
};

const FILES = readdirSync(resolve(ROOT, FN_DIR))
  .filter((f) => f.endsWith(".ts"))
  .sort();
const SOURCE = Object.fromEntries(FILES.map((f) => [f, read(`${FN_DIR}/${f}`)]));
const CODE = Object.fromEntries(FILES.map((f) => [f, stripComments(SOURCE[f])]));

console.log("\nTOPIC TAGGER — THE FUNCTION AS IT IS DEPLOYED\n");

// ─────────────────────────────────────────────────────────────────────────────
console.log("1. The split: one file touches the platform, the rest is plain code");

await test("the function is the eight modules the contract names", () => {
  eq(FILES, ["classify.ts", "content.ts", "db.ts", "index.ts", "keys.ts", "models.ts", "prompts.ts", "run.ts"]);
});

await test("only index.ts touches Deno, EdgeRuntime or an https:// import", () => {
  for (const file of FILES) {
    if (file === "index.ts") continue;
    const code = CODE[file];
    ok(!/\bDeno\s*[.[]/.test(code), `${file} reads Deno — only index.ts may, or the Node tests cannot run the real module`);
    ok(!/\bEdgeRuntime\b/.test(code), `${file} names EdgeRuntime`);
    ok(!/from\s+["']https?:\/\//.test(code) && !/import\s*\(\s*["']https?:\/\//.test(code), `${file} has an https:// import`);
    ok(!/createClient\s*\(/.test(code), `${file} creates a Supabase client — that is the front door's job`);
  }
  has(CODE["index.ts"], "Deno.serve(", "index.ts must be the entry point");
  has(CODE["index.ts"], 'from "https://esm.sh/@supabase/supabase-js@2.39.3"', "same pinned supabase-js as ai-pdf-import");
});

await test("the Gemini transport is ai-pdf-import's, imported and never copied", () => {
  has(CODE["keys.ts"], 'from "../ai-pdf-import/gemini.ts"');
  has(CODE["keys.ts"], "gemini(path, init, slot, false, timeoutMs)", "one key per request: allowFallback must be false");
  for (const file of FILES) {
    lacks(CODE[file], "generativelanguage.googleapis.com", `${file} talks to Gemini directly instead of through gemini.ts`);
    lacks(CODE[file], "x-goog-api-key", `${file} handles an API key itself`);
    ok(!/["'`]\.\.\/ai-pdf-import\/(?!gemini\.ts)/.test(CODE[file]), `${file} imports an importer module that drags in pdf-lib and the 100 KB prompt`);
  }
});

await test("no model is THE model: names come from discovery or env, with a static list of several behind them", () => {
  const all = FILES.map((f) => CODE[f]).join("\n");
  const names = [...new Set(all.match(/gemini-\d[\w.]*-flash[\w.-]*/g) ?? [])];
  ok(names.length >= 4, `expected the static fallback chain, found ${JSON.stringify(names)}`);
  for (const file of FILES) {
    if (file === "models.ts") continue;
    ok(!/["'`]gemini-\d/.test(CODE[file]), `${file} hard-codes a model name — only models.ts' fallback list may`);
  }
  has(CODE["models.ts"], '"/models?pageSize=1000"', "discovery must ask the key for its own model list");
  has(CODE["run.ts"], 'env("TOPIC_TAGGER_MODEL_CHAIN")');
});

await test("the version constant is the one-line form the deploy check greps, and rides on every response", () => {
  const index = SOURCE["index.ts"];
  ok(/^const FUNCTION_VERSION = "2026-11-29\.tagger-2";$/m.test(index), 'expected exactly: const FUNCTION_VERSION = "2026-11-29.tagger-2";');
  has(index, '"x-topic-tagger-version": FUNCTION_VERSION');
  has(index, '"Access-Control-Expose-Headers": "x-topic-tagger-version"');
  has(index, "headers: { ...corsHeaders,", "json() must spread the CORS headers, or a 401 arrives without the version");
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n2. db.ts: the only place that names an RPC, one call per method");

const RPCS = {
  topic_tagger_secret_ok: ["p_secret"],
  topic_tagger_reconcile: ["p_limit"],
  topic_tagger_begin_run: ["p_trigger", "p_budget_seconds"],
  topic_tagger_claim: ["p_run", "p_limit", "p_lease_seconds"],
  topic_tagger_tree: ["p_root"],
  topic_tagger_apply: ["p_run", "p_results"],
  topic_tagger_release: ["p_question_ids"],
  topic_tagger_rest_key: ["p_slot", "p_seconds", "p_reason"],
  topic_tagger_clear_key: ["p_slot"],
  topic_tagger_finish_run: ["p_run", "p_stats", "p_state"],
};

await test("no other module names a database function", () => {
  for (const file of FILES) {
    if (file === "db.ts") continue;
    ok(!/["'`](?:topic_tagger_|admin_topic_tagger_|admin_syllabus_|syllabus_)\w+["'`]/.test(CODE[file]), `${file} names an RPC — db.ts is the only place that may`);
    ok(!/\.rpc\s*\(/.test(CODE[file]) && !/\.from\s*\(\s*["'`]/.test(CODE[file]), `${file} talks to the database directly`);
  }
  lacks(CODE["db.ts"], ".from(", "the tagger reads and writes through RPCs only");
});

const { createDb, adminGate } = await (async () => {
  const out = join(TMP, "db.mjs");
  await build({ entryPoints: [resolve(ROOT, FN_DIR, "db.ts")], bundle: true, format: "esm", platform: "neutral", outfile: out, logLevel: "error" });
  return import(pathToFileURL(out).href);
})();

function recordingClient(replies = {}) {
  const calls = [];
  return {
    calls,
    rpc(name, args) {
      calls.push({ name, args });
      const reply = replies[name];
      const value = typeof reply === "function" ? reply(args) : reply;
      return Promise.resolve(value && typeof value === "object" && ("data" in value || "error" in value) ? value : { data: value ?? null, error: null });
    },
  };
}

await test("every method is exactly one rpc() with the migration's function and argument names", async () => {
  const client = recordingClient({
    topic_tagger_secret_ok: true,
    topic_tagger_reconcile: 7,
    topic_tagger_begin_run: { ok: true, run_id: "run-1", model_chain: null, model_notes: {}, key_rest: [], calls_today: 3, import_active: false },
    topic_tagger_claim: { units: [], inherited: 0, remapped: 0, skipped_empty: 0 },
    topic_tagger_tree: { root: { id: "r", name: "SSC" }, subjects: [] },
    topic_tagger_apply: { tagged: 0, rows: 0, created_nodes: 0, failed: 0, results: [] },
    topic_tagger_release: 2,
  });
  const db = createDb(client);
  const stats = { claimed: 0, tagged: 0, inherited: 0, failed: 0, released: 0, new_nodes: 0, gemini_calls: 0, models: [], note: null, error: null };
  const steps = [
    ["secretOk", () => db.secretOk("s".repeat(64)), "topic_tagger_secret_ok", { p_secret: "s".repeat(64) }],
    ["reconcile", () => db.reconcile(500), "topic_tagger_reconcile", { p_limit: 500 }],
    ["beginRun", () => db.beginRun("cron", 140), "topic_tagger_begin_run", { p_trigger: "cron", p_budget_seconds: 140 }],
    ["claim", () => db.claim("run-1", 60, 300), "topic_tagger_claim", { p_run: "run-1", p_limit: 60, p_lease_seconds: 300 }],
    ["tree", () => db.tree("root-1"), "topic_tagger_tree", { p_root: "root-1" }],
    ["apply", () => db.apply("run-1", [{ unit: "u", question_ids: ["q"], root_id: "r", topic_id: "t" }]), "topic_tagger_apply", { p_run: "run-1", p_results: [{ unit: "u", question_ids: ["q"], root_id: "r", topic_id: "t" }] }],
    ["release", () => db.release(["q1", "q2"]), "topic_tagger_release", { p_question_ids: ["q1", "q2"] }],
    ["restKey", () => db.restKey("fallback", 60, "429"), "topic_tagger_rest_key", { p_slot: "fallback", p_seconds: 60, p_reason: "429" }],
    ["clearKey", () => db.clearKey("fallback"), "topic_tagger_clear_key", { p_slot: "fallback" }],
    ["finishRun", () => db.finishRun("run-1", stats, { paused_until: null }), "topic_tagger_finish_run", { p_run: "run-1", p_stats: stats, p_state: { paused_until: null } }],
  ];
  eq(Object.keys(db).sort(), steps.map((s) => s[0]).sort(), "the db object is exactly the ten worker calls");
  for (const [method, run, name, args] of steps) {
    const before = client.calls.length;
    await run();
    eq(client.calls.length - before, 1, `${method} must be exactly one rpc()`);
    eq(client.calls[before], { name, args }, `${method} → ${name}`);
    eq(Object.keys(client.calls[before].args), RPCS[name], `${name} argument names`);
  }
  eq(Object.keys(RPCS).sort(), [...new Set(client.calls.map((c) => c.name))].sort(), "every worker RPC of SPEC 3.7 is wrapped");
});

await test("defaults are the SQL's own, and are sent explicitly", async () => {
  const client = recordingClient({ topic_tagger_begin_run: { ok: false, reason: "paused", until: "2026-11-29T08:05:00Z" }, topic_tagger_claim: {} });
  const db = createDb(client);
  await db.reconcile();
  const begin = await db.beginRun("admin");
  await db.claim("run-1");
  await db.finishRun("run-1", {});
  eq(client.calls.map((c) => c.args), [
    { p_limit: 500 },
    { p_trigger: "admin", p_budget_seconds: 140 },
    { p_run: "run-1", p_limit: 60, p_lease_seconds: 300 },
    { p_run: "run-1", p_stats: {}, p_state: {} },
  ]);
  eq(begin, { ok: false, reason: "paused", until: "2026-11-29T08:05:00Z" });
});

await test("a reply with holes is read into the declared shape instead of crashing three modules later", async () => {
  const db = createDb(recordingClient({ topic_tagger_claim: { units: null }, topic_tagger_tree: null, topic_tagger_apply: {}, topic_tagger_begin_run: { ok: true, run_id: "r" } }));
  eq(await db.claim("r"), { units: [], inherited: 0, remapped: 0, skipped_empty: 0 });
  eq(await db.tree("x"), { root: null, subjects: [] });
  eq(await db.apply("r", []), { tagged: 0, rows: 0, created_nodes: 0, failed: 0, results: [] });
  eq(await db.beginRun("cron"), { ok: true, run_id: "r", model_chain: null, model_notes: {}, key_rest: [], calls_today: 0, import_active: false });
});

await test("an rpc error is thrown with the function's name, and a missing function names the migration", async () => {
  const db = createDb(recordingClient({
    topic_tagger_claim: { data: null, error: { message: "permission denied for function topic_tagger_claim", code: "42501" } },
    topic_tagger_tree: { data: null, error: { message: "Could not find the function public.topic_tagger_tree(p_root) in the schema cache", code: "PGRST202" } },
  }));
  let thrown = null;
  await db.claim("r").catch((e) => (thrown = e));
  ok(thrown instanceof Error, "claim must throw");
  has(thrown.message, "topic_tagger_claim");
  has(thrown.message, "permission denied");
  has(thrown.message, "42501");
  thrown = null;
  await db.tree("x").catch((e) => (thrown = e));
  has(thrown.message, "20261129000000_question_topics.sql", "the admin reading the run row must be told which file to paste");
});

await test("the admin gate is a strict yes: true only when the database says true", async () => {
  eq(await adminGate(recordingClient({ admin_topic_tagger_gate: true })), true);
  eq(await adminGate(recordingClient({ admin_topic_tagger_gate: null })), false, "null is not yes");
  eq(await adminGate(recordingClient({ admin_topic_tagger_gate: "true" })), false, "a string is not yes");
  eq(await adminGate(recordingClient({ admin_topic_tagger_gate: { data: null, error: { message: "Access Denied: Admin privileges required." } } })), false);
  eq(await adminGate({ rpc: () => Promise.reject(new Error("network")) }), false, "a thrown error is a no, not a crash");
  const client = recordingClient({ admin_topic_tagger_gate: true });
  await adminGate(client);
  eq(client.calls, [{ name: "admin_topic_tagger_gate", args: undefined }]);
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n3. The whole function bundles");

await test("index.ts and everything it imports parses and links (https imports left external)", async () => {
  const result = await build({
    entryPoints: [resolve(ROOT, FN_DIR, "index.ts")],
    bundle: true,
    format: "esm",
    platform: "neutral",
    write: false,
    logLevel: "silent",
    plugins: [{ name: "https-external", setup(b) { b.onResolve({ filter: /^https?:\/\// }, (args) => ({ path: args.path, external: true })); } }],
  });
  eq(result.errors.length, 0);
  const text = result.outputFiles[0].text;
  has(text, 'from "https://esm.sh/@supabase/supabase-js@2.39.3"', "the one remote import must survive as an import");
  eq((text.match(/from "https?:\/\//g) ?? []).length, 1, "exactly one remote import in the whole function");
  ok(!/from "\.\.?\//.test(text), "a relative import survived bundling");
  has(text, "x-topic-tagger-version");
  console.log(`       (bundle: ${(text.length / 1024).toFixed(1)} KB — the importer's extraction prompt alone is ~100 KB and is not in it)`);
  ok(text.length < 200_000, `the tagger must not drag the importer in (bundle is ${text.length} bytes)`);
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n4. The front door, executed");

const ENV = {
  SUPABASE_URL: "https://project.supabase.test",
  SUPABASE_ANON_KEY: "anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "service-key",
  GEMINI_API_KEY: "g-primary",
  GEMINI_API_KEY_FALLBACK2: "g-fallback2",
  TOPIC_TAGGER_BATCH: "12",
  TOPIC_TAGGER_MODEL_CHAIN: " gemini-2.5-flash-lite ",
};
const SECRET = "c".repeat(64);
const door = { handler: null, clients: [], background: [], rpc: [], env: { ...ENV }, secretThrows: false };

globalThis.Deno = { env: { get: (name) => door.env[name] }, serve: (handler) => { door.handler = handler; } };
globalThis.EdgeRuntime = { waitUntil: (promise) => door.background.push(promise) };
globalThis.__topicTaggerCreateClient = (url, key, options) => {
  const authorization = options?.global?.headers?.Authorization ?? null;
  const client = {
    url, key, options, authorization,
    rpc: async (name, args) => {
      door.rpc.push({ key, authorization, name, args });
      if (name === "topic_tagger_secret_ok") {
        if (door.secretThrows) return { data: null, error: { message: "Could not find the function public.topic_tagger_secret_ok(p_secret) in the schema cache", code: "PGRST202" } };
        return { data: key === "service-key" && args.p_secret === SECRET, error: null };
      }
      if (name === "admin_topic_tagger_gate") {
        if (key !== "anon-key") return { data: null, error: { message: "the gate must be asked with the caller's JWT, not the service key" } };
        if (authorization === "Bearer admin-jwt") return { data: true, error: null };
        return { data: null, error: { message: "Access Denied: Admin privileges required." } };
      }
      if (name === "topic_tagger_begin_run") return { data: { ok: false, reason: "disabled" }, error: null };
      return { data: null, error: { message: `unexpected rpc ${name}` } };
    },
  };
  door.clients.push(client);
  return client;
};

{
  const out = join(TMP, "index.mjs");
  const stub = join(TMP, "supabase-stub.mjs");
  writeFileSync(stub, "export const createClient = (...args) => globalThis.__topicTaggerCreateClient(...args);\n");
  await build({
    entryPoints: [resolve(ROOT, FN_DIR, "index.ts")],
    bundle: true,
    format: "esm",
    platform: "neutral",
    outfile: out,
    logLevel: "error",
    plugins: [{ name: "supabase-stub", setup(b) { b.onResolve({ filter: /^https:\/\/esm\.sh\/@supabase\/supabase-js/ }, () => ({ path: stub })); } }],
  });
  await import(pathToFileURL(out).href);
  // index.ts notes when its worker was born as the module loads: this is that
  // moment, to within the import. The worker-age tests set the clock from it.
  door.loaded = Date.now();
}

const URL_ = "https://project.supabase.test/functions/v1/topic-tagger";
const quiet = async (fn) => {
  const keep = { log: console.log, error: console.error };
  const lines = [];
  console.log = (...a) => lines.push(a.join(" "));
  console.error = (...a) => lines.push(a.join(" "));
  try {
    return [await fn(), lines];
  } finally {
    console.log = keep.log;
    console.error = keep.error;
  }
};
async function call(init = {}) {
  door.rpc.length = 0;
  door.clients.length = 0;
  door.background.length = 0;
  const [res, lines] = await quiet(async () => {
    const response = await door.handler(new Request(URL_, init));
    await Promise.all(door.background);
    return response;
  });
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: res.status, version: res.headers.get("x-topic-tagger-version"), body, lines, res };
}
const post = (body, headers = {}) =>
  call({ method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
const VERSION = "2026-11-29.tagger-2";
const UNAUTHORIZED = { error: { code: "unauthorized", message: "Not authorized." } };
/** Run `fn` as if the worker were `ageMs` old: the wall clock is the worker's, not the request's. */
async function atWorkerAge(ageMs, fn) {
  const real = Date.now;
  Date.now = () => door.loaded + ageMs;
  try {
    return await fn();
  } finally {
    Date.now = real;
  }
}

await test("the function registered exactly one handler", () => {
  eq(typeof door.handler, "function");
});

await test("GET is the deploy check: 200, the version, and no database or Gemini call", async () => {
  const r = await call({ method: "GET" });
  eq(r.status, 200);
  eq(r.body, { ok: true, version: VERSION }, "the ping reveals the build and nothing else");
  eq(r.version, VERSION);
  eq(r.res.headers.get("access-control-expose-headers"), "x-topic-tagger-version", "a browser must be able to read the header");
  eq(door.clients.length, 0, "an unauthenticated ping must not even create a client");
});

await test("a POST with no body is the same ping; OPTIONS answers the preflight with the header", async () => {
  const empty = await call({ method: "POST" });
  eq([empty.status, empty.body], [200, { ok: true, version: VERSION }]);
  const blank = await post("  \n ");
  eq(blank.status, 200);
  const options = await call({ method: "OPTIONS" });
  eq([options.status, options.version], [200, VERSION]);
  eq(options.res.headers.get("access-control-allow-origin"), "*");
});

await test("anything else is a 401 in the house envelope — and still carries the version", async () => {
  for (const [label, r] of [
    ["an empty object", await post({})],
    ["an unknown action", await post({ action: "start" })],
    ["not JSON", await post("action=tick")],
    ["a JSON string", await post('"tick"')],
    ["a PUT", await call({ method: "PUT", body: JSON.stringify({ action: "tick" }) })],
    ["an oversized body", await post({ action: "tick", pad: "x".repeat(5000) }, { "x-tagger-secret": SECRET })],
  ]) {
    eq([r.status, r.body], [401, UNAUTHORIZED], label);
    eq(r.version, VERSION, `${label}: the 401 must carry the version header`);
    eq(door.rpc.length, 0, `${label}: refused without a database call`);
  }
});

await test("an anonymous body is never read past 4 KB: a long stream is cut off and refused", async () => {
  let pulled = 0;
  const chunk = new TextEncoder().encode("x".repeat(1024));
  const stream = new ReadableStream({
    pull(controller) {
      pulled++;
      if (pulled > 1024) controller.close();
      else controller.enqueue(chunk);
    },
  });
  const r = await call({ method: "POST", body: stream, duplex: "half" });
  eq([r.status, r.body], [401, UNAUTHORIZED]);
  ok(pulled < 16, `stopped reading after ${pulled} KB of a 1 MB body`);
  const declared = await call({ method: "POST", headers: { "Content-Length": "209715200" }, body: "{}" }).catch(() => null);
  if (declared) eq(declared.status, 401, "a declared length over the cap is refused before reading");
});

await test("a tick needs the secret: missing or short is refused without asking the database", async () => {
  for (const headers of [{}, { "x-tagger-secret": "" }, { "x-tagger-secret": "short" }, { "x-tagger-secret": "x".repeat(31) }]) {
    const r = await post({ action: "tick" }, headers);
    eq([r.status, r.body], [401, UNAUTHORIZED]);
    eq(door.rpc.length, 0, "a secret under 32 characters cannot be the real one — no database call");
  }
});

await test("a tick with the wrong secret is a 401 and starts nothing", async () => {
  const r = await post({ action: "tick" }, { "x-tagger-secret": "w".repeat(64) });
  eq([r.status, r.body], [401, UNAUTHORIZED]);
  eq(door.rpc.map((c) => c.name), ["topic_tagger_secret_ok"]);
  eq(door.rpc[0].key, "service-key", "the secret is checked with the service-role client");
  eq(door.background.length, 0, "no run may start");
});

await test("a tick with the right secret answers 202 at once and runs in the background as 'cron'", async () => {
  const r = await post({ action: "tick" }, { "x-tagger-secret": SECRET });
  eq([r.status, r.body], [202, { ok: true, started: true }]);
  eq(r.version, VERSION);
  eq(door.background.length, 1, "the run must be handed to EdgeRuntime.waitUntil");
  eq(door.rpc.map((c) => c.name), ["topic_tagger_secret_ok", "topic_tagger_begin_run"]);
  eq(door.rpc[1].args, { p_trigger: "cron", p_budget_seconds: 140 });
  eq(door.rpc[1].key, "service-key");
  ok(r.lines.some((l) => l.includes("[topic-tagger]") && l.includes("disabled")), "a run that did not start says why in the log");
});

await test("an Authorization header is no substitute for the secret on a tick", async () => {
  const r = await post({ action: "tick" }, { Authorization: "Bearer admin-jwt" });
  eq([r.status, r.body], [401, UNAUTHORIZED]);
  eq(door.rpc.length, 0);
});

await test("run and health need an admin's JWT, checked with a client that forwards it", async () => {
  for (const action of ["run", "health"]) {
    const none = await post({ action });
    eq([none.status, none.body], [401, UNAUTHORIZED], `${action} without a token`);
    eq(door.rpc.length, 0, `${action} without a token must not reach the database`);

    const creator = await post({ action }, { Authorization: "Bearer creator-jwt" });
    eq([creator.status, creator.body], [401, UNAUTHORIZED], `${action} as a non-admin`);
    eq(door.rpc.map((c) => [c.name, c.key, c.authorization]), [["admin_topic_tagger_gate", "anon-key", "Bearer creator-jwt"]]);

    const anon = await post({ action }, { Authorization: "Bearer anon-key" });
    eq(anon.status, 401, `${action} with the anon key`);

    const secret = await post({ action }, { "x-tagger-secret": SECRET });
    eq(secret.status, 401, `the cron secret must not open ${action}`);
  }
});

await test("run as an admin answers 202 and starts a run with trigger 'admin'", async () => {
  const r = await post({ action: "run" }, { Authorization: "Bearer admin-jwt" });
  eq([r.status, r.body], [202, { ok: true, started: true }]);
  eq(door.rpc.map((c) => [c.name, c.key]), [["admin_topic_tagger_gate", "anon-key"], ["topic_tagger_begin_run", "service-key"]]);
  eq(door.rpc[1].args.p_trigger, "admin", "the database ignores a pause only for this trigger");
  eq(door.rpc[1].authorization, null, "the worker client must not carry the admin's token");
});

await test("a worker a minute old gives the run what is left of its life: a shorter budget, a shorter lease", async () => {
  // The platform's 150 s belong to the WORKER, and a warm worker takes the next
  // minute's tick too. 150 − 15 kept back − 60 already lived = 75 s.
  const r = await atWorkerAge(60_000, () => post({ action: "tick" }, { "x-tagger-secret": SECRET }));
  eq([r.status, r.body], [202, { ok: true, started: true }]);
  eq(door.rpc[1].args, { p_trigger: "cron", p_budget_seconds: 120 }, "75 s of budget plus the 45 s of slack — not the 140 a fresh worker asks for");
});

await test("a worker too old for a useful run starts none: a tick is told so, Run now is asked to try again", async () => {
  await atWorkerAge(100_000, async () => {
    const tick = await post({ action: "tick" }, { "x-tagger-secret": SECRET });
    eq([tick.status, tick.body], [202, { ok: true, started: false, reason: "worker_recycling" }], "2xx: the scheduler did reach the function");
    eq(tick.version, VERSION);
    eq(door.rpc.map((c) => c.name), ["topic_tagger_secret_ok"], "begin_run is never called, so no lease is taken and the next worker carries on");
    eq(door.background.length, 0, "no background work on a worker about to be stopped");
    ok(tick.lines.some((l) => l.includes("no run") && /\b1\d\d s old/.test(l)), `the log says why: ${tick.lines.join(" | ")}`);

    const run = await post({ action: "run" }, { Authorization: "Bearer admin-jwt" });
    eq([run.status, run.body.error.code], [503, "worker_recycling"], "Run now must not toast 'started' for a run that was not");
    has(run.body.error.message, "Press Run now again");
    eq(door.rpc.map((c) => c.name), ["admin_topic_tagger_gate"]);

    const stranger = await post({ action: "run" }, { Authorization: "Bearer creator-jwt" });
    eq([stranger.status, stranger.body], [401, UNAUTHORIZED], "the worker's age is told to an admin only");
    const wrong = await post({ action: "tick" }, { "x-tagger-secret": "w".repeat(64) });
    eq([wrong.status, wrong.body], [401, UNAUTHORIZED]);
  });
});

await test("the worker's birth is taken once at module load, and the platform's stop reason is logged where there is one", () => {
  const index = CODE["index.ts"];
  ok(/^const BORN = Date\.now\(\);$/m.test(index), "one module-level clock per worker");
  has(index, "budgetForWorker(readKnobs(env), Date.now() - BORN)");
  has(index, "runOnce(db, trigger, { env, log, budgetMs })");
  ok(/if \(typeof addEventListener === "function"\) \{\s*addEventListener\("beforeunload"/.test(index), "guarded: not every runtime has a global event target");
});

await test("health as an admin reports keys and effective knobs — and never a key's value", async () => {
  const r = await post({ action: "health" }, { Authorization: "Bearer admin-jwt" });
  eq(r.status, 200);
  eq(r.body.ok, true);
  eq(r.body.version, VERSION);
  eq(r.body.keys, [
    { slot: "primary", configured: true },
    { slot: "fallback", configured: false },
    { slot: "fallback2", configured: true },
    { slot: "fallback3", configured: false },
  ]);
  eq(r.body.key_count, 2);
  eq(r.body.model_chain_env, "gemini-2.5-flash-lite");
  eq(r.body.knobs, {
    batch: 12, image_batch: 6, claim: 60, max_calls: 12, daily_calls: 1500, call_timeout_ms: 40000,
    run_budget_ms: 95000, parallel: 3, yield_to_imports: true, confirm_new: true,
  }, "effective values: the one secret that is set, defaults for the rest");
  const text = JSON.stringify(r.body);
  for (const secret of ["g-primary", "g-fallback2", "service-key", "anon-key"]) lacks(text, secret, "health must never echo a secret");
  eq(door.rpc.map((c) => c.name), ["admin_topic_tagger_gate"], "health starts no run");

  door.env.TOPIC_TAGGER_MODEL_CHAIN = undefined;
  eq((await post({ action: "health" }, { Authorization: "Bearer admin-jwt" })).body.model_chain_env, null);
  door.env = { ...ENV };
});

await test("a secret check that cannot RUN is a 503 that names the migration, not a 401", async () => {
  door.secretThrows = true;
  const r = await post({ action: "tick" }, { "x-tagger-secret": SECRET });
  door.secretThrows = false;
  eq(r.status, 503);
  eq(r.body.error.code, "not_configured");
  has(r.body.error.message, "20261129000000_question_topics.sql");
  eq(r.version, VERSION);
  eq(door.background.length, 0);
});

await test("without its Supabase keys the function says so instead of crashing", async () => {
  door.env = { ...ENV, SUPABASE_SERVICE_ROLE_KEY: undefined };
  const r = await post({ action: "tick" }, { "x-tagger-secret": SECRET });
  door.env = { ...ENV };
  eq(r.status, 503);
  eq(r.body.error.code, "not_configured");
  eq(door.clients.length, 0);
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n5. The function's TypeScript type-checks");

await test("strict tsc over the eight modules with a Deno shim: no diagnostics", () => {
  let ts;
  try {
    ts = require("typescript");
  } catch {
    console.log("       ⏭  typescript unavailable — type check skipped");
    return;
  }
  const norm = (p) => p.replace(/\\/g, "/").toLowerCase();
  const SHIM = resolve(ROOT, FN_DIR, "__deno_shim__.d.ts");
  const shimText = [
    "declare const Deno: {",
    "  env: { get(name: string): string | undefined };",
    "  serve(handler: (req: Request) => Response | Promise<Response>): void;",
    "};",
    'declare module "https://esm.sh/@supabase/supabase-js@2.39.3" {',
    "  // deno-lint-ignore no-explicit-any",
    "  export function createClient(url: string, key: string, options?: unknown): any;",
    "}",
    "",
  ].join("\n");
  const options = {
    noEmit: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    strict: true,
    noUnusedLocals: true,
    noImplicitReturns: true,
    noFallthroughCasesInSwitch: true,
    skipLibCheck: true,
    allowJs: true,
    checkJs: false,
    lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
    types: [],
  };
  // A control file with two deliberate mistakes, checked in the same program:
  // a checker that reports nothing for THIS proves nothing about the rest.
  const CONTROL = resolve(ROOT, FN_DIR, "__control__.ts");
  const controlText = [
    'import { createDb } from "./db.ts";',
    'import { runOnce } from "./run.ts";',
    "const db = createDb({ rpc: () => Promise.resolve({ data: null, error: null }) });",
    'export const wrongType: number = db.secretOk("x");',
    'export const wrongArgs = runOnce(db, 42);',
    "",
  ].join("\n");
  const virtual = new Map([[norm(SHIM), shimText], [norm(CONTROL), controlText]]);
  const host = ts.createCompilerHost(options);
  const real = { fileExists: host.fileExists.bind(host), readFile: host.readFile.bind(host), getSourceFile: host.getSourceFile.bind(host) };
  host.fileExists = (f) => virtual.has(norm(f)) || real.fileExists(f);
  host.readFile = (f) => virtual.get(norm(f)) ?? real.readFile(f);
  host.getSourceFile = (f, languageVersion, ...rest) =>
    virtual.has(norm(f)) ? ts.createSourceFile(f, virtual.get(norm(f)), languageVersion, true) : real.getSourceFile(f, languageVersion, ...rest);
  const program = ts.createProgram([SHIM, CONTROL, ...FILES.map((f) => resolve(ROOT, FN_DIR, f))], options, host);
  // gemini.ts and questionPreview.js are in the program because the function
  // imports them; their own diagnostics are their own tests' business.
  const inFolder = ts.getPreEmitDiagnostics(program).filter((d) => d.file && norm(d.file.fileName).includes("/supabase/functions/topic-tagger/"));
  const control = inFolder.filter((d) => norm(d.file.fileName) === norm(CONTROL));
  const mine = inFolder.filter((d) => norm(d.file.fileName) !== norm(CONTROL));
  eq(control.map((d) => d.code).sort(), [2322, 2345], "the control's two mistakes must be reported, or the checker is not checking");
  const lines = mine.slice(0, 12).map((d) => {
    const { line, character } = d.file.getLineAndCharacterOfPosition(d.start ?? 0);
    return `${d.file.fileName.split(/[\\/]/).pop()}:${line + 1}:${character + 1} TS${d.code} ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`;
  });
  ok(mine.length === 0, `${mine.length} type error(s):\n       ${lines.join("\n       ")}`);
  const checked = program.getSourceFiles().filter((f) => norm(f.fileName).includes("/supabase/functions/")).length;
  ok(checked >= FILES.length + 2, "the program must include the function's files and the transport they import");
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n6. config.toml and the deploy workflow");

await test("config.toml turns the gateway check off for this function only", () => {
  const toml = read("supabase/config.toml");
  const at = toml.indexOf("[functions.topic-tagger]");
  ok(at >= 0, "config.toml has no [functions.topic-tagger] block");
  ok(/^\s*verify_jwt = false\b/.test(toml.slice(at + "[functions.topic-tagger]".length, at + 80)), "pg_cron cannot present a JWT: verify_jwt must be false here");
  for (const block of ["[functions.ai-pdf-import]"]) {
    const i = toml.indexOf(block);
    ok(i >= 0 && toml.slice(i, i + 80).includes("verify_jwt = true"), `${block} must keep its gateway check`);
  }
  // Four blocks: ai-pdf-import, topic-tagger, (since the exam groups
  // feature) exam-group-suggest, and (since the answer-key upload, 2026-12-17)
  // answer-key-extract; the last two have their own suites. parse-pdf's block
  // went with the function on 2026-12-09.
  eq((toml.match(/^\[functions\./gm) ?? []).length, 4, "one block was appended by the tagger, one by exam-group-suggest and one by answer-key-extract; nothing else changed");
  ok(/#[^\n]*x-tagger-secret/.test(toml.slice(0, at)), "the block's comment says how a request is authenticated instead");
});

await test("the deploy workflow pins the .env project, deploys without the gateway check, and proves the build", () => {
  const yml = read(".github/workflows/deploy-topic-tagger.yml");
  const ref = /SUPABASE_PROJECT_REF:\s*([a-z0-9]+)/.exec(yml)?.[1];
  ok(ref, "the workflow must pin SUPABASE_PROJECT_REF");
  eq(ref, /SUPABASE_PROJECT_REF:\s*([a-z0-9]+)/.exec(read(".github/workflows/deploy-ai-pdf-import.yml"))?.[1], "same project as the importer's workflow");
  let envUrl = null;
  try {
    envUrl = /VITE_SUPABASE_URL\s*=\s*"?https:\/\/([a-z0-9]+)\.supabase\.co/.exec(read(".env"))?.[1] ?? null;
  } catch {
    envUrl = null;
  }
  if (envUrl) eq(ref, envUrl, "the workflow must deploy to the project in .env — config.toml names a different one");
  lacks(yml, /project_id = "([a-z0-9]+)"/.exec(read("supabase/config.toml"))?.[1] ?? "\u0000", "config.toml's project is the wrong one");
  // --remote, not --project-ref: CLI v3 deprecated the old flag and v4 removes it,
  // and the job installs `version: latest`.
  // --use-api --yes: the command that deployed the function for the first time.
  // CLI v3 wants a confirmation before it changes a hosted project, and a runner
  // cannot answer a prompt — without --yes the job stops and deploys nothing.
  has(yml, 'supabase functions deploy topic-tagger --remote="$SUPABASE_PROJECT_REF" --no-verify-jwt --use-api --yes');
  lacks(yml, 'deploy topic-tagger --project-ref', "the deprecated flag would break the job on CLI v4");
  has(yml, '- "supabase/functions/topic-tagger/**"');
  has(yml, '- "supabase/functions/ai-pdf-import/gemini.ts"', "the transport is imported: a change to it changes this function");
  has(yml, '- "src/lib/questionPreview.js"', "content.ts imports it: a change to it changes this function");
  has(yml, '- ".github/workflows/deploy-topic-tagger.yml"');
  ok(!/^\s*- "supabase\/config\.toml"/m.test(yml), "config.toml must not trigger this job — the importer's workflow already fires on it");
  has(yml, "x-topic-tagger-version");
  has(yml, `grep -oP 'const FUNCTION_VERSION = "\\K[^"]+' supabase/functions/topic-tagger/index.ts`);
  lacks(yml, "secrets.SUPABASE_ACCESS_TOKEN == ''", "a step's if: cannot read the secrets context");
  lacks(yml, "GEMINI_API_KEY", "Gemini keys live in Supabase secrets, not in CI");
  lacks(yml, "SUPABASE_ANON_KEY", "verify_jwt is off: the version check needs no key");
  has(yml, "group: deploy-topic-tagger");
});

await test("every file the function imports from outside its folder is a deploy trigger", () => {
  const yml = read(".github/workflows/deploy-topic-tagger.yml");
  const outside = new Set();
  for (const file of FILES) {
    for (const m of CODE[file].matchAll(/from\s+["'](\.\.\/[^"']+)["']/g)) {
      outside.add(join(FN_DIR, m[1]).replace(/\\/g, "/"));
    }
  }
  eq([...outside].sort(), ["src/lib/questionPreview.js", "supabase/functions/ai-pdf-import/gemini.ts"]);
  for (const path of outside) has(yml, `- "${path}"`, `${path} is imported but does not trigger a deploy`);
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
