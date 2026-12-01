// supabase/functions/topic-tagger/models.ts
//
// Which model answers, in which request shape, and what ONE logical call is.
//
// Everything Gemini taught the importer is assumed to be true here too (see
// ai-pdf-import/gemini.ts and docs/ai-pdf-import.md): a model exists on some
// keys and answers 404 on others, a model stalls for an hour and then serves
// again, an optional request field that worked last week is refused today.
// None of it could be tried against live Gemini when this was written, so no
// part of a request is load-bearing:
//
//   • no model name is hard-coded as THE model — the chain comes from
//     TOPIC_TAGGER_MODEL_CHAIN, else from the key's own model list, else from
//     a static list of five;
//   • responseSchema, thinkingConfig and responseMimeType sit on a LADDER: a
//     400 drops one field and tries again, and the rung that worked is
//     remembered per model, so a refusal degrades the request, not the run;
//   • a picture goes out as a URL first and as bytes only if the URL route is
//     refused.
//
// A logical call is at most MAX_HOPS requests inside one deadline. Each
// request is one key (keys.ts); what the refusal says decides the next hop:
//
//   429 / 401 / 403 / invalid key   rest that key (database), next key — except
//                                   a 403 that names a FILE, on a request whose
//                                   pictures went as URLs: the same key is asked
//                                   once more with the bytes before it is blamed
//   404                             not on this key: next key; on no key → the
//                                   model is dead for 6 h, next model
//   408 / 5xx                       next key once, then the model is slow for
//                                   10 min, next model
//   other 400                       next rung of the ladder (or bytes instead
//                                   of a URL); ladder exhausted → dead, next model
//
// Pure given a transport: no Deno, no network of its own.

import { shouldTryNextKey } from "../ai-pdf-import/gemini.ts";
import { describeRefusal, restMsFor } from "./keys.ts";
import type { GeminiResult, GeminiTransport, KeyRing, KeySlot } from "./keys.ts";

// deno-lint-ignore no-explicit-any
type Json = any;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Used only when the key's own model list cannot be read. */
export const STATIC_CHAIN = [
  "gemini-2.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-2.5-flash",
  "gemini-3.8-flash",
  "gemini-3-flash-preview",
];
export const CHAIN_CAP = 6;
/** A discovered chain is trusted for a day; the static fallback is re-checked after an hour. */
export const CHAIN_TTL_MS = 24 * HOUR;
export const STATIC_RETRY_MS = HOUR;
export const MODEL_DEAD_MS = 6 * HOUR;
export const MODEL_SLOW_MS = 10 * MINUTE;
/** A remembered rung (or "send bytes") is re-examined after a week: refusals do get fixed. */
export const SHAPE_MEMORY_MS = 7 * 24 * HOUR;
export const MAX_HOPS = 5;
export const LAST_RUNG = 3;
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
/** All the bytes one request may carry inline — the platform caps CPU at about 2 s. */
export const MAX_INLINE_BYTES = 8 * 1024 * 1024;
const MIN_HOP_MS = 2_000;

// ─── The chain ───────────────────────────────────────────────────────────────

export type ModelShape = { major: number; minor: number; lite: boolean; preview: boolean };

const MODEL_RE = /^gemini-(\d+)(?:\.(\d+))?-flash(-lite)?(-preview(?:-[a-z0-9.]+)*)?$/;
const NOT_A_TEXT_MODEL = ["image", "tts", "audio", "live", "embedding", "exp", "thinking"];

/**
 * `gemini-<version>-flash` or `gemini-<version>-flash-lite`, optionally a
 * preview. Everything else — pinned builds (-001), aliases (-latest), image /
 * audio / live / embedding variants — is not a candidate.
 */
export function parseModel(name: string): ModelShape | null {
  const id = String(name ?? "").replace(/^models\//, "");
  if (NOT_A_TEXT_MODEL.some((word) => id.includes(word))) return null;
  const m = MODEL_RE.exec(id);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2] ?? 0), lite: Boolean(m[3]), preview: Boolean(m[4]) };
}

/**
 * A `GET /models` listing → the chain: stable lite models newest first (they
 * are the cheapest and have the largest free quota), then stable flash models
 * newest first, then previews. Capped, because every extra model is another
 * hop a bad minute can waste.
 */
export function rankModels(listing: unknown): string[] {
  const seen = new Set<string>();
  const found: { id: string; shape: ModelShape }[] = [];
  for (const row of Array.isArray(listing) ? (listing as Json[]) : []) {
    const id = typeof row?.name === "string" ? row.name.replace(/^models\//, "") : "";
    if (!id || seen.has(id)) continue;
    const methods = row?.supportedGenerationMethods;
    if (!Array.isArray(methods) || !methods.includes("generateContent")) continue;
    const shape = parseModel(id);
    if (!shape) continue;
    seen.add(id);
    found.push({ id, shape });
  }
  const tier = (s: ModelShape) => (s.preview ? 2 : s.lite ? 0 : 1);
  found.sort(
    (a, b) =>
      tier(a.shape) - tier(b.shape) ||
      b.shape.major - a.shape.major ||
      b.shape.minor - a.shape.minor ||
      Number(b.shape.lite) - Number(a.shape.lite) ||
      (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)
  );
  return found.slice(0, CHAIN_CAP).map((entry) => entry.id);
}

/** TOPIC_TAGGER_MODEL_CHAIN: a comma list that overrides discovery. */
export function chainFromEnv(raw: string | undefined | null): string[] | null {
  if (!raw) return null;
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const id = part.trim().replace(/^models\//, "");
    if (/^[A-Za-z0-9][A-Za-z0-9._-]{1,80}$/.test(id) && !out.includes(id)) out.push(id);
  }
  return out.length ? out : null;
}

/** What finish_run persists as topic_tagger_state.model_chain. */
export type StoredChain = { models: string[]; discovered_at: string; source?: "discovered" | "static" };

/** The persisted chain, if it is still fresh enough to use without asking again. */
export function storedChain(stored: unknown, nowMs: number): string[] | null {
  const s = stored as Partial<StoredChain> | null;
  if (!s || typeof s !== "object" || !Array.isArray(s.models)) return null;
  const models = s.models.filter((m): m is string => typeof m === "string" && m.length > 0);
  const at = Date.parse(String(s.discovered_at ?? ""));
  if (!models.length || !Number.isFinite(at)) return null;
  const ttl = s.source === "static" ? STATIC_RETRY_MS : CHAIN_TTL_MS;
  if (nowMs - at > ttl || at - nowMs > 5 * MINUTE) return null;
  return models;
}

const BODY_TIMED_OUT = Symbol("body timed out");

/**
 * Read a successful response's JSON body, but not past `ms`: gemini() stops its
 * own timer once the headers arrive, and a body that stalls would otherwise
 * hold the run until the platform kills it. Unparseable → null.
 */
export async function readJsonWithin(res: Response, ms: number): Promise<Json | typeof BODY_TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<typeof BODY_TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(BODY_TIMED_OUT), Math.max(1, ms));
  });
  try {
    const out = await Promise.race([res.json().catch(() => null), timedOut]);
    if (out === BODY_TIMED_OUT) res.body?.cancel().catch(() => {});
    return out;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Ask a key which models it has. Walks the given keys until one answers with
 * a usable list; never throws.
 */
export async function discoverChain(
  transport: GeminiTransport,
  slots: KeySlot[],
  opts: { now: () => number; budgetMs: number; perKeyMs?: number }
): Promise<{ models: string[] } | { error: string }> {
  const deadline = opts.now() + opts.budgetMs;
  let error = "no usable key";
  for (const slot of slots) {
    const left = deadline - opts.now();
    if (left < 1500) break;
    try {
      const out = await transport.call(
        "/models?pageSize=1000",
        { method: "GET" },
        slot,
        Math.min(opts.perKeyMs ?? 6_000, left)
      );
      if (!out.ok || !out.res) {
        error = out.error ? describeRefusal(out.error) : "no response";
        continue;
      }
      const listing = await readJsonWithin(out.res, Math.max(1, deadline - opts.now()));
      if (listing === BODY_TIMED_OUT) {
        error = "the model list did not arrive in time";
        continue;
      }
      const models = rankModels(listing?.models);
      if (models.length) return { models };
      error = "the key's model list holds no usable Flash model";
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  return { error };
}

// ─── What is remembered about a model (topic_tagger_state.model_notes) ───────

export type ModelNote = {
  /** 404 on every key, or every request shape refused: skip until then. */
  dead_until?: string;
  /** Timed out / 5xx twice: skip until then. */
  slow_until?: string;
  /** Why it is dead or slow, in Gemini's words. */
  why?: string;
  /** The ladder rung that this model accepted last. */
  rung?: number;
  rung_at?: string;
  /** Pictures must go as bytes: the URL route was refused. */
  inline?: boolean;
  inline_at?: string;
  /**
   * Keys this model is out on until then, by slot: its own quota on that key's
   * project is used up (Gemini's free-tier quotas are per project AND per
   * model, so the key still serves the other models), or it answered 404 there.
   */
  rest?: Record<string, string>;
};
export type ModelNotes = Record<string, ModelNote>;

/** Is `model` dead or slow right now, by what the notes say? */
export function sidelined(notes: ModelNotes, model: string, nowMs: number): boolean {
  const n = notes?.[model];
  if (!n || typeof n !== "object") return false;
  const live = (iso: unknown) => typeof iso === "string" && Date.parse(iso) > nowMs;
  return live(n.dead_until) || live(n.slow_until);
}

/** The notes worth writing back: live facts only, nothing that has expired. */
export function tidyNotes(notes: ModelNotes, chain: string[], nowMs: number): ModelNotes {
  const live = (iso: unknown) => typeof iso === "string" && Date.parse(iso) > nowMs;
  const recent = (iso: unknown) => typeof iso === "string" && nowMs - Date.parse(iso) <= SHAPE_MEMORY_MS;
  const out: ModelNotes = {};
  for (const [model, raw] of Object.entries(notes ?? {})) {
    if (!raw || typeof raw !== "object") continue;
    const n: ModelNote = {};
    if (live(raw.dead_until)) n.dead_until = raw.dead_until;
    if (live(raw.slow_until)) n.slow_until = raw.slow_until;
    if ((n.dead_until || n.slow_until) && typeof raw.why === "string") n.why = raw.why;
    if (typeof raw.rung === "number" && raw.rung > 0 && recent(raw.rung_at)) {
      n.rung = Math.min(LAST_RUNG, Math.trunc(raw.rung));
      n.rung_at = raw.rung_at;
    }
    if (raw.inline === true && recent(raw.inline_at)) {
      n.inline = true;
      n.inline_at = raw.inline_at;
    }
    if (raw.rest && typeof raw.rest === "object") {
      const rest: Record<string, string> = {};
      for (const [slot, until] of Object.entries(raw.rest)) if (live(until)) rest[slot] = until as string;
      if (Object.keys(rest).length) n.rest = rest;
    }
    if (!Object.keys(n).length) continue;
    if (chain.includes(model) || n.dead_until || n.slow_until) out[model] = n;
  }
  return out;
}

// ─── The request ─────────────────────────────────────────────────────────────

/**
 * Gemini 2.x takes a thinking BUDGET (0 = off); 3.x takes a LEVEL. Classifying
 * a question against a printed list needs no deliberation, and thinking tokens
 * are both the slow part and — on 2.5 — counted against maxOutputTokens.
 */
export function thinkingConfigFor(model: string): Json {
  const m = /^gemini-(\d+)/.exec(model);
  return m && Number(m[1]) < 3 ? { thinkingBudget: 0 } : { thinkingLevel: "low" };
}

/**
 * The generateContent body at a ladder rung:
 *   0  JSON mode + responseSchema + thinkingConfig
 *   1  … without thinkingConfig
 *   2  … without responseSchema
 *   3  … without responseMimeType (the JSON is then dug out of the text)
 * Part names are snake_case and generationConfig is camelCase — the mix the
 * importer sends, and the only one with history on these keys.
 */
export function buildBody(model: string, rung: number, prompt: string, schema: Json, imageParts: Json[] = []): Json {
  // Gemini 3 is meant to run at its default temperature (1.0; lower can loop),
  // and its thinking tokens count against the output limit, so it gets more room.
  const major = Number(/^gemini-(\d+)/.exec(model)?.[1] ?? 3);
  const generationConfig: Json = major < 3 ? { temperature: 0, maxOutputTokens: 4096 } : { maxOutputTokens: 8192 };
  if (rung <= 2) generationConfig.responseMimeType = "application/json";
  if (rung <= 1 && schema) generationConfig.responseSchema = schema;
  if (rung <= 0) generationConfig.thinkingConfig = thinkingConfigFor(model);
  return { contents: [{ parts: [{ text: prompt }, ...imageParts] }], generationConfig };
}

const BLOCKED_FINISH = new Set(["SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "IMAGE_SAFETY", "LANGUAGE"]);

/**
 * Did Gemini decline the CONTENT (as opposed to failing the request)? That is
 * a property of the questions in the batch, so the caller halves the batch to
 * find the one responsible instead of trying another key.
 */
export function blockedReason(reply: Json): string | null {
  const prompt = reply?.promptFeedback?.blockReason;
  if (typeof prompt === "string" && prompt && prompt !== "BLOCK_REASON_UNSPECIFIED") {
    return `Gemini declined the request (${prompt})`;
  }
  const finish = reply?.candidates?.[0]?.finishReason;
  if (typeof finish === "string" && BLOCKED_FINISH.has(finish)) return `Gemini declined to answer (${finish})`;
  return null;
}

/** The reply's text, thought parts excluded. */
export function replyText(reply: Json): string {
  const parts = reply?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts
    .filter((p: Json) => p && p.thought !== true && typeof p.text === "string")
    .map((p: Json) => p.text)
    .join("");
}

// ─── Pictures ────────────────────────────────────────────────────────────────

const DATA_URI = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]*)$/i;

function mimeFromUrl(url: string): string {
  const path = url.split(/[?#]/)[0].toLowerCase();
  if (/\.jpe?g$/.test(path)) return "image/jpeg";
  if (/\.webp$/.test(path)) return "image/webp";
  if (/\.gif$/.test(path)) return "image/gif";
  if (/\.hei[cf]$/.test(path)) return "image/heic";
  return "image/png";
}

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK) as unknown as number[]);
  }
  return btoa(binary);
}

/** An image that could not be sent. `image` is its 1-based position in the request. */
/** `ours`: the run, not the image, is the reason (no time, no downloader, too many bytes for one request). */
export type MissingImage = { image: number; permanent: boolean; why: string; ours?: boolean };

type Inlined = { part: Json; bytes: number } | { permanent: boolean; why: string; ours?: boolean };

type FetchLike = (input: string, init?: { signal?: AbortSignal }) => Promise<Response>;

async function fetchInline(fetchImpl: FetchLike, url: string, timeoutMs: number): Promise<Inlined> {
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), Math.max(1000, timeoutMs));
  try {
    const res = await fetchImpl(url, { signal: control.signal });
    if (!res.ok) {
      // A missing or forbidden file stays missing; anything else may be a bad minute.
      const permanent = res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429;
      return { permanent, why: `the image answered HTTP ${res.status}` };
    }
    if (Number(res.headers.get("content-length") ?? 0) > MAX_IMAGE_BYTES) {
      return { permanent: true, why: "the image is larger than 3 MB" };
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > MAX_IMAGE_BYTES) return { permanent: true, why: "the image is larger than 3 MB" };
    if (bytes.length === 0) return { permanent: true, why: "the image file is empty" };
    const declared = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    const mime = declared.startsWith("image/") ? declared : mimeFromUrl(url);
    return { part: { inline_data: { mime_type: mime, data: toBase64(bytes) } }, bytes: bytes.length };
  } catch (e) {
    const aborted = e instanceof Error && e.name === "AbortError";
    return { permanent: false, why: aborted ? "the image did not download in time" : "the image could not be downloaded" };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Is this 403 about a FILE Google may not read, rather than about the key?
 *
 * Google's refusal of a file names it ("You do not have permission to access
 * the File … or it may not exist"). Its 403s about a key — suspended, disabled,
 * blocked, leaked — never mention a file, and those must rest the key at the
 * first request, as they always have: one request per bad key, no download.
 */
const FILE_REFUSAL = /\bfiles?\b|file_?uri|\bur[il]s?\b|\bfetch|\bretriev|may not exist/i;
const KEY_REFUSAL = /SUSPENDED|DISABLED|BLOCKED|LEAKED|BILLING|API_KEY/i;
export function refusesTheFile(err: { status: number; message?: string; reason?: string }): boolean {
  if (err.status !== 403) return false;
  if (KEY_REFUSAL.test(err.reason ?? "")) return false;
  return FILE_REFUSAL.test(err.message ?? "");
}

function fromDataUri(match: RegExpExecArray): Inlined {
  const data = match[2].replace(/\s+/g, "");
  const bytes = Math.floor((data.length * 3) / 4);
  if (bytes > MAX_IMAGE_BYTES) return { permanent: true, why: "the image is larger than 3 MB" };
  if (!data) return { permanent: true, why: "the image file is empty" };
  return { part: { inline_data: { mime_type: match[1].toLowerCase(), data } }, bytes };
}

// ─── One logical call ────────────────────────────────────────────────────────

export type ModelRequest = {
  prompt: string;
  /** The responseSchema for rungs 0 and 1. */
  schema: Json;
  /** Pictures, in the order the prompt refers to them ("image 1", "image 2", …). */
  images?: string[];
  /** Start on the model AFTER this one (the runaway re-ask). */
  avoidModel?: string;
  timeoutMs?: number;
};

export type ModelOk = {
  ok: true;
  text: string;
  model: string;
  slot: KeySlot;
  usage: Json | null;
  finish: string | null;
  missing: MissingImage[];
};
/**
 * `infra`   — keys, models, network, budget: nothing about the questions.
 *             `hops` is how many requests were actually sent; 0 means the
 *             batch was never attempted.
 * `blocked` — Gemini answered and declined the content.
 */
export type ModelFail = { ok: false; kind: "infra" | "blocked"; error: string; hops: number; model?: string };
export type ModelResult = ModelOk | ModelFail;

export type CallerStats = {
  /** generateContent requests sent — what the run row records as gemini_calls. */
  calls: number;
  ok: number;
  blocked: number;
  infra: number;
  lastInfra: string;
  byModel: Record<string, number>;
};

export type Caller = {
  call(req: ModelRequest): Promise<ModelResult>;
  readonly stats: CallerStats;
  /** The chain as it stands now: dead and slow models skipped unless that leaves nothing. */
  liveChain(): string[];
  otherModelAvailable(model: string): boolean;
  /** A reply from `model` could not be read as JSON; twice in a run and it steps aside. */
  unreadable(model: string): void;
  /** Did this run learn something about a model that the next run should know? */
  notesChanged(): boolean;
};

export function createCaller(opts: {
  transport: GeminiTransport;
  ring: KeyRing;
  chain: string[];
  /** topic_tagger_state.model_notes — mutated in place. */
  notes: ModelNotes;
  now: () => number;
  /** The hard cap on requests for this run, re-read before every request. */
  maxCalls: () => number;
  callTimeoutMs: number;
  /** Downloads a question image when the URL route is refused. */
  fetchImage?: FetchLike;
  log?: (line: string) => void;
}): Caller {
  const { transport, ring, chain, notes, now } = opts;
  const log = opts.log ?? (() => {});
  const stats: CallerStats = { calls: 0, ok: 0, blocked: 0, infra: 0, lastInfra: "", byModel: {} };
  let changed = false;

  // What this run learned that is not worth a database row of its own.
  const notOnKey = new Set<string>(); // "model|slot" answered 404
  const stalls = new Map<string, number>(); // model → timeouts and 5xx in this run
  const garbled = new Map<string, number>(); // model → unreadable replies in this run

  const iso = (ms: number) => new Date(ms).toISOString();
  const short = (text: string) => (text.length > 160 ? text.slice(0, 159) + "…" : text);
  const recent = (value: unknown) => typeof value === "string" && now() - Date.parse(value) <= SHAPE_MEMORY_MS;
  const noteOf = (model: string): ModelNote => {
    const existing = notes[model];
    if (existing && typeof existing === "object") return existing;
    return (notes[model] = {});
  };

  function markDead(model: string, why: string) {
    const n = noteOf(model);
    n.dead_until = iso(now() + MODEL_DEAD_MS);
    n.why = short(why);
    delete n.rung;
    delete n.rung_at;
    changed = true;
    log(`${model} is out for 6 h: ${why}`);
  }
  function markSlow(model: string, why: string) {
    const n = noteOf(model);
    n.slow_until = iso(now() + MODEL_SLOW_MS);
    n.why = short(why);
    changed = true;
    log(`${model} steps aside for 10 min: ${why}`);
  }
  function rungOf(model: string): number {
    const n = notes[model];
    if (!n || typeof n.rung !== "number" || !recent(n.rung_at)) return 0;
    return Math.max(0, Math.min(LAST_RUNG, Math.trunc(n.rung)));
  }
  function setRung(model: string, rung: number) {
    const n = noteOf(model);
    n.rung = rung;
    n.rung_at = iso(now());
    changed = true;
    log(`${model}: request shape refused, using rung ${rung} from now on`);
  }
  const wantsInline = (model: string) => notes[model]?.inline === true && recent(notes[model]?.inline_at);
  /** Is `model` out on `slot` (its own quota there used up, or 404 there)? */
  function pairResting(model: string, slot: KeySlot): boolean {
    const until = notes[model]?.rest?.[slot];
    return typeof until === "string" && Date.parse(until) > now();
  }
  function restPair(model: string, slot: KeySlot, ms: number, why: string) {
    const n = noteOf(model);
    const rest = n.rest && typeof n.rest === "object" ? n.rest : (n.rest = {});
    const until = now() + ms;
    if (!(Date.parse(rest[slot] ?? "") > until)) rest[slot] = iso(until);
    changed = true;
    log(`${model} is out on the ${slot} key for ${Math.ceil(ms / 1000)}s: ${why}`);
  }

  function liveChain(): string[] {
    const live = chain.filter((model) => !sidelined(notes, model, now()));
    return live.length ? live : chain;
  }

  /**
   * The image parts for one request. Bytes are fetched once per logical call.
   * `inlinedUrl`: at least one picture that has a URL went as bytes instead —
   * a pasted data: image is bytes on every route and says nothing about one.
   */
  async function imageParts(
    images: string[],
    inline: boolean,
    cache: Map<number, Inlined>,
    deadline: number
  ): Promise<{ parts: Json[]; missing: MissingImage[]; inlinedUrl: boolean }> {
    const fetchImpl = opts.fetchImage;
    await Promise.all(
      images.map(async (url, i) => {
        if (cache.has(i)) return;
        const data = DATA_URI.exec(url);
        if (data) {
          cache.set(i, fromDataUri(data));
        } else if (inline) {
          const left = deadline - now() - MIN_HOP_MS;
          if (!fetchImpl) cache.set(i, { permanent: false, why: "no way to download the image", ours: true });
          else if (left < 1500) cache.set(i, { permanent: false, why: "no time left to download the image", ours: true });
          else cache.set(i, await fetchInline(fetchImpl, url, Math.min(8_000, left)));
        }
      })
    );
    const parts: Json[] = [];
    const missing: MissingImage[] = [];
    let carried = 0;
    let inlinedUrl = false;
    images.forEach((url, i) => {
      const label = `Image ${i + 1}:`;
      let got = cache.get(i);
      if (!got) {
        parts.push({ text: label }, { file_data: { mime_type: mimeFromUrl(url), file_uri: url } });
        return;
      }
      if ("part" in got && carried + got.bytes > MAX_INLINE_BYTES) {
        got = { permanent: false, why: "too many large images for one request", ours: true };
      }
      if ("part" in got) {
        carried += got.bytes;
        parts.push({ text: label }, got.part);
        if (!DATA_URI.test(url)) inlinedUrl = true;
      } else {
        parts.push({ text: `${label} (not available)` });
        missing.push({ image: i + 1, permanent: got.permanent, why: got.why, ...(got.ours ? { ours: true } : {}) });
      }
    });
    return { parts, missing, inlinedUrl };
  }

  async function call(req: ModelRequest): Promise<ModelResult> {
    const deadline = now() + Math.max(1000, req.timeoutMs ?? opts.callTimeoutMs);
    const skip = new Set<string>(req.avoidModel ? [req.avoidModel] : []);
    const triedKeys = new Map<string, Set<KeySlot>>();
    const images = req.images ?? [];
    const hasUrlImage = images.some((url) => !DATA_URI.test(url));
    const inlined = new Map<number, Inlined>();
    let switchedToBytes = false;
    /**
     * The key (on this model) whose 403 on the URL route is being asked again
     * with the bytes. It holds for the NEXT request only: a second 403 is about
     * the key, and the keys after it go back to the URL route.
     */
    let recheck: { slot: KeySlot; model: string } | null = null;
    const takeRecheck = (): { slot: KeySlot; model: string } | null => {
      const taken = recheck;
      recheck = null;
      return taken;
    };
    let hops = 0;
    let last = "";
    let quotaSkips = 0; // models skipped because they are out on every usable key

    // Each logical call opens one key further along the ring.
    ring.advance();

    const giveUp = (why: string): ModelFail => {
      const error = last && hops ? `${why}; Gemini's last answer: ${last}` : why;
      stats.infra++;
      stats.lastInfra = error;
      return { ok: false, kind: "infra", error, hops };
    };

    while (hops < MAX_HOPS) {
      const model = liveChain().find((candidate) => !skip.has(candidate));
      if (!model) {
        if (quotaSkips && !hops) return giveUp("every model is out on every usable key (its quota there is used up, or it is not offered there)");
        return giveUp(hops ? "no model is left to try" : "no model is available");
      }
      let tried = triedKeys.get(model);
      if (!tried) triedKeys.set(model, (tried = new Set<KeySlot>()));
      const triedHere = tried;
      // A re-ask goes to the SAME key, wherever the ring has moved to meanwhile
      // (calls run in parallel and each one advances it): only that key can say
      // whether its 403 was about the key or about the picture's address.
      const again = takeRecheck();
      const pinned =
        again && again.model === model && ring.usable().includes(again.slot) && !pairResting(model, again.slot) ? again.slot : null;
      const slot = pinned ?? ring.pick((s) => !triedHere.has(s) && !notOnKey.has(`${model}|${s}`) && !pairResting(model, s));
      if (!slot) {
        if (ring.usable().length === 0) return giveUp("all Gemini keys are resting");
        if (ring.usable().every((s) => pairResting(model, s))) quotaSkips++;
        // Every usable key has been tried on this model or is known not to carry
        // it. Only when EVERY key said 404 is that a fact about the model.
        if (ring.configured.every((s) => notOnKey.has(`${model}|${s}`))) markDead(model, "404 on every key");
        skip.add(model);
        continue;
      }

      const rung = rungOf(model);
      const rechecking = pinned !== null;
      const inline = switchedToBytes || rechecking || wantsInline(model);
      const built = images.length
        ? await imageParts(images, inline, inlined, deadline)
        : { parts: [] as Json[], missing: [] as MissingImage[], inlinedUrl: false };

      // Budget and deadline are judged here, with no await between the check and
      // the increment, so parallel calls cannot overshoot the cap together.
      if (stats.calls >= opts.maxCalls()) return giveUp("the run's call budget is used");
      const remaining = deadline - now();
      if (remaining < MIN_HOP_MS) return giveUp("the call's deadline was reached");
      hops++;
      stats.calls++;
      triedHere.add(slot);

      let out: GeminiResult;
      try {
        out = await transport.call(
          `/models/${model}:generateContent`,
          { method: "POST", body: buildBody(model, rung, req.prompt, req.schema, built.parts) },
          slot,
          remaining
        );
      } catch (e) {
        out = {
          ok: false,
          slot,
          tried: 1,
          error: { status: 503, message: e instanceof Error ? e.message : String(e), reason: "TRANSPORT" },
        };
      }

      let bodyTimedOut = false;
      if (out.ok && out.res) {
        const read = await readJsonWithin(out.res, deadline - now());
        bodyTimedOut = read === BODY_TIMED_OUT;
        const reply: Json = bodyTimedOut ? null : read;
        if (reply && typeof reply === "object") {
          await ring.answered(slot);
          const sentBytes = built.inlinedUrl;
          if ((switchedToBytes || rechecking) && sentBytes && !wantsInline(model)) {
            // The URL route was refused and the pictures went through as bytes:
            // that is a fact about the route, worth remembering. (A picture left
            // out for its size says nothing about the route, so it does not
            // stop the note.) After a 403 it is a fact only when the SAME key
            // that refused the URL then took the bytes — which is what
            // `rechecking` means; another key answering proves nothing.
            const n = noteOf(model);
            n.inline = true;
            n.inline_at = iso(now());
            changed = true;
          }
          const declined = blockedReason(reply);
          if (declined) {
            stats.blocked++;
            return { ok: false, kind: "blocked", error: declined, hops, model };
          }
          stats.ok++;
          stats.byModel[model] = (stats.byModel[model] ?? 0) + 1;
          const finish = reply?.candidates?.[0]?.finishReason;
          return {
            ok: true,
            text: replyText(reply),
            model,
            slot,
            usage: reply.usageMetadata ?? null,
            finish: typeof finish === "string" ? finish : null,
            missing: built.missing,
          };
        }
        // A 200 whose body is not JSON (or stalls) is the network's doing, not an answer.
        out = bodyTimedOut
          ? { ok: false, slot, tried: 1, error: { status: 408, message: "the response body did not arrive in time", reason: "BODY_TIMEOUT" } }
          : { ok: false, slot, tried: 1, error: { status: 502, message: "the response body was not JSON", reason: "BAD_BODY" } };
      }

      const err = out.error ?? { status: 500, message: "", reason: "" };
      last = describeRefusal(err, model);
      log(`${model} on the ${slot} key refused: ${last}`);

      // The re-ask did not settle it in the picture's favour. What it downloaded
      // (or failed to) is forgotten, or imageParts would go on serving it and
      // every later key would get bytes — or "(not available)" — instead of the
      // URL it can fetch for itself.
      if (rechecking) inlined.clear();

      // A 403 on the URL route that NAMES A FILE is about the picture — Google
      // answers "permission denied" for a file it may not read — not about the
      // key. Resting the key for it would rest every key in turn, and stop all
      // tagging, text included, for as long as that picture heads the queue.
      // So the same key is asked once more with the bytes. A 403 that comes
      // back then is about the key after all and rests it below — and because
      // the bytes were for that one request only, the next key is sent the URL
      // again: nothing was learned about the route, and a picture too large to
      // inline must not be withheld from a key that could have fetched it.
      // Every other 403 (a suspended, disabled or blocked key says nothing of
      // a file) rests the key at once, exactly as before.
      if (refusesTheFile(err) && hasUrlImage && !inline) {
        recheck = { slot, model };
        triedHere.delete(slot);
        continue;
      }
      // About the key: quota, a suspended or invalid key. Rest it, next key.
      const restMs = restMsFor(err);
      if (restMs !== null) {
        if (err.status === 429 && /per_?model/i.test(err.quotaId ?? "")) {
          // This model's own quota on this key's project: the key still serves
          // the other models, so only the pair rests (remembered across runs).
          restPair(model, slot, restMs, last);
        } else {
          await ring.rest(slot, restMs, last);
        }
        continue;
      }
      // Not on this key. The `!slot` branch above decides when that means "on no
      // key"; the pair is remembered so later runs do not pay to ask again.
      if (err.status === 404) {
        notOnKey.add(`${model}|${slot}`);
        restPair(model, slot, MODEL_DEAD_MS, last);
        continue;
      }
      // About the request's shape.
      if (err.status === 400 && !shouldTryNextKey(err)) {
        const namesConfig = /thinking|response_?schema|response_?mime|generation_?config/i.test(err.message);
        if (hasUrlImage && !inline && !namesConfig) {
          // The refusal names the file / its URI, or names nothing at all: send
          // the pictures as bytes before giving up a rung over them.
          switchedToBytes = true;
          triedHere.delete(slot);
          continue;
        }
        const carriedPictures = built.parts.some(
          (p: Json) => p && typeof p === "object" && ("inline_data" in p || "file_data" in p)
        );
        if (carriedPictures && !namesConfig) {
          // Pictures Gemini cannot read (an unsupported format, a corrupt file)
          // are refused with a 400 that names no field. That is a fact about
          // these questions, not about the model: no rung is given up and no
          // model is set aside. Reported as declined content, so the batch is
          // halved and the one question responsible fails on its own.
          stats.blocked++;
          return { ok: false, kind: "blocked", error: `Gemini refused the request's pictures: ${last}`, hops, model };
        }
        if (rungOf(model) <= rung) {
          if (rung >= LAST_RUNG) {
            markDead(model, `every request shape was refused: ${err.message || err.reason || "400"}`);
            skip.add(model);
            continue;
          }
          setRung(model, rung + 1);
        }
        triedHere.delete(slot); // the key was not the problem
        continue;
      }
      // A timeout, a 5xx, or anything unexpected: the model's (or the network's)
      // bad minute. One more key; the second stall in a run sets the model aside.
      const seen = (stalls.get(model) ?? 0) + 1;
      stalls.set(model, seen);
      if (seen >= 2) {
        markSlow(model, last);
        skip.add(model);
      }
    }
    return giveUp(`gave up after ${hops} requests`);
  }

  return {
    call,
    stats,
    liveChain,
    otherModelAvailable: (model) => liveChain().some((candidate) => candidate !== model),
    unreadable(model) {
      const seen = (garbled.get(model) ?? 0) + 1;
      garbled.set(model, seen);
      if (seen === 2) markSlow(model, "its replies could not be read as JSON");
    },
    notesChanged: () => changed,
  };
}
