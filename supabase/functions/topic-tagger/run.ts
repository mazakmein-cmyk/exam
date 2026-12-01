// supabase/functions/topic-tagger/run.ts
//
// One run of the tagger: take the single-flight lease, claim due questions,
// classify them, write the results, and ALWAYS close the run — whatever
// happened in between.
//
//   begin = db.beginRun(trigger)            not ok → someone else is running,
//                                           or tagging is off / paused: return
//   try
//     db.reconcile(500)                     queue anything untagged and unqueued
//     daily call budget used?               → pause until 08:05 UTC
//     every key resting?                    → pause until the first one is back
//     which models?                         env → persisted chain → discovery → static
//     a PDF import is running?              → lite models only, or pause 2 min
//     while time, calls and keys remain
//        claim → classify → apply → release what was not attempted
//   finally
//     release anything still held, db.finishRun(stats, state)
//
// THE BUDGET. A run has RUN_BUDGET_MS (95 s) from its first line, measured on
// the injected clock — or less, when the caller says so: the platform's 150 s
// wall clock is the life of a WORKER, and a warm worker that takes a second
// request has already spent part of it (budgetForWorker, deps.budgetMs). A
// Gemini call is started only while more than CALL_TIMEOUT_MS + 10 s of the
// budget is left, and each call carries its own CALL_TIMEOUT_MS deadline, so
// the last call ends with ten seconds to spare for the database. Work that was
// claimed and not attempted is handed back (db.release) — a lease is never
// left to expire on its own if this code can still run.
//
// EVERYTHING FROM OUTSIDE IS INJECTED — the database object, the Gemini
// transport, the env reader, the clock, fetch — so the Node tests run this
// file as it is:
//
//   runOnce(db, "cron", { gemini, env, now, fetch, log })
//
// Each dep has a production default (see RunDeps), so `runOnce(db, trigger)`
// is a complete call. Left out, `gemini` is ai-pdf-import's transport, which
// reads its keys from Deno.env and calls the global fetch; a test that wants
// THAT in the loop sets `globalThis.Deno = { env: { get } }` and
// `globalThis.fetch` before calling.

import { classifyUnits, settle } from "./classify.ts";
import type { ClassifyContext, WRoot } from "./classify.ts";
import type { RunStats, StatePatch, TaggerDb } from "./db.ts";
import { createKeyRing, geminiTransport } from "./keys.ts";
import type { GeminiTransport, KeySlot } from "./keys.ts";
import { STATIC_CHAIN, chainFromEnv, createCaller, discoverChain, sidelined, storedChain, tidyNotes } from "./models.ts";
import type { Caller, ModelNotes, StoredChain } from "./models.ts";

export type EnvReader = (name: string) => string | undefined;

export type RunDeps = {
  /** One Gemini request on one key. Default: ai-pdf-import's gemini(). */
  gemini?: GeminiTransport;
  /** Reads a TOPIC_TAGGER_* knob. Default: every knob at its default. */
  env?: EnvReader;
  /** Milliseconds since the epoch. Default: Date.now. */
  now?: () => number;
  /** Used ONLY to download a question image when Gemini refuses its URL. Default: the global fetch. */
  fetch?: (input: string, init?: { signal?: AbortSignal }) => Promise<Response>;
  log?: (line: string) => void;
  /**
   * A ceiling on the run budget, for a caller that knows this worker has less
   * time left than TOPIC_TAGGER_RUN_BUDGET_MS allows (see budgetForWorker).
   * Default: the knob alone.
   */
  budgetMs?: number;
};

// ─── Knobs (SPEC 5.2) — all optional, read per invocation ────────────────────

export type Knobs = {
  batch: number;
  image_batch: number;
  claim: number;
  max_calls: number;
  daily_calls: number;
  call_timeout_ms: number;
  run_budget_ms: number;
  parallel: number;
  yield_to_imports: boolean;
  confirm_new: boolean;
};

/** The effective values: the default where a secret is unset or unusable, clamped to what the platform allows. */
export function readKnobs(env: EnvReader): Knobs {
  const int = (name: string, fallback: number, min: number, max: number): number => {
    const raw = env(name);
    const n = raw === undefined || raw === null || String(raw).trim() === "" ? NaN : Number(raw);
    if (!Number.isFinite(n) || n <= 0) return fallback;
    return Math.min(max, Math.max(min, Math.trunc(n)));
  };
  const flag = (name: string, fallback: boolean): boolean => {
    const raw = String(env(name) ?? "").trim().toLowerCase();
    if (["off", "0", "false", "no"].includes(raw)) return false;
    if (["on", "1", "true", "yes"].includes(raw)) return true;
    return fallback;
  };
  return {
    batch: int("TOPIC_TAGGER_BATCH", 20, 1, 50),
    image_batch: int("TOPIC_TAGGER_IMAGE_BATCH", 6, 1, 16),
    claim: int("TOPIC_TAGGER_CLAIM", 60, 1, 300),
    max_calls: int("TOPIC_TAGGER_MAX_CALLS", 12, 1, 100),
    daily_calls: int("TOPIC_TAGGER_DAILY_CALLS", 1500, 1, 1_000_000),
    call_timeout_ms: int("TOPIC_TAGGER_CALL_TIMEOUT_MS", 40_000, 3_000, 120_000),
    // The platform's wall clock is 150 s; nothing above 140 s can be honoured.
    run_budget_ms: int("TOPIC_TAGGER_RUN_BUDGET_MS", 95_000, 10_000, 140_000),
    parallel: int("TOPIC_TAGGER_PARALLEL", 3, 1, 8),
    yield_to_imports: flag("TOPIC_TAGGER_YIELD_TO_IMPORTS", true),
    confirm_new: flag("TOPIC_TAGGER_CONFIRM_NEW", true),
  };
}

const MINUTE = 60_000;
const RECONCILE_LIMIT = 500;
const LEASE_SECONDS = 300;
/** The single-flight lease outlives the run budget by this much, so a killed isolate frees the slot soon. */
const LEASE_SLACK_SECONDS = 45;
/** Time kept back after the last possible Gemini call for apply / release / finish. */
const SAFETY_MS = 10_000;
const DISCOVERY_BUDGET_MS = 12_000;
/** Claim → classify → apply rounds in one run. The time and call budgets end a run long before this. */
const MAX_ROUNDS = 8;
const YIELD_PAUSE_MS = 2 * MINUTE;
const NO_KEY_PAUSE_MS = 10 * MINUTE;
const OUTAGE_PAUSE_MS = 5 * MINUTE;

/** The platform's wall clock on the free plan (400 s on a paid one). It is the life of a WORKER. */
export const WALL_CLOCK_MS = 150_000;
/** Kept back at the end of a worker's life: finish_run, and a clock that was started a moment late. */
const WALL_CLOCK_MARGIN_MS = 15_000;
/** A shortened run is worth opening only if it can start Gemini calls for at least this long. */
const MIN_CALL_WINDOW_MS = 20_000;

/**
 * The budget a run may have on a worker that is already `ageMs` old — or null
 * when the worker is too old for a run worth opening.
 *
 * The wall clock belongs to the worker, not to a request, and a warm worker
 * serves more than one: a tick that lands on a worker a minute old has ninety
 * seconds before the platform stops it, not a hundred and fifty. A run cut off
 * there leaves its row open and its Gemini calls uncounted, so a run is given
 * no more than what is left of the worker it runs on. A young worker gets
 * exactly what the knobs say. An older one gets the remainder if a call can
 * still start in it (whyStop wants CALL_TIMEOUT_MS + 10 s in hand); otherwise
 * the work is left to the next request, which finds a younger worker.
 */
export function budgetForWorker(knobs: Knobs, ageMs: number, wallClockMs: number = WALL_CLOCK_MS): number | null {
  const whole = Math.min(knobs.run_budget_ms, wallClockMs - WALL_CLOCK_MARGIN_MS);
  const left = wallClockMs - WALL_CLOCK_MARGIN_MS - Math.max(0, ageMs);
  if (left >= whole) return whole;
  return left >= knobs.call_timeout_ms + SAFETY_MS + MIN_CALL_WINDOW_MS ? Math.floor(left) : null;
}

/**
 * The next 08:05 UTC. Google's free-tier day turns over at midnight Pacific;
 * the database counts "today" from 08:00 UTC (a fixed offset, no tz database),
 * and five minutes of slack keep a run from waking a moment too early.
 */
export function nextDailyReset(nowMs: number): number {
  const d = new Date(nowMs);
  let at = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 8, 5, 0, 0);
  if (at <= nowMs) at += 24 * 60 * MINUTE;
  return at;
}

export type RunSummary =
  | { started: false; reason: string; until: string | null }
  | { started: true; run_id: string; stats: RunStats; state: StatePatch };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const clip = (text: string, max: number) => (text.length > max ? text.slice(0, max - 1) + "…" : text);
const iso = (ms: number) => new Date(ms).toISOString();

export async function runOnce(db: TaggerDb, trigger: string, deps: RunDeps = {}): Promise<RunSummary> {
  const env: EnvReader = deps.env ?? (() => undefined);
  const now = deps.now ?? (() => Date.now());
  const log = deps.log ?? (() => {});
  const fetchImage = deps.fetch ?? ((input: string, init?: { signal?: AbortSignal }) => fetch(input, init));
  const knobs = readKnobs(env);
  // What the knob says, unless the caller knows this worker has less than that left.
  const cap = deps.budgetMs;
  const budgetMs = typeof cap === "number" && cap > 0 ? Math.min(knobs.run_budget_ms, cap) : knobs.run_budget_ms;
  const startedAt = now();
  const timeLeft = () => budgetMs - (now() - startedAt);

  const begin = await db.beginRun(trigger, Math.ceil(budgetMs / 1000) + LEASE_SLACK_SECONDS);
  if (!begin.ok) return { started: false, reason: begin.reason, until: begin.until ?? null };
  const run = begin;
  const runId = run.run_id;

  const stats: RunStats = {
    claimed: 0,
    tagged: 0,
    inherited: 0,
    failed: 0,
    released: 0,
    new_nodes: 0,
    gemini_calls: 0,
    models: [],
    note: null,
    error: null,
  };
  const state: StatePatch = {};
  // unit key → the question ids this run still holds a lease on. A unit leaves
  // when its result is applied or it is released; whatever is left at the end
  // is released in `finally`.
  const held = new Map<string, string[]>();
  const remarks: string[] = [];
  const extra = { remapped: 0, empty: 0, rejected: 0, keptManual: 0, notReal: 0 };
  const flow: {
    /** How the claim loop ended, in words. */
    ending: string;
    pause: { until: number; reason: string } | null;
    /** The run reached its own conclusion (no exception): its view of the pause is authoritative. */
    decided: boolean;
    caller: Caller | null;
    chain: string[];
  } = { ending: "", pause: null, decided: false, caller: null, chain: [] };
  const modelNotes: ModelNotes = {};
  for (const [model, note] of Object.entries(run.model_notes ?? {})) {
    if (note && typeof note === "object") modelNotes[model] = { ...note };
  }

  async function work(): Promise<void> {
    await db.reconcile(RECONCILE_LIMIT);

    if (run.calls_today >= knobs.daily_calls) {
      flow.pause = { until: nextDailyReset(now()), reason: "daily call budget used" };
      return;
    }

    // ── Keys ────────────────────────────────────────────────────────────────
    const transport = deps.gemini ?? geminiTransport();
    let configured: KeySlot[];
    try {
      configured = transport.configuredSlots();
    } catch (e) {
      throw new Error(`could not read the Gemini keys: ${message(e)}`);
    }
    if (!configured.length) {
      flow.pause = {
        until: now() + NO_KEY_PAUSE_MS,
        reason: "no Gemini key is configured (set GEMINI_API_KEY in the function's secrets)",
      };
      return;
    }
    const ring = createKeyRing({
      configured,
      resting: run.key_rest,
      now,
      store: db,
      seed: Math.floor(startedAt / MINUTE),
      log,
    });
    const restIfNoKey = (): boolean => {
      if (ring.usable().length) return false;
      flow.pause = { until: ring.earliestRestEnd() ?? now() + MINUTE, reason: "all Gemini keys resting" };
      return true;
    };
    if (restIfNoKey()) return;

    // ── Models ──────────────────────────────────────────────────────────────
    const fromEnv = chainFromEnv(env("TOPIC_TAGGER_MODEL_CHAIN"));
    const stored = fromEnv ? null : storedChain(run.model_chain, now());
    let chain: string[];
    if (fromEnv) chain = fromEnv;
    else if (stored) chain = stored;
    else {
      const found = await discoverChain(transport, ring.usable(), { now, budgetMs: DISCOVERY_BUDGET_MS });
      const persisted: StoredChain =
        "models" in found
          ? { models: found.models, discovered_at: iso(now()), source: "discovered" }
          : { models: STATIC_CHAIN.slice(), discovered_at: iso(now()), source: "static" };
      if (!("models" in found)) {
        remarks.push(`model list unavailable (${clip(found.error, 80)}), using the built-in chain`);
      }
      chain = persisted.models;
      state.model_chain = persisted;
    }

    // The whole chain, not the lite-only one below: the notes of every model in
    // it are kept when the run writes them back.
    flow.chain = chain;

    // ── A PDF import is using the Flash quota right now ─────────────────────
    if (run.import_active && knobs.yield_to_imports) {
      // Lite models have a quota of their own, so the tagger may carry on with
      // those. Without one that works, it waits: the creator watching an import
      // matters more than a tag that can land two minutes later.
      const lite = chain.filter((model) => model.includes("-lite"));
      if (!lite.some((model) => !sidelined(modelNotes, model, now()))) {
        flow.pause = { until: now() + YIELD_PAUSE_MS, reason: "yielding to a PDF import" };
        return;
      }
      chain = lite;
      remarks.push("a PDF import is running: lite models only");
    }

    const maxCalls = Math.min(knobs.max_calls, knobs.daily_calls - run.calls_today);
    const model = createCaller({
      transport,
      ring,
      chain,
      notes: modelNotes,
      now,
      maxCalls: () => maxCalls,
      callTimeoutMs: knobs.call_timeout_ms,
      fetchImage,
      log,
    });
    flow.caller = model;

    const whyStop = (): string | null => {
      if (timeLeft() <= knobs.call_timeout_ms + SAFETY_MS) return "run budget used";
      if (model.stats.calls >= maxCalls) {
        return maxCalls < knobs.max_calls ? "daily call budget used" : `call budget used (${maxCalls} requests)`;
      }
      if (!ring.usable().length) return "all Gemini keys resting";
      return null;
    };

    const ctx: ClassifyContext = {
      loadTree: (rootId) => db.tree(rootId),
      trees: new Map<string, WRoot>(),
      callModel: (req) => model.call(req),
      canCall: () => whyStop() === null,
      otherModelAvailable: model.otherModelAvailable,
      unreadable: model.unreadable,
      batch: knobs.batch,
      imageBatch: knobs.image_batch,
      parallel: knobs.parallel,
      confirmNew: knobs.confirm_new,
      log,
    };

    for (let round = 1; ; round++) {
      const stop = whyStop();
      if (stop) {
        flow.ending = stop;
        break;
      }
      if (round > MAX_ROUNDS) {
        flow.ending = "round limit reached";
        break;
      }
      const claim = await db.claim(runId, knobs.claim, LEASE_SECONDS);
      stats.inherited += claim.inherited;
      extra.remapped += claim.remapped;
      extra.empty += claim.skipped_empty;
      if (!claim.units.length) {
        flow.ending = round === 1 ? "nothing due" : "queue drained";
        break;
      }
      stats.claimed += claim.units.length;
      for (const unit of claim.units) held.set(unit.unit, unit.question_ids);

      const before = { ok: model.stats.ok, blocked: model.stats.blocked, infra: model.stats.infra };
      const outcome = await classifyUnits(claim.units, ctx);

      let placed = 0;
      if (outcome.results.length) {
        const reply = await db.apply(runId, outcome.results);
        for (const result of outcome.results) held.delete(result.unit);
        settle(outcome, reply);
        stats.tagged += reply.tagged;
        stats.failed += reply.failed;
        stats.new_nodes += reply.created_nodes;
        for (const row of reply.results) {
          if (row.status === "rejected") extra.rejected++;
          else if (row.status === "kept_manual") extra.keptManual++;
          // RunStats has no column for these (its shape is the SQL's), so the
          // note is where the owner learns that gibberish was set aside.
          else if (row.status === "tagged" && outcome.notReal.has(row.unit)) extra.notReal++;
        }
        placed = outcome.results.filter((result) => !("error" in result)).length;
      }
      if (outcome.unattempted.length) {
        await db.release(outcome.unattempted.flatMap((unit) => unit.question_ids));
        for (const unit of outcome.unattempted) held.delete(unit.unit);
        stats.released += outcome.unattempted.length;
      }

      if (placed > 0) continue;
      // Nothing was placed. Carry on only if the round was pure bookkeeping
      // (every unit failed on its own merits, so the queue moved); anything
      // else — Gemini not answering, work handed back — will not get better by
      // claiming more of the same.
      const troubled = model.stats.infra > before.infra;
      if (!troubled && outcome.unattempted.length === 0 && outcome.results.length > 0) continue;
      const silent = model.stats.ok === before.ok && model.stats.blocked === before.blocked;
      const lastWord = clip(model.stats.lastInfra || "no reply", 140);
      flow.ending =
        whyStop() ??
        (troubled && silent ? `Gemini is not answering (${lastWord})` : "no question could be placed this round");
      if (troubled && silent && ring.usable().length) {
        // An outage. Without a pause every tick would spend its calls on it, and
        // the daily budget would be gone by the time Gemini is back.
        flow.pause = { until: now() + OUTAGE_PAUSE_MS, reason: `Gemini is not answering: ${lastWord}` };
      }
      break;
    }
    restIfNoKey();
  }

  try {
    await work();
    flow.decided = true;
  } catch (e) {
    stats.error = clip(message(e), 500);
    log(`run ${runId} failed: ${stats.error}`);
    if (flow.caller && flow.caller.stats.calls > 0) {
      // Gemini was paid and the answers could not be saved (apply, release or
      // a later claim failed). Without a pause the next tick would pay for the
      // same units again, and the one after that, until the day's budget is gone.
      flow.pause = { until: now() + OUTAGE_PAUSE_MS, reason: `database error after Gemini calls: ${clip(stats.error, 140)}` };
      state.paused_until = iso(flow.pause.until);
      state.pause_reason = flow.pause.reason;
    }
  } finally {
    if (held.size) {
      // Claimed and never resolved (an exception in between): hand it back now
      // rather than leave it leased for five minutes.
      try {
        await db.release([...held.values()].flat());
        stats.released += held.size;
      } catch (e) {
        log(`could not release ${held.size} unit(s): ${message(e)}`);
      }
      held.clear();
    }
    if (flow.caller) {
      stats.gemini_calls = flow.caller.stats.calls;
      const used = Object.entries(flow.caller.stats.byModel).sort((a, b) => b[1] - a[1]);
      stats.models = used.map(([name]) => name);
      if (used.length) remarks.push(used.map(([name, n]) => `${name} ×${n}`).join(", "));
      if (flow.caller.notesChanged()) state.model_notes = tidyNotes(modelNotes, flow.chain, now());
    }
    if (extra.remapped) remarks.unshift(`remapped ${extra.remapped}`);
    if (extra.empty) remarks.unshift(`${extra.empty} empty`);
    if (extra.rejected) remarks.unshift(`${extra.rejected} sent back (exam or question changed mid-flight)`);
    if (extra.keptManual) remarks.unshift(`${extra.keptManual} kept as set by hand`);
    if (extra.notReal) remarks.unshift(extra.notReal === 1 ? "1 not a real question" : `${extra.notReal} not real questions`);
    const head = flow.pause ? `paused: ${flow.pause.reason}` : flow.ending;
    stats.note = clip([head, ...remarks].filter(Boolean).join(" · "), 400) || null;
    if (flow.decided) {
      // Every run that reached a decision states the pause afresh: a reason
      // left over from an earlier run would otherwise sit in the admin panel
      // long after it stopped being true.
      state.paused_until = flow.pause ? iso(flow.pause.until) : null;
      state.pause_reason = flow.pause ? flow.pause.reason : null;
    }
    try {
      await db.finishRun(runId, stats, state);
    } catch (e) {
      // Nothing left to tell the database with; running_until expires by itself.
      log(`could not finish run ${runId}: ${message(e)}`);
      if (!stats.error) stats.error = clip(`finish_run failed: ${message(e)}`, 500);
    }
  }
  return { started: true, run_id: runId, stats, state };
}
