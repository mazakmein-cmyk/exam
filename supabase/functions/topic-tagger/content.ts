// supabase/functions/topic-tagger/content.ts
//
// A stored question → the few hundred characters Gemini needs to place it in a
// syllabus. Pure text work: no Deno, no network, so the Node tests run this
// exact file.
//
// What a stored question looks like (src/services/jsonImportParser.ts and the
// WYSIWYG editors):
//
//   • `text` is HTML — <p>, <br>, lists, tables, inline <img> — with LaTeX left
//     as "$…$" source;
//   • a comprehension question is two divs,
//       <div class="passage-section">…</div><div class="question-section">…</div>
//   • a formula inserted with the editor's button is BAKED KaTeX: the same
//     expression three times over (a MathML twin, the LaTeX in an annotation,
//     and a glyph layer), which read as "3 3 4 \frac{3}{4} 4 3" once the tags
//     are stripped;
//   • `options` is a JSON array of strings in the same dialect;
//   • a figure sits in image_url / image_urls, or inline as <img src>.
//
// Entity decoding and the KaTeX unwrapping are the browser's own —
// src/lib/questionPreview.js, the module behind the creator's question list —
// imported by relative path the way ai-pdf-import imports
// src/lib/extractionPrompt.js (`supabase functions deploy` bundles it). What
// differs from that row preview is deliberate:
//
//   • the PASSAGE is kept: a comprehension question is classified by its
//     passage, and a row preview is not;
//   • TABLE cells are kept, flattened to words: "District Percentage of
//     teachers A 20% B 25%" is exactly what says "data interpretation";
//   • a long text is cut in the MIDDLE, not at the end: the stem that closes a
//     passage is the most informative sentence in it.

import { decodeEntities, extractImageUrls, unwrapBakedMath } from "../../../src/lib/questionPreview.js";

export const SNIPPET_MAX = 700;
export const SNIPPET_HEAD = 420;
export const SNIPPET_TAIL = 240;
export const OPTION_MAX = 60;
export const OPTION_COUNT = 5;
/** Below this many characters of text, a question with a picture is "about" the picture. */
export const IMAGE_TEXT_BELOW = 25;

// Tags that do not separate words: "H<sub>2</sub>O" is one word, "<b>Not</b>e"
// is one word. Everything else is a boundary.
const INLINE_TAG =
  /<\/?(?:b|i|u|s|em|strong|span|font|small|big|mark|a|sub|sup|code|kbd|abbr|cite|q|ins|del|label)\b[^>]*>/gi;
// A real tag starts with a letter right after "<" or "</". "x < 5 and y > 3"
// in an imported text is prose, and a looser pattern would swallow it.
const ANY_TAG = /<\/?[a-z][^>]*>/gi;
const WHITESPACE = /[\s ​-‍﻿]+/g;

/** Stored HTML → one line of plain text, LaTeX left as written. */
export function plainText(html: unknown): string {
  if (html === null || html === undefined) return "";
  let s = typeof html === "string" ? html : String(html);
  if (s.indexOf("<") !== -1) {
    // Baked KaTeX first: its three layers have to collapse to one BEFORE the
    // tags come off, or all three land in the prose.
    s = unwrapBakedMath(s)
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<sup\b[^>]*>/gi, "^")
      .replace(INLINE_TAG, "")
      .replace(ANY_TAG, " ");
  }
  // Entities are decoded AFTER the tags are gone, so an escaped "&lt;b&gt;"
  // stays the text it was written as.
  return String(decodeEntities(s)).replace(WHITESPACE, " ").trim();
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

/**
 * A long text as its opening and its close. Cut on UTF-16 units but never
 * through a surrogate pair: math italics from a PDF ("𝑥") live outside the
 * BMP, and half of one is not valid text to send anywhere.
 */
export function clipMiddle(text: string): string {
  if (text.length <= SNIPPET_MAX) return text;
  let head = text.slice(0, SNIPPET_HEAD);
  let tail = text.slice(text.length - SNIPPET_TAIL);
  if (isHighSurrogate(head.charCodeAt(head.length - 1))) head = head.slice(0, -1);
  if (isLowSurrogate(tail.charCodeAt(0))) tail = tail.slice(1);
  return head.trimEnd() + " … " + tail.trimStart();
}

function clipEnd(text: string, max: number): string {
  if (text.length <= max) return text;
  let head = text.slice(0, max - 1);
  if (isHighSurrogate(head.charCodeAt(head.length - 1))) head = head.slice(0, -1);
  return head.trimEnd() + "…";
}

/** The options as short plain strings: at most five, at most 60 characters each. */
export function optionStrings(options: unknown): string[] {
  let raw: unknown[] = [];
  if (Array.isArray(options)) raw = options;
  else if (options && typeof options === "object") raw = Object.values(options as Record<string, unknown>);
  else if (typeof options === "string" && options.trim()) {
    // jsonb arrives parsed; a string here is either a double-encoded array or
    // a single option.
    try {
      const parsed = JSON.parse(options);
      raw = Array.isArray(parsed) ? parsed : [options];
    } catch {
      raw = [options];
    }
  }
  const out: string[] = [];
  for (const item of raw) {
    if (out.length >= OPTION_COUNT) break;
    let value: unknown = item;
    if (item && typeof item === "object") {
      const o = item as Record<string, unknown>;
      value = o.text ?? o.label ?? o.value ?? o.option ?? o.content ?? "";
    }
    const text = plainText(value);
    if (text) out.push(clipEnd(text, OPTION_MAX));
  }
  return out;
}

const SENDABLE_IMAGE = /^(?:https?:\/\/|data:image\/[a-z0-9.+-]+;base64,)/i;

/**
 * The pictures of a question that can actually be sent: the image columns
 * first, then any <img> written into the text. Relative paths and blob: URLs
 * mean nothing outside the browser that made them and are left out.
 */
export function usableImages(question: { text?: unknown; image_urls?: unknown }): string[] {
  const out: string[] = [];
  const add = (candidate: unknown) => {
    if (typeof candidate !== "string") return;
    const url = candidate.trim();
    if (url && SENDABLE_IMAGE.test(url) && !out.includes(url)) out.push(url);
  };
  if (Array.isArray(question.image_urls)) question.image_urls.forEach(add);
  if (typeof question.text === "string" && /<img\b/i.test(question.text)) {
    (extractImageUrls(question.text) as unknown[]).forEach(add);
  }
  return out;
}

export type Snippet = {
  /** What the prompt prints for this question: the text, cut, then the options. */
  text: string;
  /** The whole text, stripped, uncut and without the options. */
  bare: string;
  /** The picture to send along, when the text alone says too little. */
  image: string | null;
  needsImage: boolean;
  /** Nothing Gemini could read: no text and no picture that can be sent. */
  empty: boolean;
};

export function buildSnippet(question: { text?: unknown; options?: unknown; image_urls?: unknown }): Snippet {
  const bare = plainText(question.text);
  const options = optionStrings(question.options);
  const images = usableImages(question);
  const needsImage = bare.length < IMAGE_TEXT_BELOW && images.length > 0;
  let text = clipMiddle(bare);
  if (options.length) text += (text ? "\n" : "") + "Options: " + options.join(" | ");
  return {
    text,
    bare,
    image: needsImage ? images[0] : null,
    needsImage,
    empty: bare.length === 0 && !needsImage,
  };
}
