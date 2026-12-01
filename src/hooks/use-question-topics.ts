import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import {
  QUESTION_TOPICS_MIGRATION,
  fetchQuestionTopicContext,
  fetchQuestionTopicRows,
  setQuestionTopic,
  type QuestionTopicRow,
  type TopicContext,
  type TopicIndex,
  type TopicPath,
  type TopicQuestion,
  type TopicSource,
  type TopicState,
} from "@/lib/questionTopics";
import {
  TOPIC_POLL_TIMING,
  buildTopicIndex,
  contentFingerprint,
  effectiveTopic,
  nextTopicPollDelay,
  sameTopicContext,
  topicListKey,
  topicPath,
  topicSourceOf,
  topicStateOf,
} from "@/lib/questionTopicTree.js";

type PollTiming = {
  fastMs: number;
  slowMs: number;
  slowAfterMs: number;
  giveUpAfterMs: number;
  contextRefetchMs: number;
  categoryRecheckMs: readonly number[];
};

let timing: PollTiming = TOPIC_POLL_TIMING;

/**
 * Test seam — shrink the clocks so a headless test can watch a whole poll run
 * (back-off, give-up and all) in a second. No argument restores the real ones.
 */
export function __setQuestionTopicsTiming(next?: Partial<PollTiming>) {
  timing = next ? { ...TOPIC_POLL_TIMING, ...next } : TOPIC_POLL_TIMING;
}

// Shared empties, so "nothing" is the same reference on every render and a
// reset that changes nothing does not re-render the page.
const NO_OVERLAY: Map<string, QuestionTopicRow> = new Map();
const NO_STUCK: Set<string> = new Set();
const NO_IDS: string[] = [];
const noop = () => {};

type Args = {
  examId: string | null | undefined;
  /**
   * The page's LIVE category — its form state, not `exam.exam_category`, which
   * the page never refreshes after a save.
   */
  examCategory: string | null | undefined;
  /** The rows the page is showing: the open section, in the open language. */
  questions: TopicQuestion[];
  /**
   * The page's "a save is running" flag. When it falls back to false after a
   * category pick, the save has reached the database: re-read the syllabus.
   */
  saving?: boolean;
};

/**
 * Topics for the question rows of the Edit Exam page: what each row's chip
 * says, the syllabus its picker offers, and the write behind a manual pick.
 *
 * INVISIBLE UNTIL PROVEN OTHERWISE. `visible` starts false and turns true only
 * when the context function has answered AND said this creator is granted, so
 * a creator without the grant — and every creator on a database without the
 * migration — gets the editor exactly as it was. Nothing is even asked until a
 * listed row carries a `topic_id` key: rows come from `select("*")`, so a row
 * without the key IS a database without the column, and that costs no request
 * at all. The grant rides on the context call; there is deliberately no third
 * profile-probing access hook (each one adds a probe, a getUser and a profile
 * read to every editor load).
 *
 * ITS OWN STATE, NEVER THE PAGE'S. What is learned after the rows were loaded
 * — a tag that landed, a manual pick — lives in an overlay keyed by question
 * id, and the overlay wins over the row. The page's `setQuestions` is never
 * called: every call re-arms the page's instruction-fact collection and
 * re-renders every row's KaTeX, and four of the page's own setters would put
 * an older array straight back.
 *
 * POLLS ONLY WHILE SOMETHING IS PENDING, and only in a visible tab: every 20 s,
 * every 60 s once a run is ten minutes old; twenty minutes without a single
 * row changing and it stops and calls the rest "stalled" (the server keeps
 * trying — the page just stops asking). It starts over when the question list
 * changes. A poll that changes nothing sets no state, so it does not re-render
 * the page on a timer.
 *
 * THE CATEGORY IS FORM STATE. It changes when the creator picks one, and
 * reaches the database only when they save — which this hook cannot see. So a
 * change is followed by the refetch the contract asks for AND a few spaced
 * re-checks that stop as soon as the exam's syllabus root has moved; a save
 * that finishes later (`saving` back to false) re-reads once more. A pick
 * the server refuses as "not in this exam's syllabus" also refetches: that is
 * the same staleness, discovered the other way.
 */
export function useQuestionTopics({ examId, examCategory, questions, saving }: Args) {
  const { toast } = useToast();

  const [loaded, setLoaded] = useState<{ examId: string; context: TopicContext } | null>(null);
  const [overlay, setOverlay] = useState<Map<string, QuestionTopicRow>>(NO_OVERLAY);
  const [gaveUp, setGaveUp] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  /**
   * Ids the context listed as stuck that the server has since re-queued with
   * a clean slate: handed back to the tagger, or their content edited.
   */
  const [unstuck, setUnstuck] = useState<Set<string>>(NO_STUCK);

  // A context belongs to the exam it was fetched for; a different exam behind
  // the same mounted page starts from "nothing known".
  const context = loaded && loaded.examId === examId ? loaded.context : null;
  const visible = !!context && context.granted === true;

  const index: TopicIndex | null = useMemo(
    () => (context && context.granted === true ? (buildTopicIndex(context.nodes) as TopicIndex) : null),
    [context],
  );
  const stuck = useMemo(() => {
    if (!context || context.stuck.length === 0) return NO_STUCK;
    const ids = context.stuck.filter((id) => !unstuck.has(id));
    return ids.length > 0 ? new Set<string>(ids) : NO_STUCK;
  }, [context, unstuck]);
  const rootId = context?.root?.id ?? null;

  const mountedRef = useRef(true);
  const examIdRef = useRef(examId);
  examIdRef.current = examId;
  const contextRef = useRef(context);
  contextRef.current = context;
  const indexRef = useRef(index);
  indexRef.current = index;
  /**
   * The overlay as of the last write to it. Written synchronously by
   * commitOverlay (state only mirrors it for rendering), because the poll and
   * the write queue read it from async code between renders.
   */
  const overlayRef = useRef(overlay);

  const loadSeqRef = useRef(0);
  const lastContextAtRef = useRef(0);
  /** The exam the server last answered "not granted" for, if any. */
  const deniedExamRef = useRef<string | null>(null);
  const requestedKeyRef = useRef<string | null>(null);
  const recheckTimersRef = useRef<number[]>([]);
  const triedTopicIdsRef = useRef<Set<string>>(new Set());
  const seenRef = useRef<Map<string, string>>(new Map());
  const clockRef = useRef({ elapsedMs: 0, quietMs: 0 });
  const loopRef = useRef<{ restart: () => void } | null>(null);
  const writeChainRef = useRef<Promise<void>>(Promise.resolve());
  const writesLeftRef = useRef<Map<string, number>>(new Map());
  const confirmedRef = useRef<Map<string, QuestionTopicRow | undefined>>(new Map());
  /**
   * Bumped per question when a manual pick starts and when it is answered. A
   * poll answer for a question whose number moved while the read was out is
   * older than the pick, and is dropped.
   */
  const writeVersionRef = useRef<Map<string, number>>(new Map());
  /** Content fingerprints of the stuck rows as first seen, to notice an edit. */
  const stuckContentRef = useRef<Map<string, string>>(new Map());
  /** Whether a category pick is still waiting for the root to move. */
  const categoryPendingRef = useRef(false);

  const bumpWrites = useCallback((ids: string[]) => {
    const versions = writeVersionRef.current;
    for (const id of ids) versions.set(id, (versions.get(id) ?? 0) + 1);
  }, []);

  const clearRechecks = useCallback(() => {
    for (const t of recheckTimersRef.current) window.clearTimeout(t);
    recheckTimersRef.current = [];
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearRechecks();
    };
  }, [clearRechecks]);

  /** Apply `[id, row]` pairs (`null` removes). Sets state only when something really changed. */
  const commitOverlay = useCallback((entries: Array<[string, QuestionTopicRow | null]>) => {
    const current = overlayRef.current;
    let next: Map<string, QuestionTopicRow> | null = null;
    for (const [id, row] of entries) {
      const had = (next ?? current).get(id);
      if (row === null) {
        if (had === undefined) continue;
        if (!next) next = new Map(current);
        next.delete(id);
      } else if (!had || had.topic_id !== row.topic_id || had.topic_source !== row.topic_source) {
        if (!next) next = new Map(current);
        next.set(id, row);
      }
    }
    if (!next) return false;
    overlayRef.current = next;
    setOverlay(next);
    return true;
  }, []);

  /** Resolves false only when the server could not be read (the request dropped). */
  const loadContext = useCallback(async (): Promise<boolean> => {
    const id = examIdRef.current;
    if (!id) return false;
    const seq = ++loadSeqRef.current;
    lastContextAtRef.current = Date.now();
    const next = await fetchQuestionTopicContext(id);
    // Superseded: a newer request owns the answer.
    if (!mountedRef.current || seq !== loadSeqRef.current || examIdRef.current !== id) return true;
    // Unavailable: keep what we had. On a first load that is nothing, so the
    // chips stay hidden; on a refetch it is the tree already on screen, which a
    // dropped request must not blank.
    if (!next) return false;
    if (next.granted !== true) {
      // Remembered in a ref, not in state: for the creators who do not have
      // the feature — nearly all of them — the answer must not even re-render
      // the editor. (State is only touched if a grant was withdrawn under an
      // open page, to take the chips away.)
      deniedExamRef.current = id;
      setLoaded((prev) => (prev && prev.examId === id ? null : prev));
      return true;
    }
    deniedExamRef.current = null;
    setLoaded((prev) =>
      prev && prev.examId === id && sameTopicContext(prev.context, next) ? prev : { examId: id, context: next },
    );
    return true;
  }, []);

  const restartPolling = useCallback(() => {
    clockRef.current = { elapsedMs: 0, quietMs: 0 };
    setGaveUp(false);
    loopRef.current?.restart();
  }, []);

  // ── A different exam: nothing carries over ────────────────────────────────
  // Declared before the effects below so that, in the commit where the exam
  // changes, they start from a clean slate.
  useEffect(() => {
    loadSeqRef.current += 1;
    requestedKeyRef.current = null;
    lastContextAtRef.current = 0;
    triedTopicIdsRef.current = new Set();
    seenRef.current = new Map();
    stuckContentRef.current = new Map();
    categoryPendingRef.current = false;
    clearRechecks();
    overlayRef.current = NO_OVERLAY;
    setOverlay(NO_OVERLAY);
    setUnstuck(NO_STUCK);
  }, [examId, clearRechecks]);

  // ── The syllabus and the grant ────────────────────────────────────────────
  const columnPresent = useMemo(
    () => (questions ?? []).some((q) => !!q && typeof q === "object" && "topic_id" in q),
    [questions],
  );

  useEffect(() => {
    if (!examId || !columnPresent) return;
    const key = `${examId}\u0000${examCategory ?? ""}`;
    const previous = requestedKeyRef.current;
    if (previous === key) return;
    requestedKeyRef.current = key;

    // "Not granted" is settled for this page load: a category change cannot
    // grant anything, so the creators who do not have the feature pay for
    // exactly one request per editor load.
    if (deniedExamRef.current === examId) return;
    const current = contextRef.current;

    clearRechecks();
    void loadContext();

    const categoryChanged = previous !== null && previous.startsWith(`${examId}\u0000`);
    if (!categoryChanged) return;
    // Only a syllabus already on screen can go stale; a category change cannot
    // grant anything, so without one there is nothing to re-check for.
    if (current?.granted !== true) return;
    categoryPendingRef.current = true;
    // The refetch above ran before the creator could save, so it usually sees
    // the OLD syllabus. Look again a few times; stop once the root has moved.
    // (A save that lands later is caught by the `saving` effect below.)
    const rootBefore = current?.root?.id ?? null;
    recheckTimersRef.current = timing.categoryRecheckMs.map((ms) =>
      window.setTimeout(() => {
        if (!mountedRef.current || examIdRef.current !== examId) return;
        if (deniedExamRef.current === examId) return;
        if (document.visibilityState !== "visible") return;
        if ((contextRef.current?.root?.id ?? null) !== rootBefore) return;
        void loadContext();
      }, ms),
    );
  }, [examId, examCategory, columnPresent, loadContext, clearRechecks]);

  // The root moved: the category pick has reached the database.
  const rootSeenRef = useRef(rootId);
  if (rootSeenRef.current !== rootId) {
    rootSeenRef.current = rootId;
    categoryPendingRef.current = false;
  }

  // A save finished after a category pick whose new syllabus has not shown up
  // yet: the database has the new category now, so read it once more.
  const wasSavingRef = useRef(!!saving);
  useEffect(() => {
    const was = wasSavingRef.current;
    wasSavingRef.current = !!saving;
    if (!was || saving || !categoryPendingRef.current) return;
    if (!examId || deniedExamRef.current === examId) return;
    void loadContext();
  }, [saving, examId, loadContext]);

  // ── The overlay yields to a row that has news of its own ──────────────────
  // "The overlay wins over the row" holds while the row is the stale copy the
  // page loaded earlier. When the page re-reads a row and its topic columns
  // CHANGED, that read is newer than whatever the overlay remembered.
  useEffect(() => {
    if (!visible) return;
    const seen = seenRef.current;
    const drop: Array<[string, null]> = [];
    for (const q of questions ?? []) {
      if (!q || q.id == null) continue;
      const signature = "topic_id" in q ? `${q.topic_id ?? ""}|${q.topic_source ?? ""}` : "?";
      const before = seen.get(q.id);
      if (before !== undefined && before !== signature && overlayRef.current.has(q.id)) drop.push([q.id, null]);
      seen.set(q.id, signature);
    }
    if (drop.length > 0) commitOverlay(drop);
  }, [visible, questions, commitOverlay]);

  // ── "Stuck" is a snapshot from the context call ───────────────────────────
  // The server re-queues a stuck question with a clean slate when it is handed
  // back to the tagger or its content is edited; from then on it is pending.
  const markUnstuck = useCallback((ids: string[]) => {
    const listedStuck = contextRef.current?.stuck ?? [];
    const freed = ids.filter((id) => listedStuck.includes(id));
    if (freed.length === 0) return;
    setUnstuck((prev) => (freed.every((id) => prev.has(id)) ? prev : new Set([...prev, ...freed])));
  }, []);

  useEffect(() => {
    if (!visible || !context || context.stuck.length === 0) return;
    const seen = stuckContentRef.current;
    const edited: string[] = [];
    for (const q of questions ?? []) {
      if (!q || q.id == null || !context.stuck.includes(q.id)) continue;
      const key = contentFingerprint(q);
      const before = seen.get(q.id);
      if (before === undefined) seen.set(q.id, key);
      else if (before !== key) edited.push(q.id);
    }
    if (edited.length > 0) markUnstuck(edited);
  }, [visible, context, questions, markUnstuck]);

  // ── What is still waiting for a tag ───────────────────────────────────────
  const listed = useMemo(() => {
    const map = new Map<string, TopicQuestion>();
    if (visible) for (const q of questions ?? []) if (q && q.id != null) map.set(q.id, q);
    return map;
  }, [visible, questions]);
  const listedRef = useRef(listed);
  listedRef.current = listed;

  const pendingIds = useMemo(() => {
    if (!visible) return NO_IDS;
    const ids: string[] = [];
    for (const q of questions ?? []) {
      if (q && topicStateOf(q, { overlay, index, stuck, gaveUp }) === "pending") ids.push(q.id);
    }
    return ids.length > 0 ? ids : NO_IDS;
  }, [visible, questions, overlay, index, stuck, gaveUp]);
  const pendingRef = useRef(pendingIds);
  pendingRef.current = pendingIds;
  const hasPending = pendingIds.length > 0;

  // Topic ids on listed rows that the tree cannot place: the tagger made the
  // node after the tree was loaded, or the exam moved to another category.
  const unknownTopicIds = useMemo(() => {
    if (!visible || !index) return NO_IDS;
    const ids = new Set<string>();
    for (const q of questions ?? []) {
      const topic = effectiveTopic(q, overlay);
      if (topic.known && topic.topic_id && !topicPath(index, topic.topic_id)) ids.add(topic.topic_id);
    }
    return ids.size > 0 ? Array.from(ids).sort() : NO_IDS;
  }, [visible, questions, overlay, index]);
  const unknownRef = useRef(unknownTopicIds);
  unknownRef.current = unknownTopicIds;
  const unknownKey = unknownTopicIds.join(",");

  /**
   * Re-read the syllabus for a topic the tree does not know — at most once per
   * `contextRefetchMs`, and only for an id that has not been tried already: a
   * topic under ANOTHER exam's syllabus stays unknown however often we ask.
   * When the throttle says "not yet", the next poll tick asks again.
   */
  const refetchForUnknownTopics = useCallback(
    (extra?: string[]) => {
      const ids = extra && extra.length > 0 ? unknownRef.current.concat(extra) : unknownRef.current;
      if (ids.length === 0) return;
      const tried = triedTopicIdsRef.current;
      if (ids.every((id) => tried.has(id))) return;
      if (Date.now() - lastContextAtRef.current < timing.contextRefetchMs) return;
      const fresh = ids.filter((id) => !tried.has(id));
      for (const id of fresh) tried.add(id);
      void loadContext().then((ok) => {
        // A dropped request answered nothing: those ids are still worth asking about.
        if (!ok) for (const id of fresh) tried.delete(id);
      });
    },
    [loadContext],
  );

  useEffect(() => {
    if (unknownKey) refetchForUnknownTopics();
  }, [unknownKey, refetchForUnknownTopics]);

  // ── Start over when the question list changes ─────────────────────────────
  // Declared before the poll so a loop that starts in the same commit reads a
  // fresh clock. The key ignores reorders and answer-key edits (see
  // topicListKey); a new syllabus root makes every tagged row pending again.
  const listKey = useMemo(() => (visible ? topicListKey(questions) : ""), [visible, questions]);
  useEffect(() => {
    restartPolling();
  }, [listKey, rootId, examId, restartPolling]);

  // ── The poll ──────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!hasPending) return;

    let cancelled = false;
    let timer: number | null = null;
    let waitingForVisible = false;
    let generation = 0;
    let nominal = 0;

    const arm = () => {
      generation += 1;
      const delay = nextTopicPollDelay(clockRef.current, timing);
      if (delay === null) {
        // Twenty quiet minutes. Pending rows now read "stalled", which empties
        // the pending list and lets this effect clean itself up.
        setGaveUp(true);
        return;
      }
      nominal = delay;
      timer = window.setTimeout(tick, delay);
    };

    const tick = async () => {
      timer = null;
      if (cancelled) return;
      if (document.visibilityState !== "visible") {
        // Nobody is looking: no request. The visibility listener resumes.
        waitingForVisible = true;
        return;
      }
      waitingForVisible = false;
      const ids = pendingRef.current;
      if (ids.length === 0) {
        // Nothing to ask about right now. Normally this effect is about to be
        // cleaned up; if it is not, stay alive rather than die silently.
        arm();
        return;
      }

      const mine = generation;
      const waited = nominal;
      const versions = writeVersionRef.current;
      const sentAt = new Map(ids.map((id) => [id, versions.get(id) ?? 0] as const));
      const rows = await fetchQuestionTopicRows(ids);
      if (cancelled || !mountedRef.current) return;

      const changes: Array<[string, QuestionTopicRow]> = [];
      const unplaced: string[] = [];
      rows.forEach((row, id) => {
        const q = listedRef.current.get(id);
        if (!q) return;
        // A manual pick started or was answered while this read was out: the
        // read may predate it, and the pick is what the database holds now.
        if ((versions.get(id) ?? 0) !== sentAt.get(id) || writesLeftRef.current.has(id)) return;
        const now = effectiveTopic(q, overlayRef.current);
        const topicId = row.topic_id || null;
        const source = row.topic_source || null;
        if (now.known && now.topic_id === topicId && now.topic_source === source) return;
        changes.push([id, { topic_id: topicId, topic_source: source }]);
        if (topicId && !topicPath(indexRef.current, topicId)) unplaced.push(topicId);
      });
      // Compared by content: a poll that found nothing new sets no state.
      const changed = changes.length > 0 && commitOverlay(changes);

      refetchForUnknownTopics(unplaced);

      // A restart while the request was out owns the clock and the next timer.
      if (mine !== generation) return;
      clockRef.current.elapsedMs += waited;
      clockRef.current.quietMs = changed ? 0 : clockRef.current.quietMs + waited;
      arm();
    };

    const onVisibilityChange = () => {
      if (cancelled || !waitingForVisible || document.visibilityState !== "visible") return;
      void tick();
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    loopRef.current = {
      restart: () => {
        if (timer !== null) window.clearTimeout(timer);
        timer = null;
        waitingForVisible = false;
        arm();
      },
    };
    arm();

    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      loopRef.current = null;
    };
  }, [hasPending, commitOverlay, refetchForUnknownTopics]);

  // ── A manual pick ─────────────────────────────────────────────────────────
  /**
   * Set a question's topic (`null` = "let MockSetu decide again"). The chip
   * changes at once; the write follows, and a refusal puts the chip back and
   * says why. Writes run one at a time, in the order they were asked for, so
   * two quick picks cannot land out of order.
   */
  const setTopic = useCallback(
    (q: TopicQuestion, topicId: string | null): Promise<void> => {
      const id = q?.id;
      if (!id) return Promise.resolve();

      const left = writesLeftRef.current;
      // What to fall back to if this fails: the overlay as it was before the
      // first write still in flight for this question.
      if (!left.has(id)) confirmedRef.current.set(id, overlayRef.current.get(id));
      left.set(id, (left.get(id) ?? 0) + 1);
      bumpWrites([id]);
      commitOverlay([[id, { topic_id: topicId, topic_source: topicId ? "manual" : null }]]);

      const run = async () => {
        if (mountedRef.current) setBusyId(id);
        const result = await setQuestionTopic(id, topicId);
        bumpWrites(result.ok ? (result.question_ids ?? [id]) : [id]);

        const remaining = (left.get(id) ?? 1) - 1;
        if (remaining > 0) left.set(id, remaining);
        else left.delete(id);
        if (!mountedRef.current) return;

        if (result.ok) {
          const row: QuestionTopicRow = {
            topic_id: result.topic_id ?? null,
            topic_source: result.topic_source ?? null,
          };
          confirmedRef.current.set(id, row);
          // The twins in the other languages carry the same topic now. This
          // question's own entry is left alone while a later pick is queued.
          const entries: Array<[string, QuestionTopicRow]> = [];
          for (const other of result.question_ids ?? [id]) {
            if (other !== id || remaining === 0) entries.push([other, row]);
          }
          commitOverlay(entries);
          // Handed back to the tagger: it is pending again (the server resets a
          // stuck question's attempts too), so ask again.
          if (row.topic_id === null) {
            markUnstuck(result.question_ids ?? [id]);
            restartPolling();
          }
        } else {
          if (remaining === 0) commitOverlay([[id, confirmedRef.current.get(id) ?? null]]);
          if (result.reason === "missing-migration") {
            toast({
              title: "Topics need a migration",
              description: `Apply migration ${QUESTION_TOPICS_MIGRATION}, then reload this page.`,
              variant: "destructive",
            });
          } else {
            toast({
              title: "Couldn't change the topic",
              description: result.message,
              variant: "destructive",
            });
          }
          // The list the creator picked from was out of date.
          if (result.code === "TOPIC_NOT_IN_EXAM_SYLLABUS") void loadContext();
        }

        if (remaining === 0) confirmedRef.current.delete(id);
        setBusyId((current) => (current === id ? null : current));
      };

      const done = writeChainRef.current.then(run, run);
      writeChainRef.current = done.then(noop, noop);
      return done;
    },
    [bumpWrites, commitOverlay, loadContext, markUnstuck, restartPolling, toast],
  );

  // ── What the rows read ────────────────────────────────────────────────────
  const stateOf = useCallback(
    (q: TopicQuestion): TopicState =>
      visible ? (topicStateOf(q, { overlay, index, stuck, gaveUp }) as TopicState) : "unknown",
    [visible, overlay, index, stuck, gaveUp],
  );

  const pathOf = useCallback(
    (q: TopicQuestion): TopicPath | null => {
      if (!visible) return null;
      const topic = effectiveTopic(q, overlay);
      return topic.known && topic.topic_id ? (topicPath(index, topic.topic_id) as TopicPath | null) : null;
    },
    [visible, overlay, index],
  );

  const sourceOf = useCallback(
    (q: TopicQuestion): TopicSource | null => (visible ? (topicSourceOf(q, overlay) as TopicSource | null) : null),
    [visible, overlay],
  );

  return {
    /** Context loaded AND granted. False until then — nothing renders. */
    visible,
    index: visible ? index : null,
    stateOf,
    pathOf,
    sourceOf,
    setTopic,
    busyId,
  };
}
