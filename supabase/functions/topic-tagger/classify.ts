// supabase/functions/topic-tagger/classify.ts
//
// Claimed units → results for topic_tagger_apply. Pure given a `callModel`
// function: no Deno, no database, no clock — the run loop hands those in.
//
//   Stage A   subject, for the units whose subject is not already known from
//             their section (or from the exam having only one subject);
//   Stage B   chapter + topic inside the subject;
//   reroute   a unit Stage B says is "not this subject" goes through Stage A
//             once, with the whole subject list, and then through Stage B again;
//   confirm   one call per subject asking whether the names Gemini proposed are
//             really new, before they become rows an admin has to review.
//
// WHAT A FAILURE MEANS is the part that must not be blurred:
//
//   infra      keys, models, network, budget. Never counts against a question:
//              the unit comes back in 30 seconds with its attempt count
//              untouched. A batch that was never SENT is not even that — it is
//              released, due again at once.
//   question   Gemini answered and there is still no usable answer for this
//              one unit: skipped twice, an impossible number, a blocked prompt
//              that is this question alone. Counts, and backs off.
//
// A reply is judged item by item. Whatever part of it is valid is used; the
// rest forms the retry set, which gets ONE more call. A reply that cannot be
// read at all, or that Gemini declined to write, says something about SOME
// question in the batch, so the batch is halved once to corner it — and what
// is still unresolved after that is released, not failed: no question is
// blamed for sharing a batch with another.
//
// The syllabus is a WORKING copy for the length of a run. A name Gemini
// proposes is added to it at once, as an entry without an id, so the next
// batch sees it in its list and picks it by number instead of inventing its
// own wording for the same thing.

import { IMAGE_TEXT_BELOW, buildSnippet } from "./content.ts";
import type { Snippet } from "./content.ts";
import type { ApplyReply, ApplyResult, SyllabusTree, Unit } from "./db.ts";
import type { MissingImage, ModelRequest, ModelResult } from "./models.ts";
import {
  buildConfirmPrompt,
  buildSubjectPrompt,
  buildTopicPrompt,
  confirmSchema,
  letterLabel,
  subjectSchema,
  topicSchema,
} from "./prompts.ts";
import type { ConfirmProposal, PromptQuestion } from "./prompts.ts";

// deno-lint-ignore no-explicit-any
type Json = any;

/** More than this share of a batch coming back as NEW entries is a runaway. */
export const RUNAWAY_SHARE = 0.4;
/** … but only in a subject that already has a real list to choose from, */
export const RUNAWAY_MIN_TOPICS = 20;
/** … and only for a batch big enough for a share to mean anything. */
export const RUNAWAY_MIN_BATCH = 5;
/** Confirm-new is worth a call only when there are siblings to confuse a proposal with. */
export const CONFIRM_MIN_SIBLINGS = 5;
export const CONFIRM_MAX_PROPOSALS = 40;

/**
 * Where a unit that is "not a real question" ("asdsa", "test") is filed: the
 * create path of an ordinary result, so the database needs nothing new. The
 * subject is never printed in a list and never counts as one of the exam's
 * subjects — the verdict is the only way in, and an admin finds the lot in
 * one place.
 */
export const RESERVED_SUBJECT = "Unclassified";
export const RESERVED_CHAPTER = "Unclassified";
export const RESERVED_TOPIC = "Not a Real Question";
/** More than this share of a batch coming back "not a real question" is suspect, */
export const NOT_REAL_SHARE = 0.5;
/** … in a batch big enough for a share to mean anything. */
export const NOT_REAL_MIN_BATCH = 6;

// ─── Reading a reply ─────────────────────────────────────────────────────────

function tryParse(text: string): Json | undefined {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** JSON.parse, forgiving the one mistake models make in hand-written JSON: a trailing comma. */
function parseLoose(text: string): Json | undefined {
  return tryParse(text) ?? tryParse(text.replace(/,(\s*[}\]])/g, "$1"));
}

const isItem = (value: Json): boolean =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value) && ("q" in value || "p" in value);

/**
 * The complete objects inside a reply that was cut off mid-array. A reply that
 * stops at `{"q":7,"t` still answered questions 1 to 6, and those answers are
 * as good as any.
 */
function salvageItems(text: string): Json[] {
  const key = text.indexOf('"items"');
  const from = text.indexOf("[", key === -1 ? 0 : key);
  if (from === -1) return [];
  const out: Json[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let i = from + 1; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === "}") {
      if (depth > 0 && --depth === 0 && start !== -1) {
        const item = tryParse(text.slice(start, i + 1));
        if (item && typeof item === "object") out.push(item);
        start = -1;
      }
    } else if (ch === "]" && depth === 0) break;
  }
  return out;
}

/**
 * A model reply → its items, or null when there is nothing to read.
 *
 * In JSON mode the text IS the object. On the lower rungs of the request
 * ladder it may arrive in a code fence, wrapped in a sentence, or cut off at
 * the token limit — all three are read rather than thrown away.
 */
export function parseReply(text: unknown): { items: Json[]; truncated: boolean } | null {
  if (typeof text !== "string") return null;
  let s = text.trim();
  if (!s) return null;
  const fence = /```(?:json)?\s*([\s\S]*?)(?:```|$)/i.exec(s);
  if (fence && fence[1].trim()) s = fence[1].trim();

  // 1. The text is the reply: { "items": [...] }, a bare array, or one bare item.
  const whole = parseLoose(s);
  if (Array.isArray(whole)) return { items: whole, truncated: false };
  if (whole && typeof whole === "object" && Array.isArray(whole.items)) return { items: whole.items, truncated: false };
  if (isItem(whole)) return { items: [whole], truncated: false };

  // 2. The reply sits inside a sentence: the outermost { … }.
  const open = s.indexOf("{");
  const close = s.lastIndexOf("}");
  const inner = open !== -1 && close > open ? parseLoose(s.slice(open, close + 1)) : undefined;
  if (inner && typeof inner === "object" && Array.isArray(inner.items)) return { items: inner.items, truncated: false };

  // 3. Cut off, or wrapped in something with braces of its own: whatever
  //    complete items the list holds.
  const salvaged = salvageItems(s);
  if (salvaged.length) return { items: salvaged, truncated: true };

  // 4. One bare item inside a sentence.
  return isItem(inner) ? { items: [inner], truncated: false } : null;
}

// ─── Names ───────────────────────────────────────────────────────────────────

/** Trim, collapse spaces, drop wrapping quotes and trailing punctuation. */
export function cleanName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  let s = raw.replace(/\s+/g, " ").trim();
  for (let i = 0; i < 3; i++) {
    const before = s;
    s = s
      .replace(/^["'`“”‘’«»]+|["'`“”‘’«»]+$/g, "")
      .replace(/[.,;:]+$/g, "")
      .trim();
    if (s === before) break;
  }
  return s;
}

/**
 * Steps 1–4 of the database's canonical key (syllabus_norm_key): lower-case,
 * "&" → "and", apostrophes and dots dropped, everything else that is not a
 * letter or digit → one space. The database goes further (stop-words,
 * stemming, word order); this is deliberately the SUBSET, so two names that
 * fold equal here are certain to be the same node there. It is used to
 * recognise a "new" name that is in fact printed in the list — nothing more.
 */
export function foldName(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’‘`.]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const CATCH_ALL = new Set([
  "misc", "miscellaneous", "other", "others", "general", "unknown", "none", "n a", "na", "topic", "chapter",
  "subject", "new topic", "new chapter", "new subject", "uncategorized", "uncategorised", "not applicable",
]);
const FILLER = new Set("the of and in on for to with by from into at as its their or a an".split(" "));

/** Why a proposed name is unacceptable, or null when it is fine. */
export function nameProblem(name: string): string | null {
  if (name.length < 2 || name.length > 80) return "must be 2 to 80 characters";
  if (!/[A-Za-z]/.test(name)) return "must be in English";
  const key = foldName(name);
  if (!key) return "must be in English";
  if (CATCH_ALL.has(key)) return "is a catch-all, not a concept";
  if (key.split(" ").every((word) => FILLER.has(word))) return "has no real word in it";
  return null;
}

/**
 * foldName, then filler words, a plural "s" and word order dropped — closer
 * to the database's key, so "Not Real Questions" or "Question, Not a Real" is
 * recognised as the reserved name it would resolve to there.
 */
function looseKey(name: string): string {
  return foldName(name)
    .split(" ")
    .filter((word) => word && !FILLER.has(word))
    .map((word) => (word.length > 3 && word.endsWith("s") && !/(?:ss|us|is)$/.test(word) ? word.slice(0, -1) : word))
    .sort()
    .join(" ");
}
const RESERVED_KEYS = new Set([RESERVED_SUBJECT, RESERVED_CHAPTER, RESERVED_TOPIC].map(looseKey));

/** A name only the "not a real question" verdict may file under. */
export const isReservedName = (name: string): boolean => RESERVED_KEYS.has(looseKey(name));

/**
 * "Unclassified > Unclassified > Not a Real Question", as topic_tagger_claim
 * prints a current tag. Only the topic is read — the same rule listedChapters
 * hides it by: an admin may have renamed the subject, merged it into a real
 * one or moved the topic into a real chapter, and the bucket is still the
 * bucket. A tag the lists do not offer must not be shown as one to keep.
 */
function isReservedPath(path: string | null): boolean {
  const parts = typeof path === "string" ? path.split(" > ") : [];
  return parts.length >= 1 && looseKey(parts[parts.length - 1]) === looseKey(RESERVED_TOPIC);
}

// ─── Validating a reply ──────────────────────────────────────────────────────

export type SubjectAnswer = { kind: "listed"; index: number } | { kind: "new"; name: string } | { kind: "notReal" };
export type TopicAnswer =
  | { kind: "listed"; index: number }
  | { kind: "newTopic"; chapter: number; topic: string }
  | { kind: "newChapter"; chapter: string; topic: string }
  | { kind: "reroute" }
  | { kind: "notReal" };
export type ConfirmAnswer = { kind: "same"; no: number } | { kind: "as"; label: string } | { kind: "new" };

/** `answers` are usable; `problems` say why an item was not. A question in neither was skipped. */
export type Validated<A> = { answers: Map<number, A>; problems: Map<number, string> };

/** An integer, or a string of one. `label` also accepts the printed form ("Q3", "C2") a schema-less reply may echo. */
function intOf(value: unknown, label?: "Q" | "C"): number | null {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (/^-?\d{1,6}$/.test(text)) return Number(text);
  const m = label ? new RegExp(`^${label}(\\d{1,6})$`, "i").exec(text) : null;
  return m ? Number(m[1]) : null;
}

/** Visit the FIRST item for each question number that was actually sent. */
function eachQuestion(items: Json[], sent: number[], visit: (q: number, item: Json) => void): void {
  const allowed = new Set(sent);
  const seen = new Set<number>();
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const q = intOf(item.q, "Q");
    if (q === null || !allowed.has(q) || seen.has(q)) continue;
    seen.add(q);
    visit(q, item);
  }
}

function newName(raw: unknown, what: string): { name: string } | { problem: string } {
  const name = cleanName(raw);
  if (!name) return { problem: `the new ${what} has no name` };
  // Not in nameProblem, which mirrors NAME_RULES: the prompts never print the
  // reserved names, so a model that writes one has guessed its way past -2.
  const problem = nameProblem(name) ?? (isReservedName(name) ? "is reserved for questions that are not real" : null);
  return problem ? { problem: `the new ${what} name "${name.slice(0, 40)}" ${problem}` } : { name };
}

export function validateSubjects(items: Json[], sent: number[], subjectCount: number): Validated<SubjectAnswer> {
  const out: Validated<SubjectAnswer> = { answers: new Map(), problems: new Map() };
  eachQuestion(items, sent, (q, item) => {
    const s = intOf(item.s);
    // Before the "nothing listed" rule below, which reads any number as noise.
    if (s === -2) {
      out.answers.set(q, { kind: "notReal" });
      return;
    }
    if (s !== null && s >= 1 && s <= subjectCount) {
      out.answers.set(q, { kind: "listed", index: s - 1 });
      return;
    }
    // With nothing listed, whatever number came back is noise: the name is the answer.
    if (s === 0 || (s === null && item.new !== undefined) || subjectCount === 0) {
      const named = newName(item.new, "subject");
      if ("name" in named) out.answers.set(q, { kind: "new", name: named.name });
      else out.problems.set(q, named.problem);
      return;
    }
    out.problems.set(q, s === null ? 'the item has no "s"' : `"s": ${s} is not one of the ${subjectCount} listed subjects`);
  });
  return out;
}

export function validateTopics(
  items: Json[],
  sent: number[],
  opts: { topicCount: number; chapterCount: number; reroutable?: Set<number> }
): Validated<TopicAnswer> {
  const out: Validated<TopicAnswer> = { answers: new Map(), problems: new Map() };
  eachQuestion(items, sent, (q, item) => {
    const t = intOf(item.t);
    if (t !== null && t >= 1 && t <= opts.topicCount) {
      out.answers.set(q, { kind: "listed", index: t - 1 });
      return;
    }
    // Offered in every Stage B prompt, unlike -1.
    if (t === -2) {
      out.answers.set(q, { kind: "notReal" });
      return;
    }
    if (t === -1) {
      if (opts.reroutable?.has(q)) out.answers.set(q, { kind: "reroute" });
      else out.problems.set(q, '"t": -1 was not offered for this question');
      return;
    }
    if (t === 0 || (t === null && item.nt !== undefined) || opts.topicCount === 0) {
      const topic = newName(item.nt, "topic");
      if ("problem" in topic) {
        out.problems.set(q, topic.problem);
        return;
      }
      const c = intOf(item.c, "C");
      if (c !== null && c >= 1 && c <= opts.chapterCount) {
        out.answers.set(q, { kind: "newTopic", chapter: c - 1, topic: topic.name });
        return;
      }
      if (item.nc !== undefined && item.nc !== null && item.nc !== "") {
        const chapter = newName(item.nc, "chapter");
        if ("name" in chapter) out.answers.set(q, { kind: "newChapter", chapter: chapter.name, topic: topic.name });
        else out.problems.set(q, chapter.problem);
        return;
      }
      out.problems.set(
        q,
        c === null ? 'a new topic needs "c" or "nc"' : `"c": ${c} is not one of the ${opts.chapterCount} listed chapters`
      );
      return;
    }
    out.problems.set(q, t === null ? 'the item has no "t"' : `"t": ${t} is not one of the ${opts.topicCount} listed topics`);
  });
  return out;
}

/** Confirm replies are advisory: anything that does not validate simply leaves its proposal unchanged. */
export function validateConfirm(items: Json[], labels: string[]): Map<string, ConfirmAnswer> {
  const known = new Set(labels);
  const out = new Map<string, ConfirmAnswer>();
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const p = typeof item.p === "string" ? item.p.trim().toUpperCase() : "";
    if (!known.has(p) || out.has(p)) continue;
    const same = intOf(item.same);
    const as = typeof item.as === "string" ? item.as.trim().toUpperCase() : "";
    if (same !== null && same > 0) out.set(p, { kind: "same", no: same });
    else if (as && as !== p && known.has(as)) out.set(p, { kind: "as", label: as });
    else if (same === 0) out.set(p, { kind: "new" });
  }
  return out;
}

// ─── The working syllabus ────────────────────────────────────────────────────

// `id` is null for an entry Gemini proposed in this run. `settled` turns true
// once topic_tagger_apply has created it: it then exists in the database (its
// id may still be unknown here — apply only reports topic ids) and is no
// longer a proposal to be confirmed.
export type WSubject = { id: string | null; name: string; key: string; settled: boolean; chapters: WChapter[] };
export type WChapter = {
  id: string | null;
  name: string;
  key: string;
  settled: boolean;
  subject: WSubject;
  topics: WTopic[];
  into?: WChapter;
};
export type WTopic = {
  id: string | null;
  name: string;
  key: string;
  settled: boolean;
  chapter: WChapter;
  into?: WTopic;
};
export type WRoot = { id: string; name: string; subjects: WSubject[] };

const exists = (node: { id: string | null; settled: boolean }) => node.id !== null || node.settled;

// The bucket is known by its chapter and topic, not by its subject's spelling
// alone: the review queue lets an admin rename the subject, merge it into a
// real one or move the chapter, and the database keeps an alias, so the
// verdict's create path still lands in it wherever it now sits.
const isReservedChapter = (chapter: WChapter) => looseKey(chapter.name) === looseKey(RESERVED_CHAPTER);
const isReservedTopic = (topic: WTopic) => looseKey(topic.name) === looseKey(RESERVED_TOPIC);

/** A subject's chapters and topics as Stage B and confirm-new list them: never the bucket, wherever it sits. */
function listedChapters(subject: WSubject): { chapter: WChapter; topics: WTopic[] }[] {
  const out: { chapter: WChapter; topics: WTopic[] }[] = [];
  for (const chapter of subject.chapters) {
    const topics = chapter.topics.filter((topic) => !isReservedTopic(topic));
    if (isReservedChapter(chapter) && topics.length === 0) continue;
    out.push({ chapter, topics });
  }
  return out;
}

const isNamedReserved = (subject: WSubject) => looseKey(subject.name) === looseKey(RESERVED_SUBJECT);
/**
 * Every chapter is the bucket's own: named for it, holding its topic and
 * nothing else. A subject with no chapters yet (a proposal, a cold start) is
 * NOT this, and neither is a real subject that merely has an empty chapter
 * called "Unclassified".
 */
const holdsOnlyBucket = (subject: WSubject) =>
  subject.chapters.length > 0 &&
  subject.chapters.every(
    (chapter) => isReservedChapter(chapter) && chapter.topics.length > 0 && chapter.topics.every(isReservedTopic)
  );
/** Named "Unclassified", or holding nothing but the bucket (renamed by an admin, say). */
const isReservedSubject = (subject: WSubject) => isNamedReserved(subject) || holdsOnlyBucket(subject);
/** The exam's subjects as the prompts list and count them: never the reserved one. */
const realSubjects = (root: WRoot) => root.subjects.filter((subject) => !isReservedSubject(subject));

/**
 * The bucket's topic if the tree has it: in its own chapter first (under a
 * subject named "Unclassified" before any other), else wherever an admin moved
 * it. Found by the same rule the lists hide it by, so a moved bucket is reused
 * rather than made a second time.
 */
function existingBucket(root: WRoot): WTopic | undefined {
  const named = root.subjects.filter(isNamedReserved);
  let elsewhere: WTopic | undefined;
  for (const subject of [...named, ...root.subjects.filter((s) => !named.includes(s))]) {
    for (const chapter of subject.chapters) {
      const topic = chapter.topics.find(isReservedTopic);
      if (!topic) continue;
      if (isReservedChapter(chapter)) return topic;
      elsewhere ??= topic;
    }
  }
  return elsewhere;
}

export function workingRoot(tree: SyllabusTree, fallback: { id: string; name: string }): WRoot {
  const root: WRoot = {
    id: tree.root?.id ?? fallback.id,
    name: tree.root?.name ?? fallback.name,
    subjects: [],
  };
  for (const s of Array.isArray(tree.subjects) ? tree.subjects : []) {
    if (!s || typeof s.name !== "string") continue;
    const subject: WSubject = { id: s.id ?? null, name: s.name, key: foldName(s.name), settled: true, chapters: [] };
    for (const c of Array.isArray(s.chapters) ? s.chapters : []) {
      if (!c || typeof c.name !== "string") continue;
      const chapter: WChapter = { id: c.id ?? null, name: c.name, key: foldName(c.name), settled: true, subject, topics: [] };
      for (const t of Array.isArray(c.topics) ? c.topics : []) {
        if (!t || typeof t.name !== "string") continue;
        chapter.topics.push({ id: t.id ?? null, name: t.name, key: foldName(t.name), settled: true, chapter });
      }
      subject.chapters.push(chapter);
    }
    root.subjects.push(subject);
  }
  return root;
}

function subjectNamed(root: WRoot, name: string): WSubject {
  const key = foldName(name);
  let subject = root.subjects.find((s) => s.key === key);
  if (!subject) root.subjects.push((subject = { id: null, name, key, settled: false, chapters: [] }));
  return subject;
}
function chapterNamed(subject: WSubject, name: string): WChapter {
  const key = foldName(name);
  let chapter = subject.chapters.find((c) => c.key === key);
  if (!chapter) subject.chapters.push((chapter = { id: null, name, key, settled: false, subject, topics: [] }));
  return chapter;
}
function topicNamed(chapter: WChapter, name: string): WTopic {
  const key = foldName(name);
  let topic = chapter.topics.find((t) => t.key === key);
  if (!topic) chapter.topics.push((topic = { id: null, name, key, settled: false, chapter }));
  return topic;
}

function finalTopic(topic: WTopic): WTopic {
  let t = topic;
  for (let i = 0; t.into && i < 10; i++) t = t.into;
  return t;
}
function finalChapter(chapter: WChapter): WChapter {
  let c = chapter;
  for (let i = 0; c.into && i < 10; i++) c = c.into;
  return c;
}
function mergeTopic(from: WTopic, target: WTopic): void {
  if (from === target) return;
  from.into = target;
  const at = from.chapter.topics.indexOf(from);
  if (at !== -1) from.chapter.topics.splice(at, 1);
}
function mergeChapter(from: WChapter, target: WChapter): void {
  if (from === target) return;
  for (const topic of from.topics) {
    const twin = target.topics.find((t) => t.key === topic.key);
    if (twin) topic.into = twin;
    else {
      topic.chapter = target;
      target.topics.push(topic);
    }
  }
  from.topics = [];
  from.into = target;
  const at = from.subject.chapters.indexOf(from);
  if (at !== -1) from.subject.chapters.splice(at, 1);
}

// ─── Classification ──────────────────────────────────────────────────────────

export type ClassifyContext = {
  /** topic_tagger_tree for one root. Called at most once per root per run (see `trees`). */
  loadTree(rootId: string): Promise<SyllabusTree>;
  /** The run's working syllabi, by root id. Shared across claims of one run. */
  trees: Map<string, WRoot>;
  /** One logical Gemini call. Never throws. */
  callModel(req: ModelRequest): Promise<ModelResult>;
  /** Do time, the call budget and the keys still allow one more call? */
  canCall(): boolean;
  otherModelAvailable(model: string): boolean;
  /** Tell the caller a model's reply could not be read. */
  unreadable(model: string): void;
  batch: number;
  imageBatch: number;
  parallel: number;
  confirmNew: boolean;
  log?: (line: string) => void;
};

export type ClassifyOutcome = {
  /** One entry per unit that was attempted: a tag, a create path, or a failure. */
  results: ApplyResult[];
  /** Units no request was spent on (or whose batch stayed unreadable): to be released. */
  unattempted: Unit[];
  /** unit key → the working-syllabus topic its result points at. For settle(). */
  placed: Map<string, WTopic>;
  /** Keys of the units whose result files them as "not a real question". For the run note. */
  notReal: Set<string>;
};

type Work = {
  unit: Unit;
  snip: Snippet;
  root: WRoot | null;
  subject: WSubject | null;
  /** The subject was assumed (section name, or the exam's only subject), not chosen by Stage A. */
  assumed: boolean;
  /** The subject Stage B said this unit does not belong to. */
  rejected: WSubject | null;
  topic: WTopic | null;
  /** `topic` is the reserved one: the verdict, not a place in the syllabus. */
  notReal: boolean;
  /** The question has a picture that cannot be sent, and too little text to stand without it. */
  pictureLost: boolean;
  state: "open" | "reroute" | "done" | "failed" | "unattempted";
  failKind: "question" | "infra";
  error: string;
};

type Built<A> = {
  prompt: string;
  schema: Json;
  images: string[];
  /** image number (1-based) → question number. */
  imageOwner: Map<number, number>;
  validate(items: Json[]): Validated<A>;
  take(work: Work, answer: A): void;
  countNew?(answers: Map<number, A>): number;
  countNotReal(answers: Map<number, A>): number;
};
type Stage<A> = { build(works: Work[]): Built<A>; runaway?(works: Work[]): boolean };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const clipError = (text: string) => (text.length > 300 ? text.slice(0, 299) + "…" : text);

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  const n = Math.max(1, Math.trunc(size));
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}

function groupBy<K, T>(list: T[], keyOf: (item: T) => K): Map<K, T[]> {
  const out = new Map<K, T[]>();
  for (const item of list) {
    const key = keyOf(item);
    const bucket = out.get(key);
    if (bucket) bucket.push(item);
    else out.set(key, [item]);
  }
  return out;
}

/** Run `worker` over `items`, at most `limit` at a time. */
async function pool<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const lanes = Array.from({ length: Math.max(1, Math.min(Math.trunc(limit) || 1, items.length)) }, async () => {
    while (next < items.length) await worker(items[next++]);
  });
  await Promise.all(lanes);
}

/** Any picture at all, sendable or not: an image column, or an <img> in the text. */
const hasPicture = (unit: Unit): boolean =>
  (Array.isArray(unit.image_urls) && unit.image_urls.some((url) => typeof url === "string" && url.trim() !== "")) ||
  (typeof unit.text === "string" && /<img\b/i.test(unit.text));

/**
 * Is this topic one of THIS exam's? A question's exam is its paper's category
 * and nothing else. When the paper has just moved to another category (or was
 * copied into one), the tag it still carries belongs to the other exam's
 * syllabus: it is not in the lists below, so "keep it" could only mean copying
 * that exam's subject, chapter and topic into this one. It is not shown at all.
 */
const isOwnTopic = (root: WRoot | null, topicId: string | null): boolean =>
  !!root &&
  !!topicId &&
  root.subjects.some((subject) => subject.chapters.some((chapter) => chapter.topics.some((topic) => topic.id === topicId)));

function promptQuestions(
  works: Work[],
  noteOf: (work: Work) => string | null
): { questions: PromptQuestion[]; images: string[]; imageOwner: Map<number, number> } {
  const images: string[] = [];
  const imageOwner = new Map<number, number>();
  const questions = works.map((work, i) => {
    const n = i + 1;
    let image: number | null = null;
    if (work.snip.image) {
      images.push(work.snip.image);
      image = images.length;
      imageOwner.set(image, n);
    }
    // "Question 5" whose figure is a blob: URL reads exactly like a placeholder
    // unless the model is told there was a figure. That note goes first, so a
    // long subject name in the other one is what the 80-character cut takes.
    const notes = [work.pictureLost ? "its picture could not be attached" : null, noteOf(work)].filter(Boolean);
    return {
      n,
      section: work.unit.section_name,
      snippet: work.snip.text,
      // A question filed as "not a real question" is back because its creator
      // just changed it: "keep the current topic" would keep the verdict. And a
      // tag from another exam's syllabus is never this exam's business.
      current:
        isReservedPath(work.unit.current_path) || !isOwnTopic(work.root, work.unit.current_topic_id)
          ? null
          : work.unit.current_path,
      image,
      note: notes.length ? notes.join("; ") : null,
    };
  });
  return { questions, images, imageOwner };
}

export async function classifyUnits(units: Unit[], ctx: ClassifyContext): Promise<ClassifyOutcome> {
  const log = ctx.log ?? (() => {});

  const fail = (work: Work, kind: "question" | "infra", error: string) => {
    work.state = "failed";
    work.failKind = kind;
    work.error = error;
  };
  const unattempted = (work: Work) => {
    work.state = "unattempted";
  };
  /**
   * The verdict: the unit is done, under the reserved path. The entries are
   * found or proposed like any other names, so once the database has them the
   * result carries their ids — and when it does not, the create path makes
   * them, once.
   */
  const fileNotReal = (work: Work, root: WRoot) => {
    if (work.pictureLost) {
      // The model judged half a question: settleReply's rule for a picture
      // that never reached Gemini, applied to the one answer that would hide it.
      fail(work, "question", 'image unreachable: its picture cannot be sent, and the text alone was judged "not a real question"');
      return;
    }
    const topic =
      existingBucket(root) ?? topicNamed(chapterNamed(subjectNamed(root, RESERVED_SUBJECT), RESERVED_CHAPTER), RESERVED_TOPIC);
    work.subject = topic.chapter.subject;
    work.topic = topic;
    work.notReal = true;
    work.state = "done";
  };
  const countNotReal = <A extends { kind: string }>(answers: Map<number, A>): number => {
    let n = 0;
    for (const answer of answers.values()) if (answer.kind === "notReal") n++;
    return n;
  };

  const works: Work[] = units.map((unit) => {
    const snip = buildSnippet(unit);
    const work: Work = {
      unit,
      snip,
      root: null,
      subject: null,
      assumed: false,
      rejected: null,
      topic: null,
      notReal: false,
      // Short text and no picture in the snippet means none of its pictures
      // could be sent (buildSnippet sends one whenever the text is this short).
      pictureLost: !snip.image && snip.bare.length < IMAGE_TEXT_BELOW && hasPicture(unit),
      state: "open",
      failKind: "question",
      error: "",
    };
    // The database already skips questions with no content at all. What is left
    // for here is content nothing can read: markup with no text in it, or a
    // picture that only exists inside one browser.
    if (work.snip.empty) fail(work, "question", "empty: no readable text and no image that can be sent");
    return work;
  });

  // ── One batch: call, read, retry what is missing ──────────────────────────
  async function runBatch<A>(stage: Stage<A>, batch: Work[], depth: number): Promise<void> {
    if (!batch.length) return;
    if (!ctx.canCall()) {
      batch.forEach(unattempted);
      return;
    }
    const built = stage.build(batch);
    const request: ModelRequest = { prompt: built.prompt, schema: built.schema, images: built.images };
    const first = await ctx.callModel(request);
    if (!first.ok && first.kind === "infra") {
      for (const work of batch) first.hops === 0 ? unattempted(work) : fail(work, "infra", first.error);
      return;
    }
    const parsed = first.ok ? parseReply(first.text) : null;
    if (first.ok && !parsed) ctx.unreadable(first.model);
    if (!parsed) {
      // Declined, or unreadable: something IN the batch, not about the keys.
      const why = first.ok ? "Gemini's reply could not be read as JSON" : first.error;
      if (batch.length === 1) {
        fail(batch[0], "question", why);
        return;
      }
      if (depth === 0) {
        // Halve by ALTERNATING positions, not at the midpoint: what is left of
        // a halved batch is released and comes back next to its old neighbours,
        // and a midpoint cut would then hand the same half back every time.
        await runBatch(stage, batch.filter((_, i) => i % 2 === 0), 1);
        await runBatch(stage, batch.filter((_, i) => i % 2 === 1), 1);
        return;
      }
      batch.forEach(unattempted);
      return;
    }

    let checked = built.validate(parsed.items);
    let missing = first.ok ? first.missing : [];
    const countNew = built.countNew;
    const runaway =
      countNew !== undefined && stage.runaway?.(batch) === true && countNew(checked.answers) / batch.length > RUNAWAY_SHARE;
    // Most of a batch "not a real question" is likelier a model misreading the
    // verdict than a creator who typed gibberish most of the time.
    const notReal =
      batch.length >= NOT_REAL_MIN_BATCH && built.countNotReal(checked.answers) / batch.length > NOT_REAL_SHARE;
    if (first.ok && (runaway || notReal) && ctx.otherModelAvailable(first.model) && ctx.canCall()) {
      // A model that answers "new" for half a batch against a real list is
      // rewording the list. Ask the next model once and take ITS answer.
      log(
        runaway
          ? `runaway: ${countNew?.(checked.answers)} of ${batch.length} came back new on ${first.model}; asking another model`
          : `not real: ${built.countNotReal(checked.answers)} of ${batch.length} came back "not a real question" on ${first.model}; asking another model`
      );
      const again = await ctx.callModel({ ...request, avoidModel: first.model });
      if (!again.ok && again.kind === "infra" && again.hops > 0) {
        for (const work of batch) fail(work, "infra", again.error);
        return;
      }
      const reparsed = again.ok ? parseReply(again.text) : null;
      if (again.ok && !reparsed) ctx.unreadable(again.model);
      if (again.ok && reparsed) {
        checked = built.validate(reparsed.items);
        missing = again.missing;
      }
    }

    const answered = new Set<Work>();
    const reasons = new Map<Work, string>();
    const settleReply = (b: Built<A>, list: Work[], v: Validated<A>, lost: MissingImage[]) => {
      const lostFor = new Map<number, MissingImage>();
      for (const m of lost) {
        const q = b.imageOwner.get(m.image);
        if (q !== undefined) lostFor.set(q, m);
      }
      list.forEach((work, i) => {
        const n = i + 1;
        const gone = lostFor.get(n);
        if (gone && work.snip.bare === "") {
          // The picture was this question's only content and it never reached
          // Gemini: whatever came back for it is a guess.
          // Only the run's own limits are 'infra'. A download that failed after
          // Gemini refused the URL counts against the question, so backoff and
          // "needs attention" apply instead of a 30-second loop that spends
          // calls on it forever.
          if (gone.permanent) fail(work, "question", `empty: ${gone.why} and the question has no text`);
          else if (gone.ours) fail(work, "infra", gone.why);
          else fail(work, "question", `image unreachable: ${gone.why}`);
          answered.add(work);
          return;
        }
        const answer = v.answers.get(n);
        if (answer !== undefined) {
          if (gone && (answer as { kind?: unknown }).kind === "notReal") {
            // The question has text, but its picture never reached Gemini — the
            // URL was refused and the download failed. "Not a real question"
            // is then a verdict on half a question ("Question 5" beside a
            // figure reads exactly like a placeholder), and is not believed:
            // the same rule as for the picture-only question above.
            if (gone.ours) fail(work, "infra", gone.why);
            else fail(work, "question", `image unreachable: ${gone.why}`);
            answered.add(work);
            return;
          }
          b.take(work, answer);
          answered.add(work);
        } else {
          reasons.set(work, v.problems.get(n) ?? "the reply skipped this question");
        }
      });
    };
    settleReply(built, batch, checked, missing);

    const retry = batch.filter((work) => !answered.has(work));
    if (!retry.length) return;
    if (!ctx.canCall()) {
      retry.forEach(unattempted);
      return;
    }
    const rebuilt = stage.build(retry);
    const second = await ctx.callModel({ prompt: rebuilt.prompt, schema: rebuilt.schema, images: rebuilt.images });
    if (!second.ok && second.kind === "infra") {
      for (const work of retry) second.hops === 0 ? unattempted(work) : fail(work, "infra", second.error);
      return;
    }
    const parsedAgain = second.ok ? parseReply(second.text) : null;
    if (second.ok && !parsedAgain) ctx.unreadable(second.model);
    if (second.ok && parsedAgain) settleReply(rebuilt, retry, rebuilt.validate(parsedAgain.items), second.missing);
    for (const work of retry) {
      if (answered.has(work)) continue;
      const why = parsedAgain
        ? reasons.get(work) ?? "the reply skipped this question"
        : second.ok
          ? "Gemini's reply could not be read as JSON"
          : second.error;
      fail(work, "question", `no usable answer after a retry: ${why}`);
    }
  }

  /** Text units in batches of `batch`, picture units in batches of `imageBatch`, one after another. */
  async function runStage<A>(stage: Stage<A>, list: Work[]): Promise<void> {
    const text = list.filter((work) => !work.snip.needsImage);
    const pictures = list.filter((work) => work.snip.needsImage);
    for (const batch of [...chunks(text, ctx.batch), ...chunks(pictures, ctx.imageBatch)]) {
      await runBatch(stage, batch, 0);
    }
  }

  /** A group of units that must not take the other groups down with it. */
  async function guarded(list: Work[], job: () => Promise<void>): Promise<void> {
    try {
      await job();
    } catch (e) {
      for (const work of list) if (work.state === "open") fail(work, "infra", `internal error: ${message(e)}`);
    }
  }

  // ── Stage A ───────────────────────────────────────────────────────────────
  const stageA = (root: WRoot): Stage<SubjectAnswer> => ({
    build(batch) {
      const listed = realSubjects(root);
      const { questions, images, imageOwner } = promptQuestions(batch, (work) =>
        work.rejected ? `not "${work.rejected.name}"` : null
      );
      return {
        prompt: buildSubjectPrompt({ exam: root.name, subjects: listed.map((s) => s.name), questions }),
        schema: subjectSchema(),
        images,
        imageOwner,
        validate: (items) => validateSubjects(items, questions.map((q) => q.n), listed.length),
        take(work, answer) {
          if (answer.kind === "notReal") {
            // Done here: there is no subject whose topics a Stage B call could offer it.
            fileNotReal(work, root);
            return;
          }
          work.subject = answer.kind === "listed" ? listed[answer.index] : subjectNamed(root, answer.name);
          work.assumed = false;
        },
        countNotReal,
      };
    },
  });

  // ── Stage B ───────────────────────────────────────────────────────────────
  const stageB = (root: WRoot, subject: WSubject, offerReroute: boolean): Stage<TopicAnswer> => ({
    runaway: (batch) =>
      batch.length >= RUNAWAY_MIN_BATCH &&
      listedChapters(subject).reduce((n, listed) => n + listed.topics.filter(exists).length, 0) >= RUNAWAY_MIN_TOPICS,
    build(batch) {
      // The bucket is left out even inside a real subject (merged or moved
      // there by an admin): picked by number, it would take real questions
      // past the verdict's own guard and its count.
      const listing = listedChapters(subject);
      const chapters = listing.map((listed) => listed.chapter);
      const flat: WTopic[] = [];
      const printed = listing.map(({ chapter, topics }) => {
        flat.push(...topics);
        return { name: chapter.name, topics: topics.map((t) => t.name) };
      });
      // The prompt words the "-1" exit for the whole batch, so once it is
      // offered at all every question may take it: a question Stage A placed
      // here wrongly goes back through Stage A once, like an assumed one.
      const reroutable = new Set<number>();
      const offer = offerReroute && batch.some((work) => work.assumed);
      batch.forEach((_, i) => {
        if (offer) reroutable.add(i + 1);
      });
      const { questions, images, imageOwner } = promptQuestions(batch, () => null);
      const isNew = (answer: TopicAnswer): boolean => {
        if (answer.kind === "newTopic") {
          const key = foldName(answer.topic);
          return !chapters[answer.chapter].topics.some((t) => t.key === key);
        }
        if (answer.kind === "newChapter") {
          const chapterKey = foldName(answer.chapter);
          const topicKey = foldName(answer.topic);
          const chapter = subject.chapters.find((c) => c.key === chapterKey);
          return !chapter || !chapter.topics.some((t) => t.key === topicKey);
        }
        return false;
      };
      return {
        prompt: buildTopicPrompt({
          exam: root.name,
          subject: subject.name,
          chapters: printed,
          questions,
          allowReroute: reroutable.size > 0,
        }),
        schema: topicSchema(),
        images,
        imageOwner,
        validate: (items) =>
          validateTopics(items, questions.map((q) => q.n), {
            topicCount: flat.length,
            chapterCount: chapters.length,
            reroutable,
          }),
        countNew: (answers) => {
          let n = 0;
          for (const answer of answers.values()) if (isNew(answer)) n++;
          return n;
        },
        countNotReal,
        take(work, answer) {
          if (answer.kind === "reroute") {
            work.state = "reroute";
            return;
          }
          if (answer.kind === "notReal") {
            fileNotReal(work, root);
            return;
          }
          // A "new" name that is in fact in the list (or was proposed a batch
          // ago) resolves to that entry here — see foldName.
          work.topic =
            answer.kind === "listed"
              ? flat[answer.index]
              : answer.kind === "newTopic"
                ? topicNamed(chapters[answer.chapter], answer.topic)
                : topicNamed(chapterNamed(subject, answer.chapter), answer.topic);
          work.state = "done";
        },
      };
    },
  });

  const stageBForAll = async (list: Work[], offerReroute: boolean) => {
    const bySubject = groupBy(list, (work) => work.subject as WSubject);
    await pool([...bySubject], ctx.parallel, ([subject, group]) =>
      guarded(group, () => runStage(stageB(group[0].root as WRoot, subject, offerReroute), group))
    );
  };

  // ── Phase 1: the syllabus of each root, then Stage A where it is needed ────
  const open = () => works.filter((work) => work.state === "open");
  await pool([...groupBy(open(), (work) => work.unit.root_id)], ctx.parallel, ([rootId, group]) =>
    guarded(group, async () => {
      let root = ctx.trees.get(rootId);
      if (!root) {
        try {
          root = workingRoot(await ctx.loadTree(rootId), { id: rootId, name: group[0].unit.root_name });
        } catch (e) {
          for (const work of group) fail(work, "infra", `could not load the syllabus: ${message(e)}`);
          return;
        }
        ctx.trees.set(rootId, root);
      }
      // An exam whose only other subject is the reserved one still has one subject.
      const real = realSubjects(root);
      const only = real.length === 1 && exists(real[0]) ? real[0] : null;
      for (const work of group) {
        work.root = root;
        // A section called "Unclassified" names the reserved subject in the
        // database; it is still not a subject anything is assumed to be in.
        // Only the NAME rules a subject out here: a section that names a real
        // subject is believed even while that subject holds nothing but a
        // bucket an admin moved into it (Stage B then starts it cold).
        const sectionSubject = work.unit.section_subject_id
          ? root.subjects.find((s) => s.id === work.unit.section_subject_id && !isNamedReserved(s))
          : undefined;
        work.subject = sectionSubject ?? only;
        work.assumed = work.subject !== null;
      }
      // One root's batches run one after another, so a subject proposed by the
      // first batch is in the list the second batch chooses from.
      await runStage(stageA(root), group.filter((work) => !work.subject));
    })
  );

  // ── Phase 2: Stage B per subject ──────────────────────────────────────────
  await stageBForAll(open().filter((work) => work.subject), true);

  // ── Phase 3: "not this subject" — Stage A once, then Stage B without the exit ─
  const back = works.filter((work) => work.state === "reroute");
  if (back.length) {
    for (const work of back) {
      work.rejected = work.subject;
      work.subject = null;
      work.state = "open";
    }
    await pool([...groupBy(back, (work) => work.root as WRoot)], ctx.parallel, ([root, group]) =>
      guarded(group, () => runStage(stageA(root), group))
    );
    await stageBForAll(back.filter((work) => work.state === "open" && work.subject), false);
  }

  // ── Phase 4: are the proposed names really new? ───────────────────────────
  if (ctx.confirmNew) {
    // The verdict files under fixed names: there is nothing to confirm about them.
    const done = works.filter((work) => work.state === "done" && work.topic && !work.notReal);
    const bySubject = groupBy(done, (work) => finalTopic(work.topic as WTopic).chapter.subject);
    await pool([...bySubject], ctx.parallel, async ([subject, group]) => {
      try {
        await confirmSubject(group[0].root as WRoot, subject, group);
      } catch (e) {
        // Advisory by design: a failure here leaves every proposal as it was.
        log(`confirm-new skipped for ${subject.name}: ${message(e)}`);
      }
    });
  }

  async function confirmSubject(root: WRoot, subject: WSubject, group: Work[]): Promise<void> {
    const chapterProposals: WChapter[] = [];
    const topicProposals: WTopic[] = [];
    for (const work of group) {
      const topic = finalTopic(work.topic as WTopic);
      if (exists(topic)) continue;
      if (!exists(topic.chapter)) {
        if (!chapterProposals.includes(topic.chapter)) chapterProposals.push(topic.chapter);
      } else if (!topicProposals.includes(topic)) {
        topicProposals.push(topic);
      }
    }
    // Without the bucket, as Stage B lists them: "same as" must not merge a proposal into it.
    const listing = listedChapters(subject).filter((listed) => exists(listed.chapter));
    const chapters = listing.map((listed) => listed.chapter);
    const askChapters = chapters.length >= CONFIRM_MIN_SIBLINGS ? chapterProposals : [];
    const askTopics = topicProposals.filter(
      (topic) => topic.chapter.topics.filter(exists).length >= CONFIRM_MIN_SIBLINGS
    );
    const asked: (WChapter | WTopic)[] = [...askChapters, ...askTopics].slice(0, CONFIRM_MAX_PROPOSALS);
    if (!asked.length || !ctx.canCall()) return;

    const chapterNo = new Map<WChapter, number>();
    chapters.forEach((chapter, i) => chapterNo.set(chapter, i + 1));
    const topicByNo = new Map<number, WTopic>();
    const topicLists: { chapter: number; topics: { no: number; name: string }[] }[] = [];
    let no = 0;
    for (const { chapter, topics: listed } of listing) {
      if (!asked.some((p) => "chapter" in p && p.chapter === chapter)) continue;
      const topics = listed.filter(exists).map((topic) => {
        topicByNo.set(++no, topic);
        return { no, name: topic.name };
      });
      topicLists.push({ chapter: chapterNo.get(chapter) as number, topics });
    }
    const byLabel = new Map<string, WChapter | WTopic>();
    const proposals: ConfirmProposal[] = asked.map((p, i) => {
      const label = letterLabel(i);
      byLabel.set(label, p);
      return "chapter" in p
        ? { label, kind: "topic", name: p.name, chapter: chapterNo.get(p.chapter) as number }
        : { label, kind: "chapter", name: p.name };
    });

    const reply = await ctx.callModel({
      prompt: buildConfirmPrompt({
        exam: root.name,
        subject: subject.name,
        chapters: chapters.map((c) => c.name),
        topicLists,
        proposals,
      }),
      schema: confirmSchema(),
    });
    if (!reply.ok) return;
    const parsed = parseReply(reply.text);
    if (!parsed) {
      ctx.unreadable(reply.model);
      return;
    }
    const answers = validateConfirm(parsed.items, [...byLabel.keys()]);

    // "Same as an existing entry" first, so an "as" that points at such a
    // proposal lands on the existing entry too.
    for (const [label, answer] of answers) {
      if (answer.kind !== "same") continue;
      const p = byLabel.get(label) as WChapter | WTopic;
      if ("chapter" in p) {
        const target = topicByNo.get(answer.no);
        if (target && target.chapter === p.chapter) mergeTopic(p, target);
      } else {
        const target = chapters[answer.no - 1];
        if (target) mergeChapter(p, target);
      }
    }
    for (const [label, answer] of answers) {
      if (answer.kind !== "as") continue;
      const p = byLabel.get(label) as WChapter | WTopic;
      const other = byLabel.get(answer.label) as WChapter | WTopic;
      if ("chapter" in p) {
        if (!("chapter" in other) || p.into) continue;
        const target = finalTopic(other);
        if (target !== p && target.chapter === p.chapter) mergeTopic(p, target);
      } else {
        if ("chapter" in other || p.into) continue;
        const target = finalChapter(other);
        if (target !== p) mergeChapter(p, target);
      }
    }
  }

  // ── Results ───────────────────────────────────────────────────────────────
  const outcome: ClassifyOutcome = { results: [], unattempted: [], placed: new Map(), notReal: new Set() };
  for (const work of works) {
    const unit = work.unit.unit;
    const question_ids = work.unit.question_ids;
    if (work.state === "failed") {
      outcome.results.push({ unit, question_ids, error: clipError(work.error), kind: work.failKind });
      continue;
    }
    if (work.state !== "done" || !work.topic) {
      // Never sent, or left over from a halved batch. Nothing is known about it.
      outcome.unattempted.push(work.unit);
      continue;
    }
    const topic = finalTopic(work.topic);
    const chapter = topic.chapter;
    const subject = chapter.subject;
    const root_id = work.unit.root_id;
    outcome.placed.set(unit, topic);
    if (work.notReal) outcome.notReal.add(unit);
    if (topic.id) {
      outcome.results.push({ unit, question_ids, root_id, topic_id: topic.id });
      continue;
    }
    // Something on the path is new: ids where they exist, names where they do not.
    const created: Extract<ApplyResult, { topic_name: string }> = { unit, question_ids, root_id, topic_name: topic.name };
    if (subject.id) created.subject_id = subject.id;
    else created.subject_name = subject.name;
    if (chapter.id) created.chapter_id = chapter.id;
    else created.chapter_name = chapter.name;
    outcome.results.push(created);
  }
  return outcome;
}

/**
 * Fold what topic_tagger_apply answered back into the working syllabus, so
 * the rest of the run builds on it: a proposal the database created is now an
 * existing entry (with its id, for a topic), and a proposal the database
 * refused is taken out of the list before another unit can pick it.
 */
export function settle(outcome: ClassifyOutcome, reply: ApplyReply): void {
  const rows = Array.isArray(reply?.results) ? reply.results : [];
  for (const row of rows) {
    const topic = outcome.placed.get(row.unit);
    if (!topic || (row.status !== "tagged" && row.status !== "kept_manual")) continue;
    if (!topic.id && typeof row.topic_id === "string" && row.topic_id) topic.id = row.topic_id;
    topic.settled = true;
    topic.chapter.settled = true;
    topic.chapter.subject.settled = true;
  }
  for (const row of rows) {
    const topic = outcome.placed.get(row.unit);
    if (!topic || row.status !== "failed" || exists(topic)) continue;
    const chapter = topic.chapter;
    const at = chapter.topics.indexOf(topic);
    if (at !== -1) chapter.topics.splice(at, 1);
    if (!exists(chapter) && chapter.topics.length === 0) {
      const subject = chapter.subject;
      const chapterAt = subject.chapters.indexOf(chapter);
      if (chapterAt !== -1) subject.chapters.splice(chapterAt, 1);
    }
  }
}
