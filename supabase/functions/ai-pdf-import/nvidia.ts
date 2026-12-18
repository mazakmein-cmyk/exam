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
//   • With thinking off the model wrote options of its own for a question that
//     prints none. A short last rule (OPTIONS_RULE) stops some of that;
//     dropLabelOnlyOptions() turns label-only options ("(1)".."(4)") back into
//     a placeholder and flags bare "1".."4" for the creator to check.
//   • The free tier allows about four requests in flight per NVIDIA ACCOUNT
//     (not per key); the orchestrator caps a job at NVIDIA_MAX_IN_FLIGHT and a
//     429 comes back as "busy", which pauses and retries on NVIDIA.
//
// Secret: NVIDIA_API_KEY.

import { encodeBase64 } from "./pdf.ts";
import { JSON_END, JSON_START, extractDelimitedJson, toDelimited } from "./merge.ts";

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

/** The index pass's window on this model: the last (or first) four pages. */
export function nvidiaKeyWindow(pages: number, which: "tail" | "head"): { from: number; to: number; ctxTo: number; path: null } {
  const total = Math.max(1, Math.trunc(pages));
  const len = Math.min(NVIDIA_MAX_IMAGES, total);
  if (which === "head") return { from: 1, to: len, ctxTo: len, path: null };
  return { from: total - len + 1, to: total, ctxTo: total, path: null };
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

/**
 * Appended to EXTRACTION prompts only (never the index pass, never Gemini's).
 * Last, because a later instruction wins over an earlier one.
 */
export const OPTIONS_RULE = `

═══════════════════════════════════════════════════════════════════
LAST RULE — OPTIONS COME ONLY FROM THE PAGE
═══════════════════════════════════════════════════════════════════
You are reading PICTURES of the pages. A question's options are the choices
PRINTED under it, labelled (1)(2)(3)(4), (a)(b)(c)(d) or A B C D. If no such
choices are printed for a question, it has NO options: emit the PLACEHOLDER
exactly as described above (the two sentinel option strings,
"correct_answer": null). Never write options yourself — not "1","2","3","4",
not "0","1","2","3", not the answer, not plausible values. A printed answer
such as "Ans. (2)" under a question with no printed choices is a NUMERIC
answer: carry it in that question's needs_manual_review reason as "(key: 2)".

ANSWERS PRINTED ON YOUR PAGES: the transcribed key above was read from a few
pages only, so it often has NO token for a question on your pages. Then look
under that question on YOUR pages — "Ans. (3)", "Answer: B", a ticked or bold
option. If its answer is printed there, USE IT: convert the label to the
zero-based index of that option exactly as PASS 3 says ("(1)" → "0",
"(3)" → "2"). "correct_answer": null only when no answer is printed anywhere
you can see.

SECTIONS: name each question's section from the heading on your pages or, when
no heading is on your pages, from what the question is about (a chemistry
question belongs to Chemistry), using my EXACT section names.
`;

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

export type NvidiaOutcome = { text?: string; usage?: Json; error?: string; retryable: boolean };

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
