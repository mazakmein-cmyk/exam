/**
 * sanitizeHtml.ts — the render-time boundary for creator-authored HTML.
 *
 * sanitizeStoredHtml is called from exactly one place (the tail of
 * renderMathInHtml, which every HTML-mode display path funnels through), with
 * one config (sanitizeConfig.js — see there for what is kept and why).
 *
 * sanitizeEditorHtml is the same boundary for the two WYSIWYG editors, which
 * put stored HTML into a contentEditable rather than displaying it
 * (EDITOR_SANITIZE_CONFIG in sanitizeConfig.js: the render config plus the
 * editors' own contenteditable="false" formula spans).
 *
 * The browser build uses DOMPurify's default instance, bound to the real
 * window. The node test suite constructs its own instance around jsdom with
 * the same imported configs, so what the tests prove is what ships.
 */
import DOMPurify from "dompurify";
import { SANITIZE_CONFIG, EDITOR_SANITIZE_CONFIG } from "./sanitizeConfig.js";

export function sanitizeStoredHtml(html: string): string {
  // DOMPurify.isSupported is false only in environments with no usable DOM.
  // The app only runs in browsers, but if that ever changes, failing CLOSED
  // (render nothing) is the only acceptable behavior for untrusted HTML —
  // returning it unsanitized would quietly reopen the hole everywhere.
  if (!DOMPurify.isSupported) return "";
  return DOMPurify.sanitize(html, SANITIZE_CONFIG as never) as unknown as string;
}

export function sanitizeEditorHtml(html: string): string {
  // Fails closed for the same reason as above: an empty editor is a nuisance,
  // script in a creator's session is an account takeover.
  if (!DOMPurify.isSupported) return "";
  return DOMPurify.sanitize(html, EDITOR_SANITIZE_CONFIG as never) as unknown as string;
}
