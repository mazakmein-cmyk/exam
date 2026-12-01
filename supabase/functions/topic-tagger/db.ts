// supabase/functions/topic-tagger/db.ts
//
// The tagger's only door to the database, and the ONLY file in this function
// that names an RPC.
//
// Every method below is exactly one `client.rpc(name, args)` against a worker
// function of migration 20261129000000_question_topics.sql (SPEC section 3.7).
// The names and the argument names (p_run, p_limit, …) are the contract with
// that SQL: PostgREST matches a function by its argument NAMES, so a renamed
// key here is "function not found in the schema cache" at runtime — which is
// why an end-to-end test drives this very createDb() against the real SQL.
//
// Nothing here knows about Deno or about supabase-js beyond the one method it
// calls, so the Node tests run this file as it is with a fake client.
//
// All worker RPCs are EXECUTE-for-service_role only. The one exception is
// admin_topic_tagger_gate(), which must be called with the CALLER's JWT — it is
// how the front door learns that a "run" / "health" request comes from an
// admin — and therefore takes its own client (adminGate, at the bottom).

// deno-lint-ignore no-explicit-any
export type Json = any;

/** The one thing this file needs from a supabase-js client. */
export interface RpcClient {
  rpc(
    name: string,
    args?: Record<string, unknown>
  ): PromiseLike<{ data: Json; error: { message?: string; code?: string; details?: string; hint?: string } | null }>;
}

// ─── Shapes (SPEC 3.7 — do not rename a key) ─────────────────────────────────

export type KeyRest = { slot: string; until: string; reason?: string | null };

export type BeginRun =
  | { ok: false; reason: string; until?: string | null }
  | {
      ok: true;
      run_id: string;
      /** `{ models: [...], discovered_at }` as last persisted, or null. */
      model_chain: Json | null;
      model_notes: Record<string, Json>;
      /** Only rows whose rest has not ended yet. */
      key_rest: KeyRest[];
      calls_today: number;
      import_active: boolean;
    };

/** One unit of work: a question, or the bilingual twins of one question. */
export type Unit = {
  unit: string;
  question_ids: string[];
  exam_id: string;
  exam_name: string;
  exam_category: string | null;
  root_id: string;
  root_name: string;
  section_name: string;
  language: string;
  section_subject_id: string | null;
  text: string;
  options: Json | null;
  answer_type: string;
  image_urls: string[];
  reason: string;
  attempts: number;
  current_topic_id: string | null;
  current_path: string | null;
};

export type Claim = { units: Unit[]; inherited: number; remapped: number; skipped_empty: number };

export type SyllabusTree = {
  root: { id: string; name: string } | null;
  subjects: {
    id: string;
    name: string;
    chapters: { id: string; name: string; topics: { id: string; name: string }[] }[];
  }[];
};

/** What topic_tagger_apply takes: an existing topic, the create path, or a failure. */
export type ApplyResult =
  | { unit: string; question_ids: string[]; root_id: string; topic_id: string }
  | {
      unit: string;
      question_ids: string[];
      root_id: string;
      subject_id?: string;
      subject_name?: string;
      chapter_id?: string;
      chapter_name?: string;
      topic_name: string;
    }
  | { unit: string; question_ids: string[]; error: string; kind: "question" | "infra" };

export type ApplyReply = {
  tagged: number;
  rows: number;
  created_nodes: number;
  failed: number;
  results: { unit: string; status: "tagged" | "failed" | "rejected" | "kept_manual"; topic_id?: string; error?: string }[];
};

/** Written onto the topic_tagger_runs row by topic_tagger_finish_run. */
export type RunStats = {
  claimed: number;
  tagged: number;
  inherited: number;
  failed: number;
  released: number;
  new_nodes: number;
  gemini_calls: number;
  /** The models that answered in this run, most used first. */
  models: string[];
  note: string | null;
  error: string | null;
};

/**
 * State keys to change when the run ends. Only keys that are PRESENT are
 * applied; an explicit null clears the column.
 */
export type StatePatch = {
  model_chain?: Json | null;
  model_notes?: Record<string, Json>;
  paused_until?: string | null;
  pause_reason?: string | null;
};

export interface TaggerDb {
  /** Does `secret` equal topic_tagger_state.secret? (the cron tick's credential) */
  secretOk(secret: string): Promise<boolean>;
  /** Queue every untagged question that has no queue row yet. Returns how many were added. */
  reconcile(limit?: number): Promise<number>;
  /** Take the single-flight lease and open a run row — or learn why not. */
  beginRun(trigger: string, budgetSeconds?: number): Promise<BeginRun>;
  /** Lease up to `limit` due units. Twins inherit and stale rows are cleaned up inside. */
  claim(runId: string, limit?: number, leaseSeconds?: number): Promise<Claim>;
  /** The syllabus under one exam root, every status, ordered by name. */
  tree(rootId: string): Promise<SyllabusTree>;
  /** Write results (tags, new nodes, failures) for claimed units. */
  apply(runId: string, results: ApplyResult[]): Promise<ApplyReply>;
  /** Hand leased questions back untouched: due again now. Returns rows released. */
  release(questionIds: string[]): Promise<number>;
  /** Keep every run off a key for `seconds` (a longer existing rest wins). */
  restKey(slot: string, seconds: number, reason: string): Promise<void>;
  /** A key that answered is no longer resting. */
  clearKey(slot: string): Promise<void>;
  /** Close the run row, apply the state patch, drop the single-flight lease. */
  finishRun(runId: string, stats: RunStats, state?: StatePatch): Promise<void>;
}

// ─── One RPC, one error shape ────────────────────────────────────────────────

const MIGRATION = "20261129000000_question_topics.sql";

/**
 * Call one RPC and return its data, or throw an Error that says which function
 * failed and what the database said. A function PostgREST cannot find is named
 * as the unpasted migration it almost always is.
 */
async function rpc(client: RpcClient, name: string, args?: Record<string, unknown>): Promise<Json> {
  const { data, error } = await client.rpc(name, args);
  if (error) {
    const message = error.message || error.details || error.hint || "unknown database error";
    const code = error.code ? ` [${error.code}]` : "";
    const missing = /does not exist|schema cache|PGRST202|PGRST205/i.test(`${message} ${error.code ?? ""}`)
      ? ` — is ${MIGRATION} applied to this project?`
      : "";
    throw new Error(`${name} failed: ${message}${code}${missing}`);
  }
  return data;
}

const int = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
};
const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);
const record = (value: unknown): Record<string, Json> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, Json>) : {};

/**
 * The worker RPCs over a SERVICE-ROLE client. Each method is exactly one
 * `client.rpc(name, args)`; what follows the call only reads the reply into
 * the declared shape, so a missing array is an empty one rather than a crash
 * three modules later.
 */
export function createDb(client: RpcClient): TaggerDb {
  return {
    async secretOk(secret) {
      const data = await rpc(client, "topic_tagger_secret_ok", { p_secret: secret });
      return data === true;
    },

    async reconcile(limit = 500) {
      const data = await rpc(client, "topic_tagger_reconcile", { p_limit: limit });
      return int(data);
    },

    async beginRun(trigger, budgetSeconds = 140) {
      const data = await rpc(client, "topic_tagger_begin_run", {
        p_trigger: trigger,
        p_budget_seconds: budgetSeconds,
      });
      const reply = record(data);
      if (reply.ok !== true) {
        return {
          ok: false,
          reason: typeof reply.reason === "string" && reply.reason ? reply.reason : "unknown",
          until: typeof reply.until === "string" ? reply.until : null,
        };
      }
      if (typeof reply.run_id !== "string" || !reply.run_id) {
        throw new Error("topic_tagger_begin_run failed: it answered ok without a run_id");
      }
      return {
        ok: true,
        run_id: reply.run_id,
        model_chain: reply.model_chain ?? null,
        model_notes: record(reply.model_notes),
        key_rest: list<KeyRest>(reply.key_rest),
        calls_today: int(reply.calls_today),
        import_active: reply.import_active === true,
      };
    },

    async claim(runId, limit = 60, leaseSeconds = 300) {
      const data = await rpc(client, "topic_tagger_claim", {
        p_run: runId,
        p_limit: limit,
        p_lease_seconds: leaseSeconds,
      });
      const reply = record(data);
      return {
        units: list<Unit>(reply.units),
        inherited: int(reply.inherited),
        remapped: int(reply.remapped),
        skipped_empty: int(reply.skipped_empty),
      };
    },

    async tree(rootId) {
      const data = await rpc(client, "topic_tagger_tree", { p_root: rootId });
      const reply = record(data);
      return {
        root: reply.root && typeof reply.root === "object" ? reply.root : null,
        subjects: list<SyllabusTree["subjects"][number]>(reply.subjects),
      };
    },

    async apply(runId, results) {
      const data = await rpc(client, "topic_tagger_apply", { p_run: runId, p_results: results });
      const reply = record(data);
      return {
        tagged: int(reply.tagged),
        rows: int(reply.rows),
        created_nodes: int(reply.created_nodes),
        failed: int(reply.failed),
        results: list<ApplyReply["results"][number]>(reply.results),
      };
    },

    async release(questionIds) {
      const data = await rpc(client, "topic_tagger_release", { p_question_ids: questionIds });
      return int(data);
    },

    async restKey(slot, seconds, reason) {
      await rpc(client, "topic_tagger_rest_key", { p_slot: slot, p_seconds: seconds, p_reason: reason });
    },

    async clearKey(slot) {
      await rpc(client, "topic_tagger_clear_key", { p_slot: slot });
    },

    async finishRun(runId, stats, state = {}) {
      await rpc(client, "topic_tagger_finish_run", { p_run: runId, p_stats: stats, p_state: state });
    },
  };
}

/**
 * Is the caller an admin? `userClient` must forward the CALLER's Authorization
 * header: admin_topic_tagger_gate() reads the e-mail claim of that JWT and
 * raises for anyone else, and `anon` cannot execute it at all. Any failure —
 * a forged token, a non-admin, a database without the migration — is "no".
 */
export async function adminGate(userClient: RpcClient): Promise<boolean> {
  try {
    const { data, error } = await userClient.rpc("admin_topic_tagger_gate");
    return !error && data === true;
  } catch {
    return false;
  }
}
