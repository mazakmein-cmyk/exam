// supabase/functions/exam-group-suggest/suggest.ts
//
// The pure half of "which exam group does this new category belong to?": what
// a request must look like, the prompt Gemini reads, the JSON shape it answers
// in, and how its answer is read back onto the groups the console already has.
//
// No Deno, no fetch, no clock, no imports: the Node tests run this file as it
// is, and index.ts is the only file in the function that touches the platform.
//
// ─── WHY THE EXISTING SPELLING WINS ──────────────────────────────────────────
// The console decides "existing group or new one" by the name that comes back,
// and the database files a category under a group BY NAME: admin_add_exam_category
// hands it to exam_group_ensure, which reuses a group only when exam_group_key
// matches. That key keeps the word "and" and drops the "&", so "Banking and
// Insurance" and "Banking & Insurance" are two different keys — and an answer
// passed through as Gemini spelled it would quietly open a second, near-identical
// group. Gemini writes either form. This file is the one place that sees both the
// reply and the list, so a reply that MEANS a listed group comes back in the
// list's own spelling, and only a name that matches nothing is called new.

// deno-lint-ignore no-explicit-any
type Json = any;

/**
 * The models tried, in order, when EXAM_GROUP_SUGGEST_MODEL is not set.
 *
 * Availability is per key (docs/ai-pdf-import.md): 2.5 Flash answers 404 on
 * three of the four platform keys and works only on the oldest project, so a
 * single model would make the key chain worthless here. 3.5 Flash is what the
 * PDF importer runs live; 2.5 Flash Lite is the topic tagger's lead. The call
 * walks every key on one model before moving to the next (index.ts).
 */
export const DEFAULT_MODEL_CHAIN = ["gemini-3.5-flash", "gemini-2.5-flash-lite", "gemini-2.5-flash"] as const;
/** The first model of the default chain. */
export const DEFAULT_MODEL = DEFAULT_MODEL_CHAIN[0];

/**
 * What one request may carry. The database stores names of at most 50
 * characters; the category gets some slack because the admin is still typing
 * it, and the add itself is what enforces the limit.
 */
export const MAX_CATEGORY_LENGTH = 80;
export const MAX_GROUPS = 100;
export const MAX_GROUP_LENGTH = 50;
/** The reason is meant to be one sentence; a longer one is cut, not refused. */
export const MAX_REASON_LENGTH = 240;

export type Suggestion = {
  /** A listed group in the list's own spelling, or a new name of at most 50 characters. */
  group: string;
  /** True when `group` is not one of the groups the request listed. */
  is_new: boolean;
  /** One sentence, possibly empty. */
  reason: string;
};

export type RequestCheck =
  | { ok: true; category: string; groups: string[] }
  | { ok: false; message: string };

// ─── Names ───────────────────────────────────────────────────────────────────

/** Trimmed, inner runs of whitespace collapsed: how the console stores a name. */
export const tidy = (value: string): string => value.trim().replace(/\s+/g, " ");

/**
 * groupKey from src/lib/examGroups.ts (the SQL exam_group_key), restated here
 * so this file keeps no imports and the function reads nothing outside
 * supabase/functions (the CLI would bundle a src/ import — ai-pdf-import and
 * the tagger rely on that — but this function takes nothing from src/, and
 * its test holds the two keys equal):
 * lower-case, everything that is not a letter, a mark or a digit dropped.
 * "SSC MTS" = "ssc-mts" = "SSCMTS". The marks (\p{M}) are Hindi vowel signs
 * and viramas: without them कल and काल would read as one group here and as
 * two everywhere else.
 */
export const groupKey = (value: string): string =>
  value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");

/** groupKey without the word "and", so "Banking and Insurance" finds "Banking & Insurance". */
const looseKey = (value: string): string =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((word) => word !== "" && word !== "and")
    .join("");

/** Do two names mean one group: the same key, or the same key with "and" left out? */
function sameName(a: string, b: string): boolean {
  const key = groupKey(a);
  if (!key) return false;
  if (key === groupKey(b)) return true;
  const loose = looseKey(a);
  return loose !== "" && loose === looseKey(b);
}

/** Length as the database's char_length counts it: code points, not UTF-16 units. */
const charLength = (value: string): number => Array.from(value).length;

/** The first `max` UTF-16 units of `text`, never half of a surrogate pair. */
const cut = (text: string, max: number): string => text.slice(0, max).replace(/[\uD800-\uDBFF]$/, "");

/** Tidied, blanks dropped, one name per key (the first spelling wins), order kept. */
function distinctNames(names: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    const name = tidy(String(raw ?? ""));
    const key = groupKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

/**
 * The listed group `name` means, in the list's own spelling: same key first,
 * then same key with "and" left out. null when it means none of them.
 */
export function findExistingGroup(name: string, groups: string[]): string | null {
  const key = groupKey(name);
  if (!key) return null;
  const listed = distinctNames(groups);
  const exact = listed.find((group) => groupKey(group) === key);
  if (exact !== undefined) return exact;
  const loose = looseKey(name);
  if (!loose) return null;
  return listed.find((group) => looseKey(group) === loose) ?? null;
}

/**
 * A new name over the limit is cut at a word boundary where there is one.
 * The limit is counted in UTF-16 units, as the panel counts it: a name within
 * it is always within the database's 50 code points too.
 */
function capName(name: string): string {
  if (name.length <= MAX_GROUP_LENGTH) return name;
  const space = name.slice(0, MAX_GROUP_LENGTH + 1).lastIndexOf(" ");
  const head = space > 0 ? name.slice(0, space) : cut(name, MAX_GROUP_LENGTH);
  return head.replace(/[\s,;:&/-]+$/u, "").trim() || cut(name, MAX_GROUP_LENGTH).trim();
}

const clip = (text: string, max: number): string =>
  text.length > max ? cut(text, max - 1).trimEnd() + "…" : text;

// ─── The request ─────────────────────────────────────────────────────────────

/**
 * The body src/lib/examGroupSuggest.ts sends — { action: "suggest", category,
 * groups } — read into a tidy shape, or what is wrong with it. The messages
 * name the problem and never echo what the caller sent.
 */
export function readSuggestRequest(body: Json): RequestCheck {
  const bad = (message: string): RequestCheck => ({ ok: false, message });
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return bad('Send a JSON object: { "action": "suggest", "category": "...", "groups": [...] }.');
  }
  if (body.action !== "suggest") return bad('Unknown action. This function answers "suggest" only.');
  const category = typeof body.category === "string" ? tidy(body.category) : "";
  if (!groupKey(category)) return bad("Name the category: a string with at least one letter or digit.");
  if (charLength(category) > MAX_CATEGORY_LENGTH) {
    return bad(`The category name is longer than ${MAX_CATEGORY_LENGTH} characters.`);
  }
  if (!Array.isArray(body.groups)) return bad("groups must be a list of the existing group names.");
  if (body.groups.length > MAX_GROUPS) return bad(`groups holds more than ${MAX_GROUPS} names.`);
  // Counted as the database counts (char_length): the request carries EVERY
  // group, so one stored name this check refused would refuse every request.
  for (const entry of body.groups) {
    if (typeof entry !== "string") return bad("Every entry in groups must be a string.");
    if (charLength(tidy(entry)) > MAX_GROUP_LENGTH) {
      return bad(`A group name is longer than ${MAX_GROUP_LENGTH} characters.`);
    }
  }
  return { ok: true, category, groups: distinctNames(body.groups) };
}

const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{1,80}$/;

/**
 * The models to try, in order: EXAM_GROUP_SUGGEST_MODEL as a comma- or
 * whitespace-separated list of model ids (one id is a chain of one), with
 * anything that is not a model id dropped and duplicates removed; the default
 * chain when nothing valid is left. Each name becomes part of a URL path, so
 * nothing else gets through.
 */
export function pickModels(raw: string | null | undefined): string[] {
  const out: string[] = [];
  for (const part of String(raw ?? "").split(/[\s,]+/)) {
    const id = part.trim().replace(/^models\//, "");
    if (MODEL_ID.test(id) && !out.includes(id)) out.push(id);
  }
  return out.length ? out : [...DEFAULT_MODEL_CHAIN];
}

/** The first model pickModels would try. */
export function pickModel(raw: string | null | undefined): string {
  return pickModels(raw)[0];
}

// ─── The prompt and the reply's shape ────────────────────────────────────────

const OTHERS_KEY = groupKey("Others");

/**
 * What Gemini reads. The groups go one per line, tidied, so a name can never
 * break onto a line of its own; the category is JSON-quoted for the same
 * reason. "Others" gets a line of its own only when it is listed: it is the
 * catch-all, and a model told only to "prefer an existing group" would answer
 * it for every exam that fits nothing else — the same answer the panel already
 * shows when there is no suggestion at all.
 */
export function buildPrompt(category: string, groups: string[]): string {
  const names = distinctNames(groups);
  const hasOthers = names.some((name) => groupKey(name) === OTHERS_KEY);
  return [
    "You file Indian competitive exams under exam groups for a mock-test library.",
    "",
    "Existing groups, one per line:",
    ...(names.length ? names : ["(none yet)"]),
    "",
    `Exam category to file: ${JSON.stringify(tidy(category))}`,
    "",
    "How to answer:",
    "- Prefer an existing group. If one fits, reply with its name spelled exactly as it is listed above.",
    "- Only when none fits, propose a new group: short, Title Case, at most three words, a broad stream like " +
      'the existing ones ("Engineering", "Banking & Insurance"). Never use the exam\'s own name as the group.',
    ...(hasOthers
      ? [
          '- "Others" is the catch-all for exams that belong to no stream. Do not choose it just because no other ' +
            "group fits: propose a new group instead. Choose it only when no broad stream describes the exam.",
        ]
      : []),
    "- Give the reason in one sentence.",
    "",
    'Reply with JSON only, in this shape: {"group": "<group name>", "reason": "<one sentence>"}',
  ].join("\n");
}

/**
 * The responseSchema sent with JSON mode (topic-tagger's buildBody, rung 0).
 * Only the fields the tagger's schemas already use on these keys — type,
 * properties, required — because this function makes ONE call and has no
 * ladder to step down if Gemini refuses a field.
 */
export const suggestionSchema = (): Json => ({
  type: "OBJECT",
  properties: { group: { type: "STRING" }, reason: { type: "STRING" } },
  required: ["group", "reason"],
});

// ─── Reading the reply ───────────────────────────────────────────────────────

/** Index of the "}" that closes the "{" at `start`, strings and escapes respected; -1 if none. */
function closingBrace(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
    } else if (c === "{") {
      depth++;
    } else if (c === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * The first {...} in `text` that parses as a JSON object. JSON mode makes the
 * whole reply that object; a model that ignores the mime type may wrap it in a
 * ```json fence or open with a sentence, and both are read the same way.
 */
export function firstJsonObject(text: string): Record<string, Json> | null {
  const s = typeof text === "string" ? text : "";
  let start = s.indexOf("{");
  for (let tries = 0; start >= 0 && tries < 20; tries++) {
    const end = closingBrace(s, start);
    if (end > start) {
      try {
        const value = JSON.parse(s.slice(start, end + 1));
        if (value && typeof value === "object" && !Array.isArray(value)) return value;
      } catch {
        /* not JSON from this brace: try the next one */
      }
    }
    start = s.indexOf("{", start + 1);
  }
  return null;
}

/**
 * Gemini's reply → the suggestion, or null when it names no usable group.
 * `groups` is the list the request offered: a reply that means one of them
 * comes back in its spelling with is_new false (see the top of this file).
 *
 * `category` is the name being filed. A NEW group that is only that name
 * again ("CLAT" under "CLAT") is no suggestion at all: the prompt forbids it,
 * and the panel's Add would open a group per exam and teach the database a
 * rule into it, where no suggestion leaves the row on "Others" and the admin's
 * own choice. That holds for the name as it would be OFFERED too — a reply
 * over 50 characters cut back to exactly the category's name is that name
 * again. A LISTED group of that name is still an answer — a category called
 * "SSC" belongs in the SSC group.
 */
export function parseReply(text: string, groups: string[], category = ""): Suggestion | null {
  const reply = firstJsonObject(text);
  if (!reply) return null;
  const named = typeof reply.group === "string" ? tidy(reply.group) : "";
  if (!groupKey(named)) return null;
  const reason = typeof reply.reason === "string" ? clip(tidy(reply.reason), MAX_REASON_LENGTH) : "";
  const capped = capName(named);
  const existing = findExistingGroup(named, groups) ?? findExistingGroup(capped, groups);
  if (existing) return { group: existing, is_new: false, reason };
  if (sameName(named, category) || sameName(capped, category)) return null;
  if (!groupKey(capped)) return null;
  return { group: capped, is_new: true, reason };
}
