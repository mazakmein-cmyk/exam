// supabase/functions/topic-tagger/keys.ts
//
// Which Gemini key the next request goes out on, and how long a key that just
// refused stays out of the rotation.
//
// The transport itself is ai-pdf-import's gemini() — imported, never copied —
// called with allowFallback = false: ONE key per request. The walk to the next
// key is done here instead, because the tagger has to RECORD each refusal:
//
//   • gemini.ts remembers a resting key in its isolate, and that memory is
//     shared with nothing. The tagger is woken once a minute by pg_cron and
//     cannot count on a warm isolate, so its memory of resting keys lives in
//     the database (topic_tagger_key_rest) — every refusal is written there,
//     and every run starts from what the previous runs learned.
//   • New work is spread round-robin: each logical call opens one key further
//     along the chain, so four keys on four Google projects are four quotas
//     rather than one busy key and three spares.
//
// No Deno, no fetch, no clock of its own: the transport, the clock and the
// rest-store are handed in, so the Node tests drive this file with scripted
// fakes. (geminiTransport() at the bottom binds the real gemini(); that
// function reads its keys from Deno.env and calls the global fetch, which is
// what a test stubs when it wants the real transport in the loop.)

import { configuredSlots, gemini, shouldTryNextKey } from "../ai-pdf-import/gemini.ts";
import type { GeminiError, GeminiResult, KeySlot } from "../ai-pdf-import/gemini.ts";

export type { GeminiError, GeminiResult, KeySlot };

/** One request on one key with one deadline. A timeout comes back as status 408. */
export interface GeminiTransport {
  /** The slots that hold a key, in chain order. */
  configuredSlots(): KeySlot[];
  /**
   * `path` is appended to the Gemini base URL. A successful `res` is UNREAD
   * (the caller reads the body); a failed one is already consumed — read `error`.
   */
  call(
    path: string,
    init: { method?: string; body?: unknown },
    slot: KeySlot,
    timeoutMs: number
  ): Promise<GeminiResult>;
}

/** The production transport: ai-pdf-import's gemini(), pinned to the one key asked for. */
export function geminiTransport(): GeminiTransport {
  return {
    configuredSlots,
    call: (path, init, slot, timeoutMs) => gemini(path, init, slot, false, timeoutMs),
  };
}

// ─── How long a refusal keeps a key out ──────────────────────────────────────

const MINUTE = 60_000;
export const REST_DAILY_MS = 4 * 60 * MINUTE;
export const REST_MIN_MS = MINUTE;
export const REST_MAX_MS = 15 * MINUTE;
export const REST_KEY_PROBLEM_MS = 30 * MINUTE;

/**
 * The rest a refusal earns, or null when the refusal is not about the key.
 *
 *   429, daily quota   4 h — it is not coming back before Google's midnight;
 *   429, otherwise     what Google's RetryInfo says, held between 1 and 15 min;
 *   401 / 403 / 400 "API key not valid"   30 min — a human has to fix the key.
 *
 * Same table as ai-pdf-import's in-isolate cooldown (which is private to that
 * module); a 5xx or a timeout is the model's or the network's problem and
 * rests nothing.
 */
export function restMsFor(err: GeminiError): number | null {
  if (err.status === 429) {
    if (/per_?day|daily|perday/i.test(err.quotaId ?? "")) return REST_DAILY_MS;
    return Math.max(REST_MIN_MS, Math.min(REST_MAX_MS, err.retryAfterMs ?? 0));
  }
  if (err.status === 401 || err.status === 403) return REST_KEY_PROBLEM_MS;
  if (err.status === 400 && shouldTryNextKey(err)) return REST_KEY_PROBLEM_MS;
  return null;
}

/** A refusal in a few words, for the rest row and the run note. */
export function describeRefusal(err: GeminiError, model?: string | null): string {
  const text =
    `${err.status}` +
    (err.reason ? ` ${err.reason}` : "") +
    (err.quotaId ? ` (${err.quotaId})` : "") +
    (model ? ` on ${model}` : "") +
    (err.message ? `: ${err.message}` : "");
  return text.length > 200 ? text.slice(0, 199) + "…" : text;
}

// ─── The ring ────────────────────────────────────────────────────────────────

/** Where rests are persisted. In production: the tagger's db object. */
export interface KeyRestStore {
  restKey(slot: string, seconds: number, reason: string): Promise<void>;
  clearKey(slot: string): Promise<void>;
}

export type KeyRing = {
  /** Every slot that holds a key, chain order. */
  readonly configured: KeySlot[];
  /** Configured slots that are not resting right now. */
  usable(): KeySlot[];
  /**
   * The next key for a request: the first usable slot at or after the ring's
   * position that `allowed` accepts, or null when there is none.
   */
  pick(allowed?: (slot: KeySlot) => boolean): KeySlot | null;
  /** Move the ring's position one key on — once per logical call. */
  advance(): void;
  /** `slot` refused for a reason that is about the key: rest it here and in the database. */
  rest(slot: KeySlot, ms: number, reason: string): Promise<void>;
  /** `slot` answered: clear its rest row, if it had one. */
  answered(slot: KeySlot): Promise<void>;
  /** When the first resting key comes back (ms epoch), or null when none rests. */
  earliestRestEnd(): number | null;
  /** How many rests this ring started in this run. */
  restsStarted(): number;
};

export function createKeyRing(opts: {
  configured: KeySlot[];
  /** Rest rows as begin_run returned them. */
  resting: { slot: string; until: string }[];
  now: () => number;
  store: KeyRestStore;
  /** Starting position; a run passes the minute it started in, so runs do not all open on 'primary'. */
  seed?: number;
  log?: (line: string) => void;
}): KeyRing {
  const { configured, now, store } = opts;
  const log = opts.log ?? (() => {});
  const restUntil = new Map<KeySlot, number>();
  // Slots with a row in topic_tagger_key_rest that this run knows of — the only
  // ones a success has anything to clear.
  const hasRow = new Set<KeySlot>();
  let position = Math.abs(Math.trunc(opts.seed ?? 0));
  let started = 0;

  for (const row of opts.resting) {
    const slot = row.slot as KeySlot;
    if (!configured.includes(slot)) continue;
    const until = Date.parse(row.until);
    if (!Number.isFinite(until)) continue;
    hasRow.add(slot);
    if (until > (restUntil.get(slot) ?? 0)) restUntil.set(slot, until);
  }

  const isResting = (slot: KeySlot) => (restUntil.get(slot) ?? 0) > now();

  return {
    configured,

    usable: () => configured.filter((slot) => !isResting(slot)),

    pick(allowed) {
      const n = configured.length;
      for (let i = 0; i < n; i++) {
        const slot = configured[(position + i) % n];
        if (isResting(slot)) continue;
        if (allowed && !allowed(slot)) continue;
        return slot;
      }
      return null;
    },

    advance() {
      position = (position + 1) % 1_000_000;
    },

    async rest(slot, ms, reason) {
      const until = now() + ms;
      if (until > (restUntil.get(slot) ?? 0)) restUntil.set(slot, until);
      hasRow.add(slot);
      started++;
      const seconds = Math.max(1, Math.ceil(ms / 1000));
      log(`resting the ${slot} key for ${seconds}s: ${reason}`);
      try {
        await store.restKey(slot, seconds, reason);
      } catch (e) {
        // The rest still holds for this run. Losing the row only means the next
        // run rediscovers the refusal — it must not cost this run its work.
        log(`could not record the rest of the ${slot} key: ${e instanceof Error ? e.message : String(e)}`);
      }
    },

    async answered(slot) {
      if (!hasRow.has(slot)) return;
      // Calls run in parallel: a reply to a request that left BEFORE this key
      // was rested says nothing about the rest. Only a key whose rest has run
      // out, and which then answers, has a stale row to clear.
      if (isResting(slot)) return;
      hasRow.delete(slot);
      restUntil.delete(slot);
      try {
        await store.clearKey(slot);
      } catch (e) {
        log(`could not clear the rest of the ${slot} key: ${e instanceof Error ? e.message : String(e)}`);
      }
    },

    earliestRestEnd() {
      let first: number | null = null;
      for (const slot of configured) {
        const until = restUntil.get(slot) ?? 0;
        if (until > now() && (first === null || until < first)) first = until;
      }
      return first;
    },

    restsStarted: () => started,
  };
}
