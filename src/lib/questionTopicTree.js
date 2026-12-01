/**
 * questionTopicTree.js — the pure half of "question topics" on the creator's
 * Edit Exam page: the syllabus index behind the topic picker, the search over
 * it, and the one function that decides what a question row's chip says.
 *
 * Pure logic only (no supabase, no React, no DOM, no imports) so it can be
 * exercised directly in node — same split as paperType.js / paperTypeSettings.ts.
 * The Supabase calls live in src/lib/questionTopics.ts, the polling in
 * src/hooks/use-question-topics.ts.
 *
 * Every question is tagged by a background worker (the `topic-tagger` edge
 * function) some time AFTER it is saved, with a syllabus node that the worker
 * may have created a minute ago. The page therefore has to describe four things
 * it does not control, and the rules for doing that honestly are these:
 *
 *   1. ABSENT MEANS UNKNOWN. The columns arrive by hand-pasted migration
 *      (20261129000000_question_topics.sql). A row with no `topic_id` KEY came
 *      from a database that does not have it yet — that is "unknown", and it
 *      renders nothing. It is never read as "untagged": `'topic_id' in row`,
 *      not `row.topic_id == null`.
 *
 *   2. THE OVERLAY WINS OVER THE ROW. The page's rows are whatever it loaded
 *      when the section opened; tags land later. What the hook learns since
 *      (a poll, a manual pick) is kept in an overlay keyed by question id and
 *      read first. The page's own `questions` state is never written to.
 *
 *   3. A TOPIC THE TREE DOES NOT KNOW IS NOT A TAG YET. The worker can create
 *      the node after the tree was loaded, and changing the exam's category
 *      leaves every question pointing under the OLD exam until it is re-tagged.
 *      Either way there is no name to show, so the row reads as "pending" and
 *      the hook goes and looks again — it never prints a raw id.
 *
 *   4. "HAS CONTENT" IS THE SERVER'S RULE, NOT A NEW ONE. A question with no
 *      text and no image is skipped by the worker (there is nothing to
 *      classify), so the page must not promise "Tagging…" for it. The test is
 *      the one in topic_tagger_claim: text with tags and &nbsp; stripped is
 *      non-empty, OR image_url, OR image_urls non-empty, OR the text carries an
 *      <img>.
 *
 *   5. THE PICKER CHOOSES, IT NEVER INVENTS. Creators pick from the existing
 *      list only; new syllabus entries come from the worker (reviewed by the
 *      admin) or from the admin. Nothing here builds a node.
 */

const MIGRATION_FILE = "20261129000000_question_topics.sql";

/** The house test for "that function / table is not on this database yet". */
const MISSING_BACKEND = /does not exist|schema cache|PGRST202|PGRST205/i;

const collator =
  typeof Intl !== "undefined" && typeof Intl.Collator === "function"
    ? new Intl.Collator(undefined, { numeric: true })
    : null;

/** "Chapter 2" before "Chapter 10"; the id only breaks exact ties, so the order is stable. */
function byName(a, b) {
  const order = collator
    ? collator.compare(a.name, b.name)
    : a.name.localeCompare(b.name, undefined, { numeric: true });
  if (order !== 0) return order;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Lower-case, single-spaced. What both sides of a search comparison go through.
 * Apostrophes and dots vanish, as in step 3 of the server's syllabus_norm_key:
 * "newtons laws" finds "Newton's Laws", "ac circuits" finds "A.C. Circuits".
 * (Hyphens stay: "topic 3-12-7" must not match "3-7-12".)
 */
function fold(value) {
  return String(value == null ? "" : value)
    .toLowerCase()
    .replace(/['’‘`.]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/* ════════════════════════════════════════════════════════════════════════
 * The index
 * ════════════════════════════════════════════════════════════════════════ */

/**
 * Index the flat `nodes` list of get_question_topic_context (levels 2–4 under
 * the exam's root: subject → chapter → topic).
 *
 *   byId      id → node
 *   children  parent id → its nodes, sorted by name (numeric-aware)
 *   subjects  the level-2 nodes, sorted the same way
 *
 * Never throws: anything that is not a node is skipped, a repeated id keeps
 * its first row, and `null` gives an empty index. An index is IMMUTABLE — the
 * path and search caches below hang off the object — so build a new one when
 * the nodes change.
 */
export function buildTopicIndex(nodes) {
  const byId = new Map();
  const children = new Map();
  const subjects = [];

  for (const raw of Array.isArray(nodes) ? nodes : []) {
    if (!raw || typeof raw !== "object" || raw.id == null || raw.id === "") continue;
    const id = String(raw.id);
    if (byId.has(id)) continue;
    byId.set(id, {
      ...raw,
      id,
      parent_id: raw.parent_id == null || raw.parent_id === "" ? null : String(raw.parent_id),
      level: Number(raw.level),
      name: raw.name == null ? "" : String(raw.name),
    });
  }

  for (const node of byId.values()) {
    if (node.level === 2) subjects.push(node);
    if (node.parent_id === null) continue;
    let siblings = children.get(node.parent_id);
    if (!siblings) {
      siblings = [];
      children.set(node.parent_id, siblings);
    }
    siblings.push(node);
  }

  subjects.sort(byName);
  for (const siblings of children.values()) siblings.sort(byName);

  return { byId, children, subjects };
}

const PATHS = new WeakMap();

/**
 * `{ subject, chapter, topic }` for a level-4 node, or `null` when the id is
 * not a topic this index can place: unknown, not level 4, or missing a parent.
 * Repeat calls return the SAME object, so React can compare it by reference.
 */
export function topicPath(index, topicId) {
  if (!index || typeof index !== "object" || !index.byId) return null;
  if (topicId == null || topicId === "") return null;

  let cache = PATHS.get(index);
  if (!cache) {
    cache = new Map();
    PATHS.set(index, cache);
  }
  const key = String(topicId);
  if (cache.has(key)) return cache.get(key);

  const topic = index.byId.get(key);
  const chapter =
    topic && topic.level === 4 && topic.parent_id ? index.byId.get(topic.parent_id) : null;
  const subject =
    chapter && chapter.level === 3 && chapter.parent_id ? index.byId.get(chapter.parent_id) : null;
  const path = subject && subject.level === 2 ? { subject, chapter, topic } : null;

  cache.set(key, path);
  return path;
}

/* ════════════════════════════════════════════════════════════════════════
 * Search
 * ════════════════════════════════════════════════════════════════════════ */

const SEARCH_ROWS = new WeakMap();

/** One row per placeable topic, in tree order, with its text folded ONCE. */
function searchRows(index) {
  let rows = SEARCH_ROWS.get(index);
  if (rows) return rows;
  rows = [];
  for (const subject of index.subjects || []) {
    for (const chapter of (index.children && index.children.get(subject.id)) || []) {
      for (const topic of index.children.get(chapter.id) || []) {
        const path = topicPath(index, topic.id);
        if (!path) continue;
        const name = fold(topic.name);
        rows.push({ path, name, hay: `${name} ${fold(chapter.name)} ${fold(subject.name)}` });
      }
    }
  }
  SEARCH_ROWS.set(index, rows);
  return rows;
}

/**
 * Topics matching `query`, as paths, best first, at most `limit` (default 50).
 *
 * Case-insensitive. EVERY word of the query must occur somewhere in
 * "topic chapter subject" — so "friction physics" finds Friction under
 * Physics. Ranking, then tree order inside each rank:
 *
 *   0  the topic's name IS the query
 *   1  the topic's name starts with the query
 *   2  every word is in the topic's name
 *   3  a word was only found in the chapter or subject name
 *
 * A blank query matches nothing (the picker shows the tree instead). The
 * folded text is cached per index, so a keystroke over ~2,000 topics is a
 * few thousand `indexOf` calls and no allocation worth naming.
 */
export function searchTopics(index, query, limit = 50) {
  if (!index || typeof index !== "object" || !index.byId) return [];
  const words = fold(query).split(" ").filter(Boolean);
  if (words.length === 0) return [];
  const phrase = words.join(" ");
  const max = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 50;

  const ranks = [[], [], [], []];
  for (const row of searchRows(index)) {
    let everyWord = true;
    let inName = true;
    for (const word of words) {
      if (row.hay.indexOf(word) === -1) {
        everyWord = false;
        break;
      }
      if (inName && row.name.indexOf(word) === -1) inName = false;
    }
    if (!everyWord) continue;
    const rank = !inName ? 3 : row.name === phrase ? 0 : row.name.startsWith(phrase) ? 1 : 2;
    ranks[rank].push(row.path);
  }

  const out = [];
  for (const rank of ranks) {
    for (const path of rank) {
      if (out.length >= max) return out;
      out.push(path);
    }
  }
  return out;
}

/* ════════════════════════════════════════════════════════════════════════
 * What a question row says
 * ════════════════════════════════════════════════════════════════════════ */

/**
 * Does this question have anything to classify? Same rule as the SQL
 * (topic_tagger_claim, "has content") — see rule 4 in the file comment. A
 * blank twin placeholder (`text: ""`, no image) is the case this exists for.
 */
export function questionHasContent(q) {
  if (!q || typeof q !== "object") return false;
  if (typeof q.image_url === "string" && q.image_url.trim() !== "") return true;
  if (Array.isArray(q.image_urls) && q.image_urls.length > 0) return true;
  const text = typeof q.text === "string" ? q.text : "";
  if (text === "") return false;
  // Case-sensitive, like the SQL's position('<img' IN text).
  if (text.indexOf("<img") !== -1) return true;
  // The SQL also blanks U+00A0, U+200B and U+FEFF; trim() alone keeps U+200B.
  const invisible = /[ ​﻿]/g;
  // Plain text is the common case and needs only the one pass.
  if (text.indexOf("<") === -1 && text.indexOf("&") === -1) return text.replace(invisible, " ").trim() !== "";
  return (
    text
      .replace(/<[^>]*>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(invisible, " ")
      .trim() !== ""
  );
}

const UNKNOWN_TOPIC = Object.freeze({ known: false, topic_id: null, topic_source: null });

/**
 * The topic the page should believe for this row: the overlay's entry when
 * there is one, else the row's own columns. `known: false` only when NEITHER
 * says anything — a row with no `topic_id` key and no overlay entry.
 */
export function effectiveTopic(q, overlay) {
  if (!q || typeof q !== "object") return UNKNOWN_TOPIC;
  const over = overlay && typeof overlay.get === "function" && q.id != null ? overlay.get(q.id) : undefined;
  if (over) {
    return { known: true, topic_id: over.topic_id || null, topic_source: over.topic_source || null };
  }
  if (!("topic_id" in q)) return UNKNOWN_TOPIC;
  return { known: true, topic_id: q.topic_id || null, topic_source: q.topic_source || null };
}

function hasId(collection, id) {
  if (!collection || id == null) return false;
  if (typeof collection.has === "function") return collection.has(id);
  return Array.isArray(collection) && collection.indexOf(id) !== -1;
}

/**
 * What the chip on this row should say.
 *
 *   "unknown"  no `topic_id` key and no overlay entry — a database without the
 *              migration. Render nothing.
 *   "tagged"   a topic id (overlay first) that the index can place.
 *   "empty"    no topic and no content — nothing to classify yet. Render nothing.
 *   "stalled"  no usable topic, and either the server has already failed on
 *              this question (`stuck`) or the poll gave up waiting (`gaveUp`).
 *   "pending"  no usable topic yet, still expected to get one. Also a topic id
 *              the index does not know yet (rule 3), with or without content —
 *              something IS on its way to having a name.
 */
export function topicStateOf(q, context) {
  const { overlay, index, stuck, gaveUp } = context || {};
  const topic = effectiveTopic(q, overlay);
  if (!topic.known) return "unknown";
  if (topic.topic_id && topicPath(index, topic.topic_id)) return "tagged";
  if (!topic.topic_id && !questionHasContent(q)) return "empty";
  if (gaveUp || hasId(stuck, q.id)) return "stalled";
  return "pending";
}

/** "manual" | "ai" | null — who set the row's topic. `null` whenever there is no topic. */
export function topicSourceOf(q, overlay) {
  const topic = effectiveTopic(q, overlay);
  if (!topic.known || !topic.topic_id) return null;
  if (topic.topic_source === "manual") return "manual";
  return topic.topic_source === "ai" ? "ai" : null;
}

/* ════════════════════════════════════════════════════════════════════════
 * Errors
 * ════════════════════════════════════════════════════════════════════════ */

/** Is this PostgREST / Postgres error "the function or table is not there"? */
export function isTopicBackendMissing(error) {
  if (!error) return false;
  if (typeof error === "string") return MISSING_BACKEND.test(error);
  return MISSING_BACKEND.test(`${error.code || ""} ${error.message || ""}`);
}

const TOPIC_ERROR_CODES = [
  "QUESTION_TOPIC_FORBIDDEN",
  "QUESTION_TOPICS_NOT_GRANTED",
  "TOPIC_NOT_IN_EXAM_SYLLABUS",
];

/** The server's error code inside a message (set_question_topic starts its messages with one), or null. */
export function topicErrorCode(message) {
  const text = typeof message === "string" ? message : "";
  for (const code of TOPIC_ERROR_CODES) if (text.indexOf(code) !== -1) return code;
  return null;
}

/**
 * One sentence a creator can act on, for a failed topic change. The three
 * refusals of set_question_topic and the missing-function case get their own
 * wording; anything else is shown as the server said it.
 */
export function friendlyTopicError(message) {
  const text = typeof message === "string" ? message.trim() : "";
  switch (topicErrorCode(text)) {
    case "QUESTION_TOPIC_FORBIDDEN":
      return "You can only change topics on your own exams. If this is your exam, sign in again.";
    case "QUESTION_TOPICS_NOT_GRANTED":
      return "Topic tags are not switched on for your account.";
    case "TOPIC_NOT_IN_EXAM_SYLLABUS":
      return "That topic is no longer part of this exam's syllabus. Pick another one.";
    default:
      break;
  }
  if (MISSING_BACKEND.test(text)) {
    return `Topic tags are not set up on this database yet. Apply ${MIGRATION_FILE}, then reload this page.`;
  }
  return text || "Something went wrong. Try again.";
}

/* ════════════════════════════════════════════════════════════════════════
 * Server payloads
 * ════════════════════════════════════════════════════════════════════════ */

/**
 * get_question_topic_context's JSON as the client uses it, or `null` when it
 * is not that shape at all.
 *
 * `granted` is a GRANT, so an absent key means no (`=== true`) — the opposite
 * of rule 1, deliberately: a creator the admin has not granted must never see
 * a chip because a key went missing. Nodes come back sorted by id so two
 * answers can be compared (the server's order has ties between equal names).
 */
export function normalizeTopicContext(raw) {
  let data = raw;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      return null;
    }
  }
  if (Array.isArray(data)) data = data[0];
  if (!data || typeof data !== "object") return null;

  const granted = data.granted === true;
  const root =
    granted && data.root && typeof data.root === "object" && data.root.id != null
      ? { id: String(data.root.id), name: data.root.name == null ? "" : String(data.root.name) }
      : null;

  const nodes = [];
  if (granted && Array.isArray(data.nodes)) {
    for (const n of data.nodes) {
      if (!n || typeof n !== "object" || n.id == null) continue;
      nodes.push({
        id: String(n.id),
        parent_id: n.parent_id == null ? null : String(n.parent_id),
        level: Number(n.level),
        name: n.name == null ? "" : String(n.name),
      });
    }
    nodes.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  const stuck = [];
  if (granted && Array.isArray(data.stuck)) {
    for (const id of data.stuck) if (id != null && id !== "") stuck.push(String(id));
    stuck.sort();
  }

  const pending = Number(data.pending);
  return { granted, root, nodes, pending: Number.isFinite(pending) ? pending : 0, stuck };
}

/**
 * Would swapping context `a` for `b` change anything the page shows? `pending`
 * (a count the chips never print) is ignored on purpose, so a refetch during a
 * backfill does not re-render every row just because a number moved.
 */
export function sameTopicContext(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.granted !== b.granted) return false;
  const ra = a.root || null;
  const rb = b.root || null;
  if ((ra && ra.id) !== (rb && rb.id) || (ra && ra.name) !== (rb && rb.name)) return false;
  if (a.nodes.length !== b.nodes.length || a.stuck.length !== b.stuck.length) return false;
  for (let i = 0; i < a.nodes.length; i++) {
    const x = a.nodes[i];
    const y = b.nodes[i];
    if (x.id !== y.id || x.parent_id !== y.parent_id || x.level !== y.level || x.name !== y.name) return false;
  }
  for (let i = 0; i < a.stuck.length; i++) if (a.stuck[i] !== b.stuck[i]) return false;
  return true;
}

/**
 * set_question_topic's JSON, with the question the creator clicked always in
 * `question_ids` (its twins ride along when the exam is bilingual). A reply we
 * cannot read still describes the write we asked for — the call succeeded.
 */
export function normalizeSetTopicResult(raw, questionId, topicId) {
  let data = raw;
  if (Array.isArray(data)) data = data[0];
  const ok = data && typeof data === "object";
  const ids = [];
  if (ok && Array.isArray(data.question_ids)) {
    for (const id of data.question_ids) if (id != null && id !== "") ids.push(String(id));
  }
  if (questionId != null && ids.indexOf(String(questionId)) === -1) ids.unshift(String(questionId));
  const topic = ok && "topic_id" in data ? data.topic_id || null : topicId || null;
  return {
    question_ids: ids,
    topic_id: topic === null ? null : String(topic),
    topic_source: topic === null ? null : "manual",
  };
}

/* ════════════════════════════════════════════════════════════════════════
 * The tagging poll's clock
 * ════════════════════════════════════════════════════════════════════════ */

/**
 * How the Edit Exam page waits for tags. Times are of VISIBLE polling — a
 * hidden tab neither polls nor ages.
 *
 *   fastMs / slowMs     re-read pending rows every 20 s, every 60 s once the
 *   slowAfterMs         run is 10 minutes old
 *   giveUpAfterMs       20 minutes with no row changing → stop, rows read
 *                       "stalled"
 *   contextRefetchMs    the syllabus is re-read at most this often when a row
 *                       points at a topic the tree does not know
 *   categoryRecheckMs   after the creator changes the exam's category: when to
 *                       look again for the exam's new syllabus (see the hook)
 */
export const TOPIC_POLL_TIMING = Object.freeze({
  fastMs: 20 * 1000,
  slowMs: 60 * 1000,
  slowAfterMs: 10 * 60 * 1000,
  giveUpAfterMs: 20 * 60 * 1000,
  contextRefetchMs: 30 * 1000,
  categoryRecheckMs: Object.freeze([15 * 1000, 45 * 1000, 120 * 1000]),
});

/**
 * Milliseconds until the next poll, or `null` to stop for good.
 * `clock.elapsedMs` = how long this run has been polling; `clock.quietMs` =
 * how long since a poll last changed a row.
 */
export function nextTopicPollDelay(clock, timing = TOPIC_POLL_TIMING) {
  const elapsed = (clock && clock.elapsedMs) || 0;
  const quiet = (clock && clock.quietMs) || 0;
  if (quiet >= timing.giveUpAfterMs) return null;
  return elapsed >= timing.slowAfterMs ? timing.slowMs : timing.fastMs;
}

/** FNV-1a over what the worker classifies: the text and the images. */
export function contentFingerprint(q) {
  const text = typeof q.text === "string" ? q.text : "";
  const urls = Array.isArray(q.image_urls) ? q.image_urls.join("\u0002") : "";
  const s = `${text}\u0001${q.image_url || ""}\u0001${urls}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${s.length.toString(36)}.${(h >>> 0).toString(36)}`;
}

/**
 * A string that changes exactly when the poll has a reason to start over:
 * a question joined or left the list, or the CONTENT of a question that has no
 * topic yet was edited (the server re-queues those). It does not change on a
 * reorder, an answer-key edit, or an edit to a question that is already tagged
 * — the page replaces its `questions` array on every one of those, and none of
 * them is news about tagging.
 */
export function topicListKey(questions) {
  if (!Array.isArray(questions)) return "";
  const parts = [];
  for (const q of questions) {
    if (!q || typeof q !== "object" || q.id == null) continue;
    parts.push(q.topic_id ? String(q.id) : `${q.id}~${contentFingerprint(q)}`);
  }
  parts.sort();
  return parts.join("|");
}
