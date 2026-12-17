/**
 * ctAskFunction.mjs — the REAL edge function custom-test-ask
 * (supabase/functions/custom-test-ask/index.ts), run in this process against a
 * test world (helpers/customTestsWorld.mjs).
 *
 * Supabase runs the function on Deno, and it calls Google. Here its three
 * outside things are stand-ins and everything else is the function's own code:
 *   - Deno:        env.get reads `fn.env`; serve() hands us the handler.
 *   - supabase-js: createClient hands out the WORLD's clients — the caller's
 *                  (ct_ask_begin, admin_ct_ask_stats run under the caller's
 *                  token, in the real SQL) and the service role's
 *                  (ct_ask__finish).
 *   - Google:      requests to generativelanguage.googleapis.com are answered
 *                  from a script, never sent. Every other fetch goes through.
 *
 *   const fn = await loadAskFunction(world);
 *     Also scripts world.functions for "custom-test-ask" (unless
 *     { handle: false }), so supabase.functions.invoke in a screen under test
 *     reaches the real function.
 *     options.env: extra or replaced secrets ({ CT_ASK_API_KEY: "…" });
 *                  a value of undefined removes one.
 *
 *   fn.gemini.answers.push({ form: { intent: "build", questions: 20 } });
 *     Google's next answers, first in first out. One of:
 *       { form }                    200, the model's JSON is this form
 *       { status, body, headers }   this HTTP answer (body: an object or text)
 *       { network: true }           the connection drops
 *       { hang: true }              no answer until the function gives up
 *     and any of them with { wait: ms } first. With nothing queued Google
 *     answers DEFAULT_FORM ({ intent: "build" }: nothing more understood).
 *   fn.gemini.answer = (asked, n) => answer | undefined
 *     asked for every request before the queue; undefined falls through to it.
 *   fn.gemini.seen     [{ url, model, key, body }]  what the function asked
 *
 *   await fn.invoke("studentA", body)   a Response: one POST as that seeded user
 *                                       ("guest": the public key alone), with
 *                                       no functions client in between
 *   await fn.fresh({ env })             a new copy of the function: no key
 *                                       resting, nothing remembered
 *   fn.close()                          puts fetch and Deno back, un-scripts
 *                                       world.functions
 *
 * One at a time in a process: Deno, fetch and the client factory are global.
 * The keys in `env` are made up; none is ever sent anywhere.
 */
import { createRequire } from "node:module";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

export const ASK_FUNCTION_NAME = "custom-test-ask";
export const ASK_FUNCTION_URL = "http://customtestsworld.local/functions/v1/custom-test-ask";
export const GEMINI_URL = "https://generativelanguage.googleapis.com/";
export const DEFAULT_FORM = { intent: "build" };

/** Google's 200 around a form (or around raw text, to script a reply that is not JSON). */
export const geminiBody = (form, extra = {}) => ({
  candidates: [{ content: { parts: [{ text: typeof form === "string" ? form : JSON.stringify(form) }], role: "model" }, finishReason: "STOP" }],
  usageMetadata: { promptTokenCount: 1800, candidatesTokenCount: 60, thoughtsTokenCount: 12 },
  modelVersion: "gemini-3.5-flash-lite-preview-001",
  ...extra,
});

let active = null;

export async function loadAskFunction(world, options = {}) {
  if (active) throw new Error("loadAskFunction: one at a time in a process — close() the other first");
  if (!world?.serviceKey || typeof world.clientForToken !== "function" || typeof world.serviceClient !== "function") {
    throw new Error("loadAskFunction: a world from createWorld()");
  }
  const { build } = createRequire(import.meta.url)("esbuild");
  const dir = mkdtempSync(join(tmpdir(), "ct-ask-fn-"));
  const stub = join(dir, "supabase-stub.mjs");
  writeFileSync(stub, "export const createClient = (...args) => globalThis.__ctAskCreateClient(...args);\n");
  const bundle = join(dir, "index.mjs");
  await build({
    entryPoints: [resolve(ROOT, "supabase/functions", ASK_FUNCTION_NAME, "index.ts")],
    bundle: true,
    format: "esm",
    platform: "neutral",
    outfile: bundle,
    logLevel: "silent",
    plugins: [
      {
        name: "supabase-stub",
        setup(b) {
          b.onResolve({ filter: /^https:\/\/esm\.sh\/@supabase\/supabase-js/ }, () => ({ path: stub }));
        },
      },
    ],
  });

  const env = {
    SUPABASE_URL: "http://customtestsworld.local",
    SUPABASE_ANON_KEY: world.anonKey,
    SUPABASE_SERVICE_ROLE_KEY: world.serviceKey,
    GEMINI_API_KEY: "made-up-key-primary",
    GEMINI_API_KEY_FALLBACK: "made-up-key-fallback",
  };
  const setEnv = (patch) => {
    for (const [k, v] of Object.entries(patch ?? {})) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
  };
  setEnv(options.env);

  const gemini = { answers: [], answer: null, seen: [] };
  const kept = {
    hadDeno: Object.prototype.hasOwnProperty.call(globalThis, "Deno"),
    Deno: globalThis.Deno,
    fetch: globalThis.fetch,
    hadFactory: Object.prototype.hasOwnProperty.call(globalThis, "__ctAskCreateClient"),
    factory: globalThis.__ctAskCreateClient,
  };
  let handler = null;
  let loads = 0;

  globalThis.Deno = {
    env: { get: (name) => env[name] },
    serve: (h) => {
      handler = h;
    },
  };
  const bearerOf = (opts) => String(opts?.global?.headers?.Authorization ?? "").replace(/^Bearer\s+/i, "");
  globalThis.__ctAskCreateClient = (_url, key, opts) => (key === world.serviceKey ? world.serviceClient() : world.clientForToken(bearerOf(opts)));
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input?.url ?? input);
    if (!url.startsWith(GEMINI_URL)) return kept.fetch(input, init);
    let body = null;
    try {
      body = typeof init.body === "string" ? JSON.parse(init.body) : null;
    } catch {
      // not JSON: kept as null
    }
    const headers = new Headers(init.headers ?? {});
    const asked = {
      url,
      model: /\/models\/([^:/?]+):generateContent/.exec(url)?.[1] ?? null,
      key: headers.get("x-goog-api-key"),
      body,
    };
    gemini.seen.push(asked);
    let answer = typeof gemini.answer === "function" ? await gemini.answer(asked, gemini.seen.length) : undefined;
    if (answer === undefined) answer = gemini.answers.length ? gemini.answers.shift() : {};
    if (answer?.wait) await new Promise((r) => setTimeout(r, answer.wait));
    if (answer?.hang) {
      return new Promise((_, reject) => {
        const abort = () => reject(Object.assign(new Error("This operation was aborted"), { name: "AbortError" }));
        if (init.signal?.aborted) abort();
        else init.signal?.addEventListener("abort", abort, { once: true });
      });
    }
    if (answer?.network) throw new TypeError("fetch failed");
    const payload = answer?.body ?? geminiBody(answer?.form ?? DEFAULT_FORM);
    return new Response(typeof payload === "string" ? payload : JSON.stringify(payload), {
      status: answer?.status ?? 200,
      headers: { "content-type": "application/json", ...(answer?.headers ?? {}) },
    });
  };

  async function fresh(over = {}) {
    setEnv(over.env);
    handler = null;
    await import(`${pathToFileURL(bundle).href}?load=${++loads}`);
    if (typeof handler !== "function") throw new Error(`${ASK_FUNCTION_NAME}: index.ts registered no handler`);
    return fn;
  }

  const unhandle =
    options.handle === false ? () => {} : world.functions.handle(ASK_FUNCTION_NAME, ({ request }) => handler(request));

  const fn = {
    name: ASK_FUNCTION_NAME,
    env,
    gemini,
    fresh,
    /** The function's handler, as Deno.serve got it. */
    handler: (request) => handler(request),
    /** One POST as a seeded user ("guest": the public key alone). `body`: an object, or text as it is. */
    invoke(userKey, body, init = {}) {
      const token = userKey !== "guest" && world.users?.[userKey] ? world.tokenOf(userKey) : world.anonKey;
      return handler(
        new Request(ASK_FUNCTION_URL, {
          method: init.method ?? "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, apikey: world.anonKey, ...(init.headers ?? {}) },
          body: (init.method ?? "POST") === "POST" ? (typeof body === "string" ? body : JSON.stringify(body ?? {})) : undefined,
          signal: init.signal,
        })
      );
    },
    close() {
      if (active !== fn) return;
      active = null;
      unhandle();
      globalThis.fetch = kept.fetch;
      if (kept.hadDeno) globalThis.Deno = kept.Deno;
      else delete globalThis.Deno;
      if (kept.hadFactory) globalThis.__ctAskCreateClient = kept.factory;
      else delete globalThis.__ctAskCreateClient;
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // a temp folder left behind harms nothing
      }
    },
  };
  active = fn;
  await fresh();
  return fn;
}
