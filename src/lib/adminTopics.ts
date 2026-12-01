/**
 * adminTopics.ts — the admin console's half of "question topics": one typed
 * wrapper per admin RPC of 20261129000000_question_topics.sql, plus the call
 * into the `topic-tagger` edge function ("Run now", "is it deployed?").
 *
 * Rules this module keeps (and the Topics panel relies on):
 *
 *   1. ONE JSON VALUE PER CALL. Every read is an RPC that returns a single
 *      jsonb value, never a table: PostgREST cuts table responses at 1,000
 *      rows without saying so, and a syllabus is bigger than that. Calls are
 *      per exam (tree, seed) because authenticated RPCs time out at ~8 s.
 *      (Two reads are not RPCs — countStarterEntries and
 *      fetchExamCategoryNames — and say why the cut cannot reach them.)
 *
 *   2. THROW READABLE SENTENCES. The SQL raises `CODE: sentence` (e.g.
 *      `SYLLABUS_IN_USE: 3 questions use this entry — …`). The wrappers throw
 *      an AdminTopicsError whose `message` is the sentence (code stripped,
 *      first letter capitalised) and whose `code` is the code, so the panel can
 *      toast the message as is.
 *
 *   3. "NOT SET UP" IS ITS OWN ANSWER. Before the migration is hand-pasted
 *      every RPC is missing. `isTopicsBackendMissing(error)` recognises that
 *      (house regex) so the panel can show one calm "paste this file" card
 *      instead of a wall of red toasts.
 *
 *   4. NO TOASTS, NO REACT. Admin-only, but still a lib: it returns or throws;
 *      the panel reports through sonner.
 *
 * Untyped RPCs go through `(supabase.rpc as any)` like the rest of the app —
 * none of these functions is in the generated types.
 */
import { supabase } from "@/integrations/supabase/client";

export const QUESTION_TOPICS_MIGRATION = "20261129000000_question_topics.sql";
export const TOPIC_TAGGER_CRON_MIGRATION = "20261129010000_topic_tagger_cron.sql";
/** admin_topic_questions — the eye buttons. Separate, so its absence blanks only them. */
export const TOPIC_PREVIEW_MIGRATION = "20261129020000_topic_question_preview.sql";
export const TOPIC_TAGGER_FUNCTION = "topic-tagger";

/** The house test for "that function / table is not on this database yet". */
const MISSING_BACKEND = /does not exist|schema cache|PGRST202|PGRST205|42883|42P01/i;

/* ════════════════════════════════════════════════════════════════════════
 * Shapes (SPEC §3.9)
 * ════════════════════════════════════════════════════════════════════════ */

export type SyllabusLevel = 1 | 2 | 3 | 4;
export type ReviewStatus = "approved" | "pending";
export type NodeOrigin = "seed" | "ai" | "admin" | "system";

export type SyllabusRoot = {
  id: string;
  name: string;
  origin: NodeOrigin;
  review_status: ReviewStatus;
  subjects: number;
  chapters: number;
  topics: number;
  pending: number;
  questions: number;
};

export type SyllabusTreeNode = {
  id: string;
  parent_id: string | null;
  level: SyllabusLevel;
  name: string;
  origin: NodeOrigin;
  review_status: ReviewStatus;
  /** Questions tagged directly with this node (0 above level 4). */
  questions: number;
};

export type SyllabusAlias = { id: string; parent_id: string | null; name: string; node_id: string };

export type SyllabusTree = { nodes: SyllabusTreeNode[]; aliases: SyllabusAlias[] };

export type PendingNode = {
  id: string;
  level: SyllabusLevel;
  name: string;
  root_id: string;
  path: { id: string; level: SyllabusLevel; name: string }[];
  /** Questions tagged under the node or its descendants. */
  questions: number;
  sample: string | null;
  created_at: string;
};

export type MergeResult = { moved_questions: number; merged_children: number; moved_children: number };
export type SeedResult = { created: number; existing: number };

export type TaggerRun = {
  id: string;
  trigger: string;
  started_at: string;
  finished_at: string | null;
  claimed: number;
  tagged: number;
  inherited: number;
  failed: number;
  released: number;
  new_nodes: number;
  gemini_calls: number;
  models: unknown;
  note: string | null;
  error: string | null;
};

export type TaggerHealth = {
  questions: { total: number; tagged: number; ai: number; manual: number; untagged: number };
  queue: { total: number; due: number; needs_attention: number; empty: number };
  review_pending: number;
  roots: number;
  state: {
    enabled: boolean;
    running_until: string | null;
    paused_until: string | null;
    pause_reason: string | null;
    function_url: string | null;
    last_tick_at: string | null;
    model_chain: unknown;
  } | null;
  keys: { slot: string; until: string; reason: string | null }[];
  calls_today: number;
  runs: TaggerRun[];
  /** `installed: null` = pg_cron is not on this database. */
  cron: { installed: boolean | null; schedule: string | null } | null;
  last_http: { status_code: number | null; error: string | null; at: string | null } | null;
};

export type NeedsAttentionRow = {
  question_id: string;
  exam_id: string;
  exam_name: string;
  exam_category: string | null;
  root_id: string | null;
  section_name: string | null;
  q_no: number | null;
  snippet: string | null;
  has_image: boolean;
  attempts: number;
  last_error: string | null;
  next_attempt_at: string | null;
};

export type SetTopicResult = { question_ids: string[]; topic_id: string | null; topic_source: "manual" | null };

/** One question as admin_topic_questions returns it: whole, plus where it lives. */
export type TopicQuestion = {
  id: string;
  q_no: number;
  text: string | null;
  answer_type: string;
  options: unknown;
  correct_answer: unknown;
  image_url: string | null;
  image_urls: string[] | null;
  option_image_urls: (string | null)[] | null;
  topic_id: string | null;
  topic_name: string | null;
  topic_source: "ai" | "manual" | null;
  /** Language versions of it that matched — 2 for a bilingual pair, shown once. */
  versions: number;
  exam_id: string;
  exam_name: string;
  exam_category: string | null;
  is_published: boolean;
  section_name: string | null;
  language: string | null;
  created_at: string;
};

/** `total` counts rows, twins included (the review queue's figure); `pairs` folds twins. */
export type TopicQuestions = { total: number; pairs: number; questions: TopicQuestion[] };

/** What an eye button previews: everything under an entry, or exactly these questions. */
export type TopicQuestionsTarget = { node: string } | { questionIds: string[] };

/** What the edge function says to `{ action: "health" }`. */
export type TaggerFunctionHealth = {
  ok: boolean;
  version: string | null;
  keys: { slot: string; configured: boolean }[];
  key_count: number;
  model_chain_env: string | null;
  knobs: Record<string, unknown>;
};

/* ════════════════════════════════════════════════════════════════════════
 * Errors
 * ════════════════════════════════════════════════════════════════════════ */

export class AdminTopicsError extends Error {
  code: string;
  status: number;
  /** The topic-tagger build that answered, when it did (x-topic-tagger-version). */
  version: string | null = null;
  constructor(message: string, code = "request_failed", status = 0) {
    super(message);
    this.name = "AdminTopicsError";
    this.code = code;
    this.status = status;
  }
}

/** Is this error "the topics SQL (or the function) is not on this project yet"? */
export function isTopicsBackendMissing(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === "string") return MISSING_BACKEND.test(error);
  const e = error as { code?: unknown; message?: unknown };
  if (e.code === "missing_migration") return true;
  return MISSING_BACKEND.test(`${e.code ?? ""} ${e.message ?? ""}`);
}

/**
 * `SYLLABUS_IN_USE: 3 questions use this entry …` → code + "3 questions use
 * this entry …". A message without a code prefix comes back unchanged.
 */
export function splitTopicsError(message: string): { code: string | null; text: string } {
  const raw = (message || "").trim();
  const m = /^([A-Z][A-Z0-9_]{3,}):\s*(.*)$/s.exec(raw);
  if (!m) return { code: null, text: raw };
  const rest = m[2].trim();
  return { code: m[1], text: rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : m[1] };
}

function toError(error: any): AdminTopicsError {
  const message = String(error?.message ?? error ?? "");
  if (isTopicsBackendMissing(error)) {
    return new AdminTopicsError(
      `Topics are not set up on this database yet. Apply ${QUESTION_TOPICS_MIGRATION} first.`,
      "missing_migration",
    );
  }
  const { code, text } = splitTopicsError(message);
  return new AdminTopicsError(text || "Something went wrong. Try again.", code ?? String(error?.code || "request_failed"));
}

/** One sentence for a toast. */
export function describeTopicsError(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return "Something went wrong. Try again.";
}

/* ════════════════════════════════════════════════════════════════════════
 * RPC wrappers — names and argument names are SPEC §3.9, literally
 * ════════════════════════════════════════════════════════════════════════ */

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await (supabase.rpc as any)(name, args ?? {});
  if (error) throw toError(error);
  return data as T;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

export const fetchTaggerHealth = () => rpc<TaggerHealth>("admin_topic_tagger_health");

export const fetchSyllabusRoots = async () => list<SyllabusRoot>(await rpc("admin_syllabus_roots"));

export const fetchSyllabusTree = async (rootId: string): Promise<SyllabusTree> => {
  const data = await rpc<any>("admin_syllabus_tree", { p_root: rootId });
  return { nodes: list<SyllabusTreeNode>(data?.nodes), aliases: list<SyllabusAlias>(data?.aliases) };
};

export const fetchPendingNodes = async (limit = 200) =>
  list<PendingNode>(await rpc("admin_syllabus_pending", { p_limit: limit }));

export const addSyllabusNode = (parentId: string | null, name: string) =>
  rpc<SyllabusTreeNode>("admin_syllabus_add", { p_parent: parentId, p_name: name });

export const renameSyllabusNode = (nodeId: string, name: string) =>
  rpc<SyllabusTreeNode>("admin_syllabus_rename", { p_node: nodeId, p_name: name });

export const approveSyllabusNodes = async (nodeIds: string[]) =>
  num(await rpc("admin_syllabus_approve", { p_node_ids: nodeIds }));

export const mergeSyllabusNodes = (fromId: string, intoId: string) =>
  rpc<MergeResult>("admin_syllabus_merge", { p_from: fromId, p_into: intoId });

export const moveSyllabusNode = (nodeId: string, newParentId: string) =>
  rpc<unknown>("admin_syllabus_move", { p_node: nodeId, p_new_parent: newParentId });

export const deleteSyllabusNode = (nodeId: string) => rpc<unknown>("admin_syllabus_delete", { p_node: nodeId });

export const rejectSyllabusNode = async (nodeId: string) => {
  const data = await rpc<any>("admin_syllabus_reject", { p_node: nodeId });
  return { requeued: num(data?.requeued) };
};

export const seedSyllabus = async (exam: string, subjects: SeedSubject[]): Promise<SeedResult> => {
  const data = await rpc<any>("admin_syllabus_seed", { p_exam: exam, p_tree: subjects });
  return { created: num(data?.created), existing: num(data?.existing) };
};

/**
 * How many entries UNDER an exam a starter load created (origin 'seed') —
 * what tells a loaded exam from one the tagger or the AI merely named. The
 * exam's own row is left out (level > 1): a load that created the exam gave
 * that row origin 'seed' too, and it proves nothing about what is under it.
 *
 * The two reads below are the only ones here that are not RPCs, and rule 1
 * still holds for both: syllabus_nodes is readable by everyone and this is a
 * HEAD count, which returns no rows for PostgREST to cut; exam_categories is
 * the short list every exam picker already reads.
 */
export const countStarterEntries = async (rootId: string): Promise<number> => {
  const { count, error } = await (supabase as any)
    .from("syllabus_nodes")
    .select("id", { count: "exact", head: true })
    .eq("root_id", rootId)
    .eq("origin", "seed")
    .gt("level", 1);
  if (error) throw toError(error);
  // A HEAD answer has no body: one that went wrong can come back with no error and no count.
  // "No count" must never read as "none" — the panel loads a starter file on the strength of a 0.
  if (typeof count !== "number") throw new AdminTopicsError("Could not count that exam's starter entries. Try again.");
  return count;
};

/** The exam categories' names. */
export const fetchExamCategoryNames = async (): Promise<string[]> => {
  const { data, error } = await (supabase as any).from("exam_categories").select("name");
  if (error) throw toError(error);
  return list<{ name?: unknown }>(data).map((row) => String(row?.name ?? "").trim()).filter(Boolean);
};

export const fetchNeedsAttention = async (limit = 100) =>
  list<NeedsAttentionRow>(await rpc("admin_topic_needs_attention", { p_limit: limit }));

export const adminSetQuestionTopic = (questionId: string, topicId: string | null) =>
  rpc<SetTopicResult>("admin_set_question_topic", { p_question_id: questionId, p_topic_id: topicId });

/** `null` = every needs-attention row. Returns how many rows were reset. */
export const retryTopicQuestions = async (questionIds: string[] | null) =>
  num(await rpc("admin_topic_retry", { p_question_ids: questionIds }));

export const setTaggerEnabled = async (enabled: boolean) =>
  (await rpc<boolean>("admin_topic_tagger_set_enabled", { p_enabled: enabled })) === true;

/**
 * Newest first, one per bilingual pair. Before TOPIC_PREVIEW_MIGRATION is
 * pasted this throws the house "missing_migration" error — callers name that
 * file, not QUESTION_TOPICS_MIGRATION (which toError's sentence names).
 */
export const fetchTopicQuestions = async (target: TopicQuestionsTarget, limit = 12): Promise<TopicQuestions> => {
  const data = await rpc<any>("admin_topic_questions", {
    p_node: "node" in target ? target.node : null,
    p_question_ids: "questionIds" in target ? target.questionIds : null,
    p_limit: limit,
  });
  return { total: num(data?.total), pairs: num(data?.pairs), questions: list<TopicQuestion>(data?.questions) };
};

export type SeedSubject = { name: string; chapters: { name: string; topics: string[] }[] };

/* ════════════════════════════════════════════════════════════════════════
 * The edge function
 * ════════════════════════════════════════════════════════════════════════ */

/**
 * supabase.functions.invoke folds any non-2xx into `error` and keeps the body
 * on error.context (a Response). The function answers failures with
 * {error:{code,message}} — surface that instead of "non-2xx". A gateway 404
 * with no envelope means the function was never deployed.
 */
export async function invokeTagger(action: "run"): Promise<{ ok: boolean; started?: boolean }>;
export async function invokeTagger(action: "health"): Promise<TaggerFunctionHealth>;
export async function invokeTagger(action: "run" | "health"): Promise<any> {
  const { data, error } = await supabase.functions.invoke(TOPIC_TAGGER_FUNCTION, { body: { action } });
  if (error) {
    let code = "request_failed";
    let message = error.message || "The topic tagger did not respond.";
    let status = 0;
    let version: string | null = null;
    const ctx = (error as any)?.context;
    if (ctx && typeof ctx.json === "function") {
      status = typeof ctx.status === "number" ? ctx.status : 0;
      // The function stamps every answer, refusals included: proof it is deployed.
      version = typeof ctx.headers?.get === "function" ? ctx.headers.get("x-topic-tagger-version") || null : null;
      try {
        const j = await ctx.json();
        if (j?.error?.code) code = String(j.error.code);
        if (j?.error?.message) message = String(j.error.message);
      } catch {
        /* body was not JSON */
      }
    }
    if (status === 404 && code === "request_failed") {
      message = `The topic tagger is not deployed on this project yet (${TOPIC_TAGGER_FUNCTION}).`;
      code = "not_deployed";
    }
    const err = new AdminTopicsError(message, code, status);
    err.version = version;
    throw err;
  }
  const envelope = (data as any)?.error;
  if (envelope && typeof envelope === "object") {
    throw new AdminTopicsError(String(envelope.message ?? "The topic tagger refused."), String(envelope.code ?? "request_failed"), 200);
  }
  if (action === "health") {
    const d = (data ?? {}) as any;
    const keys = list<{ slot: string; configured: boolean }>(d.keys);
    return {
      ok: d.ok === true,
      version: d.version == null ? null : String(d.version),
      keys,
      key_count: Number.isFinite(d.key_count) ? d.key_count : keys.filter((k) => k.configured).length,
      model_chain_env: d.model_chain_env ?? null,
      knobs: d.knobs && typeof d.knobs === "object" ? d.knobs : {},
    } satisfies TaggerFunctionHealth;
  }
  return data;
}
