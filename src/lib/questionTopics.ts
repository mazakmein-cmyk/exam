/**
 * questionTopics.ts — the Supabase half of "question topics" for the creator's
 * Edit Exam page: the syllabus-and-grant read, the per-question write, and the
 * narrow re-read the tagging poll uses.
 *
 * Everything here arrives by hand-pasted migration
 * (20261129000000_question_topics.sql), so every read is absent-tolerant in the
 * same way as aiImportSettings.ts: a missing function, no session, a network
 * drop or an answer we cannot read all resolve to "unavailable", and the chip
 * simply does not render. Hiding a topic a creator was granted is a cosmetic
 * loss they fix with a reload; a chip that errors on every question row of a
 * database that was never migrated would be a broken editor.
 *
 * The grant (`profiles.can_view_question_topics`) is NOT probed from here. The
 * context function answers `granted` in the same round trip that brings the
 * syllabus, and it is the server — set_question_topic re-checks ownership and
 * the grant on every write — that enforces it. So this module costs an editor
 * load one request, not the probe + getUser + profile read a third access hook
 * would add.
 *
 * Lib code never toasts: the creator pages report through useToast and the
 * admin console through sonner, and both may call in here. Writes return the
 * flat `{ ok, reason?, message? }` shape the other settings modules use.
 *
 * The pure logic (index, search, chip state, error wording) lives in
 * questionTopicTree.js so the node tests can import it without a build step.
 */
import { supabase } from "@/integrations/supabase/client";
import {
  friendlyTopicError,
  isTopicBackendMissing,
  normalizeSetTopicResult,
  normalizeTopicContext,
  topicErrorCode,
} from "@/lib/questionTopicTree.js";

export const QUESTION_TOPICS_MIGRATION = "20261129000000_question_topics.sql";
export const QUESTION_TOPICS_ACCESS_COLUMN = "can_view_question_topics";

/** A syllabus node as the context function returns it: level 2 subject, 3 chapter, 4 topic. */
export type TopicNode = {
  id: string;
  parent_id: string | null;
  level: number;
  name: string;
};

/** What `buildTopicIndex(nodes)` returns. Immutable — build a new one when the nodes change. */
export type TopicIndex = {
  byId: Map<string, TopicNode>;
  /** parent id → its nodes, sorted by name. */
  children: Map<string, TopicNode[]>;
  /** The level-2 nodes, sorted by name. */
  subjects: TopicNode[];
};

export type TopicPath = {
  subject: TopicNode;
  chapter: TopicNode;
  topic: TopicNode;
};

/** See `topicStateOf` in questionTopicTree.js for what each one means. */
export type TopicState = "unknown" | "empty" | "pending" | "stalled" | "tagged";

export type TopicSource = "ai" | "manual";

/** The two columns of `parsed_questions` this feature owns. */
export type QuestionTopicRow = {
  topic_id: string | null;
  topic_source: string | null;
};

/**
 * The slice of a question row the topic code reads. `topic_id` is optional on
 * purpose: ABSENT means the database has no such column yet, which is not the
 * same as `null` ("not tagged yet").
 */
export type TopicQuestion = {
  id: string;
  text?: string | null;
  image_url?: string | null;
  image_urls?: string[] | null;
  topic_id?: string | null;
  topic_source?: string | null;
};

/** `get_question_topic_context(p_exam_id)`, normalised. */
export type TopicContext = {
  /** The admin switched topic tags on for this creator AND the exam is theirs. */
  granted: boolean;
  /** The exam's level-1 node (its category), or null when no syllabus exists for it yet. */
  root: { id: string; name: string } | null;
  /** Levels 2–4 under the root. Empty when not granted. */
  nodes: TopicNode[];
  /** How many of this exam's questions have no topic yet. */
  pending: number;
  /** Question ids the tagger has already failed on three or more times. */
  stuck: string[];
};

/**
 * Flat shape rather than a discriminated union — this project compiles with
 * `strictNullChecks` off, where narrowing on a literal discriminant does not
 * hold. On success the three result fields are set; on failure `reason` and
 * `message` are. `code` is the server's refusal when it named one.
 */
export type SetQuestionTopicResult = {
  ok: boolean;
  reason?: "missing-migration" | "error";
  message?: string;
  code?: string | null;
  /** The question and its twins (same exam, same question_group_id) — all now carry the topic. */
  question_ids?: string[];
  topic_id?: string | null;
  topic_source?: "manual" | null;
};

/**
 * "The function is not on this database" is a property of the database, not of
 * the request: remembered for the SPA session, like a negative `tableHasColumn`
 * probe, so an un-migrated project costs one failed request per page load and
 * not one per exam, per category change or per poll. A reload after pasting the
 * migration clears it.
 */
let contextFunctionMissing = false;

/** One request per exam at a time: a second caller joins the first one's answer. */
const contextInFlight = new Map<string, Promise<TopicContext | null>>();

/**
 * The exam's syllabus plus "may this creator see topics?", in one call.
 *
 * `null` on ANY failure — function missing, not signed in, network, a body we
 * cannot read. A `null` and a `{ granted: false }` look the same on screen
 * (nothing renders); they differ only in that `null` may be worth asking again.
 */
export function fetchQuestionTopicContext(examId: string): Promise<TopicContext | null> {
  if (!examId || contextFunctionMissing) return Promise.resolve(null);

  const joined = contextInFlight.get(examId);
  if (joined) return joined;

  const request = (async (): Promise<TopicContext | null> => {
    try {
      const { data, error } = await (supabase.rpc as any)("get_question_topic_context", {
        p_exam_id: examId,
      });
      if (error) {
        if (isTopicBackendMissing(error)) contextFunctionMissing = true;
        return null;
      }
      return normalizeTopicContext(data) as TopicContext | null;
    } catch {
      return null;
    }
  })();

  contextInFlight.set(examId, request);
  // `then` always runs later, so this cannot race the `set` above even when the
  // request settled without ever reaching the network.
  void request.then(() => {
    if (contextInFlight.get(examId) === request) contextInFlight.delete(examId);
  });
  return request;
}

/**
 * Give a question (and its twins in the other languages) a topic chosen from
 * the existing list, or — `topicId: null` — hand it back to the tagger.
 *
 * The server decides everything that matters: ownership, the grant, and that
 * the topic belongs to this exam's syllabus. A browser cannot write the two
 * columns any other way (a guard trigger keeps the old values), so there is no
 * client-side fallback to a plain `update`.
 */
export async function setQuestionTopic(
  questionId: string,
  topicId: string | null,
): Promise<SetQuestionTopicResult> {
  try {
    const { data, error } = await (supabase.rpc as any)("set_question_topic", {
      p_question_id: questionId,
      p_topic_id: topicId,
    });
    if (error) {
      // The function arrives in the same hand-pasted migration as the columns,
      // so "does not exist" is the expected pre-migration failure and deserves
      // to name the file rather than leak Postgres wording.
      if (isTopicBackendMissing(error)) {
        return {
          ok: false,
          reason: "missing-migration",
          message: `Apply ${QUESTION_TOPICS_MIGRATION} first`,
        };
      }
      return {
        ok: false,
        reason: "error",
        message: friendlyTopicError(error.message),
        code: topicErrorCode(error.message),
      };
    }
    return { ok: true, ...normalizeSetTopicResult(data, questionId, topicId) };
  } catch (e: any) {
    return { ok: false, reason: "error", message: friendlyTopicError(e?.message) };
  }
}

const TOPIC_ROWS_CHUNK = 200;

/**
 * The current topic of each of these questions — what the tagging poll reads.
 * Chunks of 200 ids (they travel in the URL). ANY failure → an empty map, which
 * the poll reads as "nothing changed": a failed poll must never look like news.
 */
export async function fetchQuestionTopicRows(
  questionIds: string[],
): Promise<Map<string, QuestionTopicRow>> {
  const rows = new Map<string, QuestionTopicRow>();
  const ids = Array.from(new Set((questionIds ?? []).filter(Boolean)));
  if (ids.length === 0) return rows;

  try {
    for (let i = 0; i < ids.length; i += TOPIC_ROWS_CHUNK) {
      const { data, error } = await supabase
        .from("parsed_questions")
        .select("id, topic_id, topic_source")
        .in("id", ids.slice(i, i + TOPIC_ROWS_CHUNK));
      if (error) return new Map();
      for (const row of (data ?? []) as any[]) {
        // A row without the key is a database that does not have the column:
        // unknown, so it says nothing.
        if (!row || !row.id || !("topic_id" in row)) continue;
        rows.set(row.id, {
          topic_id: row.topic_id ?? null,
          topic_source: row.topic_source ?? null,
        });
      }
    }
    return rows;
  } catch {
    return new Map();
  }
}

/** Test seam — forget that the context function was missing, and any request in flight. */
export function __resetQuestionTopicsMemo() {
  contextFunctionMissing = false;
  contextInFlight.clear();
}
