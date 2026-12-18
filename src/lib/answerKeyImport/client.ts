/**
 * client.ts — the browser half of "Upload key" in the Answer Key dialog.
 *
 * Three jobs, none of which the plain-JS engine can do (it has no DOM and no
 * network):
 *
 *  1. prepareImage — a screenshot straight off a 4K monitor or a phone photo
 *     is often 5-12 MB, over what the edge function accepts (4 MiB) and far
 *     more than Gemini needs to read a grid of numbers. Decode it, scale the
 *     long edge down to 2200 px, and re-encode as JPEG only when the format or
 *     the size calls for it (a PNG screenshot stays PNG, so small digits stay
 *     sharp).
 *  2. extractAnswerKeyFromImage — call the answer-key-extract function and
 *     turn its reply into the same KeyDoc the JSON road produces.
 *  3. applyAnswerKeyPlan — write the plan's "set" rows through the dialog's
 *     own onSaveAnswer, a few at a time, stopping at the first failure so the
 *     creator sees exactly how far it got and can press Save again for the
 *     rest.
 *
 * supabase.functions.invoke folds any non-2xx into `error` and keeps the body
 * on error.context (a Response); the function answers failures with
 * {error:{code,message}} — surface that instead of "non-2xx". A gateway 404
 * with no envelope means the function was never deployed (same pattern as
 * examGroupSuggest.ts).
 */
import { supabase } from "@/integrations/supabase/client";
import { keyDocFromExtract, countEntries } from "./keyDoc.js";
import type { KeyDoc } from "./keyDoc.js";
import type { PlanRow } from "./keyMatch.js";

export const ANSWER_KEY_EXTRACT_FUNCTION = "answer-key-extract";
export const ANSWER_KEY_JSON_GUIDE_PATH = "/answer-key-json-guide";

/** The function refuses an image whose decoded bytes are over this. */
export const MAX_UPLOAD_IMAGE_BYTES = 4 * 1024 * 1024;
/** Longest side sent to Gemini. A full answer-key grid reads fine at this size. */
export const MAX_IMAGE_EDGE = 2200;
const SENDABLE_MIME = new Set(["image/png", "image/jpeg", "image/webp"]);
const JPEG_QUALITY = 0.9;
/** Section hints the function accepts (readExtractRequest caps). */
const MAX_HINT_SECTIONS = 50;
const MAX_HINT_NAME = 80;
/** The paper's name the function keeps (extract.ts MAX_TITLE_LENGTH). */
const MAX_HINT_TITLE = 120;

export class AnswerKeyUploadError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 0) {
    super(message);
    this.name = "AnswerKeyUploadError";
    this.code = code;
    this.status = status;
  }
}

export const UNREADABLE_IMAGE_MESSAGE = "Could not read this image. Use a PNG or JPG screenshot.";
export const IMAGE_TOO_LARGE_MESSAGE =
  "This image is too large even after shrinking it. Crop it to the answer key and try again.";

// ── 1. The picture ───────────────────────────────────────────────────────

export type PreparedImage = {
  /** Base64 without the `data:` prefix. */
  base64: string;
  mime: "image/png" | "image/jpeg" | "image/webp";
  width: number;
  height: number;
  /** Decoded size of `base64`. */
  bytes: number;
};

/** Decoded length of a base64 string, without decoding it. */
export function base64Bytes(b64: string): number {
  const s = b64.replace(/\s+/g, "");
  const padding = s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((s.length * 3) / 4) - padding);
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsDataURL(blob);
  });
}

/** "data:image/png;base64,AAAA" → { mime, base64 }, or null. */
function splitDataUrl(url: string): { mime: string; base64: string } | null {
  const m = /^data:([^;,]+)?(?:;[^,]*)?;base64,(.*)$/s.exec(url);
  if (!m || !m[2]) return null;
  return { mime: (m[1] || "").toLowerCase(), base64: m[2] };
}

type Decoded = { source: CanvasImageSource; width: number; height: number; close: () => void };

function decodeWithImg(file: Blob): Promise<Decoded> {
  return new Promise((resolve, reject) => {
    if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function" || typeof Image === "undefined") {
      reject(new Error("no image decoder"));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    const timer = setTimeout(() => {
      URL.revokeObjectURL(url);
      reject(new Error("image decode timed out"));
    }, 20_000);
    img.onload = () => {
      clearTimeout(timer);
      resolve({
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        close: () => URL.revokeObjectURL(url),
      });
    };
    img.onerror = () => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      reject(new Error("image decode failed"));
    };
    img.src = url;
  });
}

async function decodeImage(file: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file);
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close?.() };
    } catch {
      /* fall back to an <img> (older Safari) */
    }
  }
  return decodeWithImg(file);
}

/** Draws the decoded picture at width × height and encodes it. Null when the browser cannot. */
function encodeOnCanvas(
  img: Decoded,
  width: number,
  height: number,
  mime: "image/png" | "image/jpeg" | "image/webp",
): { mime: string; base64: string } | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  if (mime === "image/jpeg") {
    // JPEG has no transparency: a transparent PNG would turn black behind
    // black digits. Paper is white.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img.source, 0, 0, width, height);
  let url = "";
  try {
    url = canvas.toDataURL(mime, mime === "image/png" ? undefined : JPEG_QUALITY);
  } catch {
    return null;
  } finally {
    // A 2200 px canvas holds ~19 MB until it is collected, and iOS Safari
    // refuses new canvases once its total is used up (a creator retrying a
    // few photos would get "Could not read this image"). Let it go now.
    canvas.width = 0;
    canvas.height = 0;
  }
  const parts = splitDataUrl(url);
  // A browser that cannot write the asked format silently writes PNG.
  if (!parts || !SENDABLE_MIME.has(parts.mime)) return null;
  return parts;
}

/**
 * A picked, dropped or pasted image → what the function accepts.
 *
 * @throws AnswerKeyUploadError 'unreadable_image' when the file is not a
 *   picture this browser can open (a PDF, a HEIC the browser cannot decode),
 *   'image_too_large' when it is still over 4 MiB as a JPEG.
 */
export async function prepareImage(file: File | Blob): Promise<PreparedImage> {
  if (!file || typeof (file as Blob).size !== "number" || file.size === 0) {
    throw new AnswerKeyUploadError("unreadable_image", UNREADABLE_IMAGE_MESSAGE);
  }
  const type = (file.type || "").toLowerCase();
  if (type && !type.startsWith("image/")) {
    throw new AnswerKeyUploadError("unreadable_image", UNREADABLE_IMAGE_MESSAGE);
  }

  let img: Decoded;
  try {
    img = await decodeImage(file);
  } catch {
    throw new AnswerKeyUploadError("unreadable_image", UNREADABLE_IMAGE_MESSAGE);
  }
  try {
    if (!(img.width > 0) || !(img.height > 0)) {
      throw new AnswerKeyUploadError("unreadable_image", UNREADABLE_IMAGE_MESSAGE);
    }
    const longest = Math.max(img.width, img.height);
    const scale = longest > MAX_IMAGE_EDGE ? MAX_IMAGE_EDGE / longest : 1;
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const sendable = SENDABLE_MIME.has(type);

    let out: { mime: string; base64: string } | null = null;
    if (scale === 1 && sendable && file.size <= MAX_UPLOAD_IMAGE_BYTES) {
      // Already fine: send the file's own bytes, untouched.
      out = splitDataUrl(await readAsDataUrl(file));
      if (out) out.mime = type;
    } else if (scale < 1 && sendable) {
      out = encodeOnCanvas(img, width, height, type as PreparedImage["mime"]);
    }
    if (!out || base64Bytes(out.base64) > MAX_UPLOAD_IMAGE_BYTES || !SENDABLE_MIME.has(out.mime)) {
      const jpeg = encodeOnCanvas(img, width, height, "image/jpeg");
      if (!jpeg) throw new AnswerKeyUploadError("unreadable_image", UNREADABLE_IMAGE_MESSAGE);
      out = jpeg;
    }
    const bytes = base64Bytes(out.base64);
    if (bytes > MAX_UPLOAD_IMAGE_BYTES) {
      throw new AnswerKeyUploadError("image_too_large", IMAGE_TOO_LARGE_MESSAGE);
    }
    return { base64: out.base64, mime: out.mime as PreparedImage["mime"], width, height, bytes };
  } finally {
    img.close();
  }
}

// ── 2. The function call ─────────────────────────────────────────────────

export type ExamHints = {
  /** The paper's name: Gemini uses it only to pick or check a version (Set A, Shift 1) of a key. */
  title?: string;
  sections: { name: string; count: number; first: number | null; last: number | null }[];
};

/**
 * The paper's sections as the function's prompt names them: "Physics: 30
 * questions, numbered 1 to 30". Excluded questions count — they still hold a
 * number in the printed key. With `title` (the paper's name, tidied and cut
 * at 120), the hints carry it too; a blank or missing one is left out, so the
 * hints stay { sections }.
 */
export function examHints(
  sections: { id: string; name: string }[],
  questions: { section_id: string; q_no: number }[],
  title?: string | null,
): ExamHints {
  const list = Array.isArray(sections) ? sections : [];
  const qs = Array.isArray(questions) ? questions : [];
  const name =
    typeof title === "string"
      ? title.replace(/\s+/g, " ").trim().slice(0, MAX_HINT_TITLE).replace(/[\uD800-\uDBFF]$/, "").trim()
      : "";
  const hints: ExamHints = {
    sections: list.slice(0, MAX_HINT_SECTIONS).map((s) => {
      const nums = qs
        .filter((q) => q.section_id === s.id)
        .map((q) => Number(q.q_no))
        .filter((n) => Number.isInteger(n));
      return {
        name: String(s.name ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_HINT_NAME),
        count: qs.filter((q) => q.section_id === s.id).length,
        first: nums.length > 0 ? Math.min(...nums) : null,
        last: nums.length > 0 ? Math.max(...nums) : null,
      };
    }),
  };
  return name ? { title: name, sections: hints.sections } : hints;
}

export const EMPTY_REPLY_MESSAGE = "No answer key was found in this picture.";

/**
 * Sends the picture to answer-key-extract and returns the key it read.
 *
 * @throws AnswerKeyUploadError with the function's own code (not_enabled,
 *   not_configured, gemini_failed, blocked, empty_reply, sign_in_required,
 *   bad_request), 'not_deployed' for a gateway 404, 'request_failed' else.
 */
export async function extractAnswerKeyFromImage(
  image: Pick<PreparedImage, "base64" | "mime">,
  exam?: ExamHints | null,
): Promise<KeyDoc> {
  const body: Record<string, unknown> = { image: image.base64, mime: image.mime };
  if (exam && Array.isArray(exam.sections) && exam.sections.length > 0) body.exam = exam;

  const { data, error } = await supabase.functions.invoke(ANSWER_KEY_EXTRACT_FUNCTION, { body });
  if (error) {
    let code = "request_failed";
    let message = error.message || "The picture could not be read.";
    let status = 0;
    const ctx = (error as any)?.context;
    if (ctx && typeof ctx.json === "function") {
      status = typeof ctx.status === "number" ? ctx.status : 0;
      try {
        const j = await ctx.json();
        if (j?.error?.code) code = String(j.error.code);
        if (j?.error?.message) message = String(j.error.message);
        // An empty_reply with no message of its own reads as the fixed line,
        // never as supabase-js' "non-2xx status code".
        else if (code === "empty_reply") message = EMPTY_REPLY_MESSAGE;
      } catch {
        /* body was not JSON */
      }
    }
    if (status === 404 && code === "request_failed") {
      code = "not_deployed";
      message = `The screenshot reader is not deployed on this project yet (${ANSWER_KEY_EXTRACT_FUNCTION}).`;
    }
    // verify_jwt: the gateway itself refuses an expired or missing session
    // with a 401 that carries no envelope. Retrying cannot help; signing in can.
    if (status === 401 && code === "request_failed") code = "sign_in_required";
    throw new AnswerKeyUploadError(code, message, status);
  }
  const envelope = (data as any)?.error;
  if (envelope && typeof envelope === "object") {
    const code = String(envelope.code ?? "request_failed");
    throw new AnswerKeyUploadError(
      code,
      String(envelope.message ?? (code === "empty_reply" ? EMPTY_REPLY_MESSAGE : "The screenshot reader refused.")),
      200,
    );
  }
  const key = (data as any)?.key;
  if (!key || key.found === false || !Array.isArray(key.groups)) {
    throw new AnswerKeyUploadError("empty_reply", EMPTY_REPLY_MESSAGE, 200);
  }
  const doc = keyDocFromExtract(data) as KeyDoc;
  if (countEntries(doc) === 0) throw new AnswerKeyUploadError("empty_reply", EMPTY_REPLY_MESSAGE, 200);
  return doc;
}

/** The red line the upload view shows for a failed screenshot (§7.4). */
export function uploadErrorMessage(err: unknown): string {
  const code = err instanceof AnswerKeyUploadError ? err.code : (err as any)?.code;
  const message = typeof (err as any)?.message === "string" ? (err as any).message.trim() : "";
  switch (code) {
    case "not_enabled":
      return "AI reading is not switched on for your account. Use the JSON way instead.";
    case "not_deployed":
      return "The screenshot reader is not set up on this site yet. Use the JSON way, or tell the MockSetu admin (function answer-key-extract).";
    case "empty_reply":
      // The function's message is the reply's own note when it had one ("This
      // key lists question IDs, not question numbers. Upload a key with …"):
      // it says what to upload instead, so it is shown as it is.
      return message && message !== EMPTY_REPLY_MESSAGE
        ? message
        : "No answer key was found in this picture. Try a clearer screenshot that shows the question numbers and the answers.";
    case "gemini_failed":
    case "blocked":
    case "not_configured":
      return message || "Could not read the picture. Try again in a moment.";
    case "unreadable_image":
      return message || UNREADABLE_IMAGE_MESSAGE;
    case "image_too_large":
      return message || IMAGE_TOO_LARGE_MESSAGE;
    case "sign_in_required":
      return "Your session has expired. Sign in again.";
    default:
      return "Could not read the picture. Try again in a moment.";
  }
}

// ── 3. Saving ────────────────────────────────────────────────────────────

export type ApplyResult = {
  saved: number;
  failed: null | { row: PlanRow; message: string };
};

/**
 * Writes every `set` row through `save`, `concurrency` at a time, in row
 * order. On the first failure no new write starts; the ones already running
 * are awaited (and counted when they succeed). Calling it again with the
 * rows not yet saved is the retry.
 */
export async function applyAnswerKeyPlan(
  rows: PlanRow[],
  save: (row: PlanRow) => Promise<unknown>,
  options: {
    concurrency?: number;
    onProgress?: (done: number, total: number) => void;
    onSaved?: (row: PlanRow, result: unknown) => void;
  } = {},
): Promise<ApplyResult> {
  const todo = (Array.isArray(rows) ? rows : []).filter((r) => r && r.status === "set");
  const total = todo.length;
  const limit = Math.max(1, Math.floor(options.concurrency ?? 4));
  let next = 0;
  let saved = 0;
  let failed: ApplyResult["failed"] = null;

  const worker = async () => {
    while (failed === null && next < total) {
      const row = todo[next++];
      try {
        const result = await save(row);
        saved += 1;
        options.onSaved?.(row, result);
        options.onProgress?.(saved, total);
      } catch (err: any) {
        if (failed === null) {
          const message =
            (typeof err?.message === "string" && err.message.trim()) ||
            (typeof err === "string" && err.trim()) ||
            "The save did not go through";
          failed = { row, message };
        }
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(limit, total) }, worker));
  return { saved, failed };
}
