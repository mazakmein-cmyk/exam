// supabase/functions/ai-pdf-import/nvidia.ts
//
// The NVIDIA-hosted model for "Import with AI" (Qwen4-35B on NVIDIA Build,
// OpenAI-compatible API). A separate path beside Gemini, not a change to it:
// the orchestrator sends a worker here only when the job's model is one of
// NVIDIA_MODELS, and every Gemini call is untouched.
//
// What is different from Gemini, and why:
//   • No model on NVIDIA reads a PDF. The browser renders every page to a JPEG
//     and stores it beside the PDF (pageImagePath); a worker is handed the
//     pictures of its own pages. Rendering here instead would blow the edge
//     function's CPU allowance.
//   • Thinking is switched off. With it on, a five-page part took 80–186 s
//     (past the 150 s wall clock); with it off, 8–32 s, and every printed MCQ
//     answer was still right in the 2026-12-18 checks (26/26 on a JEE paper).
//   • NVIDIA takes at most four pictures per request. Parts are 3 pages + 1 of
//     context; the index pass reads Gemini's own window (6–12 pages) as groups
//     of up to four, side by side, and mergePlans() joins their indexes into
//     one — so everything after the index is Gemini's flow, prompts included.
//   • With thinking off the model sometimes writes options of its own for a
//     question that prints none. dropLabelOnlyOptions() turns label-only options
//     ("(1)".."(4)") into the placeholder Gemini's prompt asks for, and flags
//     bare "1".."4" for the creator to check.
//   • The free tier allows about four requests in flight per NVIDIA ACCOUNT
//     (not per key); the orchestrator caps a job at NVIDIA_MAX_IN_FLIGHT and a
//     429 comes back as "busy", which pauses and retries on NVIDIA.
//
// Secret: NVIDIA_API_KEY.

import { encodeBase64 } from "./pdf.ts";
import { JSON_END, JSON_START, extractDelimitedJson, toDelimited } from "./merge.ts";
import { PLAN_END, PLAN_START } from "./prompts.ts";

// deno-lint-ignore no-explicit-any
type Json = any;
// deno-lint-ignore no-explicit-any
type Client = any;

const API_URL = "https://integrate.api.nvidia.com/v1/chat/completions";

/** Our model id (stored on the job, sent by the client) → NVIDIA's model name. */
export const NVIDIA_MODELS: Record<string, string> = {
  "qwen4-35b-nvidia": "qwen/qwen4-35b-a3b",
};

export function isNvidiaModel(model: string | null | undefined): boolean {
  return !!model && Object.prototype.hasOwnProperty.call(NVIDIA_MODELS, model);
}

export function nvidiaKey(): string | null {
  const k = Deno.env.get("NVIDIA_API_KEY");
  return k && k.trim() ? k.trim() : null;
}

/**
 * Pictures NVIDIA accepts in ONE request. Five or more are refused with a 422
 * "input rejected by content safety screening", whatever their size (2026-12-18:
 * 4 full pages passed, 5 thumbnails of 27 KB each did not).
 */
export const NVIDIA_MAX_IMAGES = 4;

/** Pages a worker OWNS on this model: three, plus one page of context = four pictures. */
export const NVIDIA_PAGES_PER_PART = NVIDIA_MAX_IMAGES - 1;

/** Split pages from..to into runs of at most NVIDIA_MAX_IMAGES, as even as possible (10 → 4, 3, 3). */
export function pageGroups(from: number, to: number): { from: number; to: number }[] {
  const total = Math.max(0, to - from + 1);
  const n = Math.max(1, Math.ceil(total / NVIDIA_MAX_IMAGES));
  const groups: { from: number; to: number }[] = [];
  let at = from;
  for (let i = 0; i < n; i++) {
    const len = Math.floor(total / n) + (i < total % n ? 1 : 0);
    groups.push({ from: at, to: at + len - 1 });
    at += len;
  }
  return groups;
}

/** Parts of one job allowed in flight at once. The account allows ~4; one is left for another creator's job. */
export function nvidiaMaxInFlight(): number {
  const n = Number(Deno.env.get("AI_IMPORT_NVIDIA_MAX_IN_FLIGHT"));
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 3;
}

/**
 * Where the browser stores the picture of one page: beside the PDF, in a folder
 * named after it. Keep in step with pageImagePath in src/services/aiImportPageImages.ts.
 */
export function pageImagePath(storagePath: string, page: number): string {
  return `${storagePath.replace(/\.pdf$/i, "")}.pages/p${String(page).padStart(3, "0")}.jpg`;
}

/** The folder pageImagePath writes into, for listing and cleanup. */
export function pageImageDir(storagePath: string): string {
  return `${storagePath.replace(/\.pdf$/i, "")}.pages`;
}

/** How many page pictures are stored for this PDF (0 when none or unreadable). */
export async function countPageImages(service: Client, bucket: string, storagePath: string): Promise<number> {
  const { data, error } = await service.storage.from(bucket).list(pageImageDir(storagePath), { limit: 1000 });
  if (error || !Array.isArray(data)) return 0;
  return data.filter((f: Json) => /^p\d{3}\.jpg$/.test(String(f?.name ?? ""))).length;
}

/** Remove the page pictures of a PDF. Best-effort: a leftover costs storage, not correctness. */
export async function removePageImages(service: Client, bucket: string, storagePath: string): Promise<void> {
  try {
    const dir = pageImageDir(storagePath);
    const { data } = await service.storage.from(bucket).list(dir, { limit: 1000 });
    const paths = (Array.isArray(data) ? data : []).map((f: Json) => `${dir}/${f.name}`);
    if (paths.length) await service.storage.from(bucket).remove(paths);
  } catch (e) {
    console.warn("[ai-pdf-import] could not remove page pictures:", e instanceof Error ? e.message : String(e));
  }
}

/** An option that is nothing but a label — "(1)", "2)", "(b)", "C.", "Option 3". */
const LABEL_ONLY = /^\s*(?:option\s*)?[([]?\s*(?:[1-9]|[a-hA-H]|i{1,3}|iv|v|vi)\s*[)\].:]?\s*$/i;
const HAS_PUNCTUATION = /[()[\].:]|option/i;

/**
 * A question whose every option is a bare label was given options the model
 * made up: real options have content. Bare digits ("1","2","3","4") are left
 * alone — a real question can offer exactly those — so only labels with their
 * brackets or "Option" are caught. Turned back into the placeholder the prompt
 * asks for, with a note, so the creator types the real answer.
 */
export function dropLabelOnlyOptions(obj: Json): number {
  let fixed = 0;
  const sections = Array.isArray(obj?.sections) ? obj.sections : [];
  const note = (sec: Json, q: Json, reason: string) => {
    const summary = (obj._extraction_summary ??= {});
    const review = Array.isArray(summary.needs_manual_review) ? summary.needs_manual_review : (summary.needs_manual_review = []);
    review.push({ section: sec?.name ?? "", q_no: q.q_no, reason });
  };
  for (const sec of sections) {
    for (const q of Array.isArray(sec?.questions) ? sec.questions : []) {
      const opts = Array.isArray(q?.options) ? q.options.map((o: Json) => String(o ?? "").trim()) : [];
      if (opts.length < 2) continue;
      if (opts.every((o: string) => LABEL_ONLY.test(o) && HAS_PUNCTUATION.test(o))) {
        const qNo = q.q_no ?? "?";
        q.options = ["[Manual entry needed — unsupported type in v1]", `[See PDF Q${qNo} for the actual answer]`];
        q.correct_answer = null;
        q.answer_type = "single";
        fixed++;
        note(sec, q, "placeholder — no options are printed for this question in the PDF; type the answer in");
        continue;
      }
      // "1","2","3","4" (or "0".."3") can be a real question's options, so it is
      // kept — but it is also exactly what this model writes when the paper
      // prints "Ans. (2)" and no options, so the creator is asked to look.
      const start = Number(opts[0]);
      if ((start === 0 || start === 1) && opts.every((o: string, i: number) => o === String(start + i))) {
        fixed++;
        note(sec, q, "check the options — the PDF may print none for this question; if so, type the answer in");
      }
    }
  }
  return fixed;
}

/**
 * Appended to EXTRACTION prompts only (never the index pass, never Gemini's).
 * Without it, in the 2026-12-18 checks, Qwen turned questions with four printed
 * options into the placeholder and left printed "Ans." lines unused (23/26
 * answers); with it, 26/26. Sections are not touched: they come from the index
 * pass, as on Gemini.
 */
export const OPTIONS_RULE = `

═══════════════════════════════════════════════════════════════════
LAST RULE — OPTIONS AND ANSWERS COME FROM THE PAGE
═══════════════════════════════════════════════════════════════════
You are reading PICTURES of the pages. A question's options are the choices
PRINTED under it, labelled (1)(2)(3)(4), (a)(b)(c)(d) or A B C D — copy them
whenever they are printed, even when an "Ans." line and a solution follow. If no
such choices are printed for a question, it has NO options: emit the PLACEHOLDER
exactly as described above. Never write options yourself — not "1","2","3","4",
not "0","1","2","3", not the answer, not plausible values.

Choices printed as PICTURES (answer figures, graphs, mirror images) ARE printed
choices — never a placeholder for them. Follow "OPTIONS THAT ARE PICTURES" above:
"[figure N]" options with option_image_regions, or its one-block fallback
("Figure (a)", "Figure (b)" …).

ANSWERS PRINTED ON YOUR PAGES: when the transcribed key above has no token for
a question on your pages, look under that question — "Ans. (3)", "Answer: B", a
ticked or bold option. If its answer is printed there, USE IT, converted to the
zero-based index of that option exactly as PASS 3 says ("(1)" → "0", "(3)" →
"2"). "correct_answer": null only when no answer is printed anywhere you can see.
`;

export type NvidiaOutcome = { text?: string; usage?: Json; error?: string; retryable: boolean };

const normName = (n: unknown) => String(n ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const posInt = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : Number(String(v ?? "").trim());
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
};
const tokenQ = (t: string) => t.slice(0, t.indexOf(":"));

function clampPages(raw: Json, range: { from: number; to: number } | null): Json {
  if (!range) return raw;
  const inRange = (v: unknown) => {
    const n = posInt(v);
    return n !== null && n >= range.from && n <= range.to ? n : null;
  };
  return {
    ...raw,
    sections: (Array.isArray(raw.sections) ? raw.sections : []).map((s: Json) => {
      // A group that read a section's questions but gave no pages (the window
      // prompt says "null if outside this window", which Qwen over-applies) is
      // given its own pages: the section reaches at least that far, and the
      // parts must not stop short of it.
      const hasQs = (posInt(s?.last_q_no) ?? 0) > 0 && (posInt(s?.count) ?? 1) > 0;
      return {
        ...s,
        first_page: inRange(s?.first_page) ?? (hasQs ? range.from : null),
        last_page: inRange(s?.last_page) ?? (hasQs ? range.to : null),
      };
    }),
    answer_key:
      raw.answer_key && typeof raw.answer_key === "object"
        ? {
            ...raw.answer_key,
            pages: (Array.isArray(raw.answer_key.pages) ? raw.answer_key.pages : []).map(inRange).filter((n: number | null) => n !== null),
          }
        : raw.answer_key,
  };
}

/**
 * Join the indexes of one window read as several groups of pages (in page
 * order) into the one index Gemini would have returned for the whole window.
 * A section seen by several groups spans all of them; key tokens are joined per
 * section, the first readable entry for a question winning over a later "?".
 */
export function mergePlans(raws: Json[], ranges?: { from: number; to: number }[]): Json {
  // A page number a group reports outside its own pages is a misread (often the
  // attached-picture number): dropped, so it cannot stretch or cut the parts.
  const plans = raws
    .map((r, i) => (r && typeof r === "object" ? clampPages(r, ranges?.[i] ?? null) : null))
    .filter((r) => r);
  const first = <T>(pick: (r: Json) => T | null | undefined): T | null => {
    for (const r of plans) {
      const v = pick(r);
      if (v !== null && v !== undefined && v !== "" && v !== "unknown") return v;
    }
    return null;
  };
  const sameOr = (vals: unknown[], mixed: string) => {
    const known = [...new Set(vals.filter((v) => typeof v === "string" && v && v !== "none" && v !== "unknown"))];
    return known.length === 0 ? (vals.find((v) => typeof v === "string") ?? null) : known.length === 1 ? known[0] : mixed;
  };

  // Sections, in the order the groups first saw them.
  const order: string[] = [];
  const byName = new Map<string, Json>();
  for (const r of plans) {
    for (const s of Array.isArray(r.sections) ? r.sections : []) {
      const k = normName(s?.name);
      if (!k) continue;
      const a = posInt(s?.first_q_no) ?? (s?.first_q_no === 0 ? 0 : null);
      const b = posInt(s?.last_q_no) ?? (s?.last_q_no === 0 ? 0 : null);
      const cur = byName.get(k);
      if (!cur) {
        order.push(k);
        byName.set(k, {
          name: String(s.name).trim(),
          first_q_no: a,
          last_q_no: b,
          count: posInt(s?.count) ?? 0,
          first_page: posInt(s?.first_page),
          last_page: posInt(s?.last_page),
        });
        continue;
      }
      if (a !== null) cur.first_q_no = cur.first_q_no === null ? a : Math.min(cur.first_q_no, a);
      if (b !== null) cur.last_q_no = cur.last_q_no === null ? b : Math.max(cur.last_q_no, b);
      cur.count += posInt(s?.count) ?? 0;
      const fp = posInt(s?.first_page);
      const lp = posInt(s?.last_page);
      if (fp !== null) cur.first_page = cur.first_page === null ? fp : Math.min(cur.first_page, fp);
      if (lp !== null) cur.last_page = cur.last_page === null ? lp : Math.max(cur.last_page, lp);
    }
  }
  // A group that saw none of a section's questions may still list it (with 0–0
  // or nothing): that is not a section of this window.
  const seen = order.filter((k) => {
    const s = byName.get(k);
    return (s.first_q_no ?? 0) > 0 || (s.last_q_no ?? 0) > 0 || s.first_page !== null || s.last_page !== null;
  });
  const sections = seen.map((k) => {
    const s = byName.get(k);
    const span = s.first_q_no !== null && s.last_q_no !== null ? s.last_q_no - s.first_q_no + 1 : 0;
    // Groups can each count a question that straddles their pages: never more than the span.
    s.count = span > 0 ? (s.count > 0 ? Math.min(s.count, span) : span) : s.count;
    return s;
  });

  // The key: transcripts joined per section name.
  const keys = plans.map((r) => r.answer_key).filter((k) => k && typeof k === "object");
  const transcript: Record<string, string> = {};
  const tokens = new Map<string, Map<string, string>>();
  const names = new Map<string, string>();
  for (const k of keys) {
    for (const [name, line] of Object.entries(k.transcript && typeof k.transcript === "object" ? k.transcript : {})) {
      const nk = normName(name);
      if (!names.has(nk)) names.set(nk, String(name));
      const m = tokens.get(nk) ?? new Map<string, string>();
      for (const t of String(line ?? "").split(/\s+/).filter((t) => t.includes(":"))) {
        const q = tokenQ(t);
        const had = m.get(q);
        if (had === undefined || (/:\?$/.test(had) && !/:\?$/.test(t))) m.set(q, t);
      }
      tokens.set(nk, m);
    }
  }
  for (const [nk, m] of tokens) {
    const sorted = [...m.values()].sort((x, y) => {
      const a = Number(tokenQ(x));
      const b = Number(tokenQ(y));
      return Number.isFinite(a) && Number.isFinite(b) ? a - b : 0;
    });
    transcript[names.get(nk)!] = sorted.join(" ");
  }
  const found = keys.some((k) => k.found === true);
  const answerKey = keys.length
    ? {
        found,
        applied: keys.some((k) => k.applied === true),
        format: found ? sameOr(keys.filter((k) => k.found).map((k) => k.format), "mixed") : "none",
        pages: [...new Set(keys.flatMap((k) => (Array.isArray(k.pages) ? k.pages : [])).map(posInt).filter((p) => p !== null))].sort(
          (a, b) => (a as number) - (b as number)
        ),
        label_style: found ? sameOr(keys.filter((k) => k.found).map((k) => k.label_style), "mixed") : "none",
        numbering: first((r) => r.answer_key?.numbering) ?? "unknown",
        sets_in_key: [...new Set(keys.flatMap((k) => (Array.isArray(k.sets_in_key) ? k.sets_in_key : [])))],
        set_used: first((r) => r.answer_key?.set_used),
        transcript: found ? transcript : {},
        note: keys.map((k) => String(k.note ?? "").trim()).filter(Boolean).join(" "),
      }
    : null;

  const totals = plans.map((r) => posInt(r.total_questions)).filter((n): n is number => n !== null);
  return {
    pages: first((r) => posInt(r.pages)),
    numbering: first((r) => r.numbering) ?? "unknown",
    total_questions: totals.length ? Math.max(...totals) : null,
    sections,
    answer_key: answerKey,
    marks_config: first((r) => (r.marks_config && typeof r.marks_config === "object" ? r.marks_config : null)),
    notes: plans.map((r) => String(r.notes ?? "").trim()).filter(Boolean).join(" "),
  };
}

/**
 * One call to the NVIDIA model with the pictures of `pages` (paper page
 * numbers, inclusive), bounded by `timeoutMs`. Streams, so a long reply is not
 * cut by a gateway waiting for the whole body; the reply is returned whole.
 *
 * Errors are sentences the orchestrator already knows how to treat: "busy" is
 * a stall (pause, retry), "did not answer in time" and "cut off" split the part.
 */
export async function callNvidia(opts: {
  service: Client;
  bucket: string;
  storagePath: string;
  model: string;
  prompt: string;
  pages: { from: number; to: number };
  timeoutMs: number;
  /** The index pass's prompt for one group of its pages (its own page window). */
  planPromptFor?: (pages: { from: number; to: number }) => string;
}): Promise<NvidiaOutcome> {
  const { from, to } = opts.pages;
  // The index pass reads Gemini's window, which is longer than one request
  // takes: read it as groups, side by side, and join their indexes.
  if (to - from + 1 > NVIDIA_MAX_IMAGES && opts.prompt.includes(PLAN_START)) {
    const groups = pageGroups(from, to);
    const outs = await Promise.all(
      groups.map((g) =>
        callNvidiaOnce({
          ...opts,
          pages: g,
          prompt:
            (opts.planPromptFor ? opts.planPromptFor(g) : opts.prompt) +
            `\n\nTHIS REQUEST CARRIES ONLY PAPER PAGES ${g.from} TO ${g.to} of the pages above; the rest go to ` +
            `separate requests whose indexes are joined with yours. Report what THESE pages show, with PAPER ` +
            `page numbers (${g.from}–${g.to}).`,
        })
      )
    );
    const failed = outs.find((o) => o.error);
    if (failed) return failed;
    const raws = outs.map((o) => extractDelimitedJson(o.text ?? "", PLAN_START, PLAN_END));
    if (raws.some((r) => !r)) return { error: "NVIDIA's index of some pages could not be read.", retryable: true };
    const usage = outs.reduce(
      (u, o) => ({
        prompt_tokens: u.prompt_tokens + (o.usage?.prompt_tokens ?? 0),
        completion_tokens: u.completion_tokens + (o.usage?.completion_tokens ?? 0),
        total_tokens: u.total_tokens + (o.usage?.total_tokens ?? 0),
      }),
      { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }
    );
    return { text: `${PLAN_START}\n${JSON.stringify(mergePlans(raws, groups))}\n${PLAN_END}`, usage, retryable: true };
  }
  return callNvidiaOnce(opts);
}

async function callNvidiaOnce(opts: {
  service: Client;
  bucket: string;
  storagePath: string;
  model: string;
  prompt: string;
  pages: { from: number; to: number };
  timeoutMs: number;
}): Promise<NvidiaOutcome> {
  const key = nvidiaKey();
  if (!key) return { error: "The NVIDIA model is not set up on the server (NVIDIA_API_KEY is missing).", retryable: false };
  const upstream = NVIDIA_MODELS[opts.model];
  if (!upstream) return { error: `Unknown NVIDIA model ${opts.model}.`, retryable: false };

  // The pictures, in page order, each preceded by its paper page number so the
  // model can report "image_region.page" the way the prompt asks.
  const content: Json[] = [{ type: "text", text: opts.prompt }];
  const { from, to } = opts.pages;
  if (to - from + 1 > NVIDIA_MAX_IMAGES) {
    // Sending it would come back as a misleading "content safety" refusal.
    return {
      error: `Pages ${from}–${to} are more than the NVIDIA model takes at once (${NVIDIA_MAX_IMAGES} pages).`,
      retryable: false,
    };
  }
  for (let p = from, n = 1; p <= to; p++, n++) {
    const { data, error } = await opts.service.storage.from(opts.bucket).download(pageImagePath(opts.storagePath, p));
    if (error || !data) {
      return {
        error: `The picture of page ${p} is missing — start the import again so the pages are prepared.`,
        retryable: false,
      };
    }
    const b64 = encodeBase64(new Uint8Array(await data.arrayBuffer()));
    content.push({ type: "text", text: `Attached page ${n} (paper page ${p}):` });
    content.push({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${b64}` } });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
  let text = "";
  let usage: Json = null;
  let finish: string | null = null;
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      signal: controller.signal,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify({
        model: upstream,
        messages: [{ role: "user", content }],
        temperature: 0.1,
        max_tokens: 32768,
        stream: true,
        stream_options: { include_usage: true },
        chat_template_kwargs: { enable_thinking: false },
      }),
    });
    if (!res.ok) {
      const body = (await res.text().catch(() => "")).slice(0, 300);
      if (res.status === 429 || res.status === 503) {
        return { error: `NVIDIA is busy (${res.status}) — too many requests at once.`, retryable: true };
      }
      if (res.status === 401 || res.status === 403) {
        return { error: `The NVIDIA key was refused (${res.status}).`, retryable: false };
      }
      if (res.status === 422 && /content safety/i.test(body)) {
        return { error: `NVIDIA refused pages ${from}–${to} at its content screening.`, retryable: false };
      }
      return { error: `NVIDIA answered ${res.status}: ${body || res.statusText}`, retryable: true };
    }
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line.startsWith("data:")) continue;
        const d = line.slice(5).trim();
        if (!d || d === "[DONE]") continue;
        try {
          const j = JSON.parse(d);
          if (j.usage) usage = j.usage;
          const choice = j.choices?.[0];
          if (choice?.delta?.content) text += choice.delta.content;
          if (choice?.finish_reason) finish = choice.finish_reason;
        } catch {
          // A keep-alive or a partial line: skip it.
        }
      }
    }
  } catch (e) {
    if (controller.signal.aborted) {
      return { error: `NVIDIA did not answer in time (${Math.round(opts.timeoutMs / 1000)} s).`, usage, retryable: true };
    }
    return { error: `NVIDIA could not be reached: ${e instanceof Error ? e.message : String(e)}`, retryable: true };
  } finally {
    clearTimeout(timer);
  }

  if (finish === "length") {
    return { error: "NVIDIA's reply was cut off — that slice is too long for one pass.", usage, retryable: false };
  }
  if (!text.trim()) return { error: "NVIDIA returned nothing.", usage, retryable: true };

  // Extraction replies only: repair made-up options before the reply is recorded.
  if (text.includes(JSON_START)) {
    const obj = extractDelimitedJson(text, JSON_START, JSON_END);
    if (obj && dropLabelOnlyOptions(obj) > 0) text = toDelimited(obj);
  }
  return { text, usage, retryable: true };
}
