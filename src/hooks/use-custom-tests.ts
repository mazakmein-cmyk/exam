/**
 * use-custom-tests.ts — TanStack Query over src/lib/customTests/api.ts.
 *
 * Reads are queries; building, renaming, deleting and sharing are mutations
 * that refresh what they change. Taking a test (start, save, next section,
 * check, submit) is NOT here: the runner drives those calls itself, in order,
 * from runnerState.ts, because a cache sitting between a student's answer and
 * the server is exactly what must not happen mid-test. api.ts announces a
 * sitting begun or graded, or a Practice answer checked (onCtSitting), and
 * this file refreshes the list, the test page, the result and the history
 * counts from that.
 *
 * Query results are the functions' own values, refusals included
 * (`isRefused(data)`): a "not enabled" is something to word, not an error. A
 * CtApiError is a real failure; one of kind 'missing' or 'auth' is not
 * retried, since asking again cannot fix it.
 *
 * One phone, several students: everything cached here but the gate belongs to
 * whoever is signed in. When the signed-in account changes (sign-out, another
 * student, a role change) every cached custom-test read is dropped and the
 * ones on screen are asked again as the new account, so one student's list,
 * quota or role is never shown to the next.
 */
import { useEffect, useMemo } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Query, QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
    ctAccept,
    ctBank,
    ctCreate,
    ctCreateFromAttempt,
    ctDelete,
    ctDeleteMany,
    ctGet,
    ctHadBefore,
    ctList,
    ctQuestions,
    ctResult,
    ctShare,
    ctShared,
    ctTree,
    ctUpdate,
    isCtApiError,
    isRefused,
    onCtSitting,
} from "@/lib/customTests/api";
import type { CtMistakesWhich, CtSittingEvent } from "@/lib/customTests/api";
import { CT_GATE_LOADING, fetchCustomTestsGate, lastKnownGate } from "@/lib/customTests/gate";
import { browserStorage, clearDraft } from "@/lib/customTests/draft";
import type { CtCreateInput, CtCreateResult, CtGate, CtMode, CtResult, CtScope, CtStartPayload, CtTestPatch } from "@/lib/customTests/types";

const FIVE_MINUTES = 5 * 60_000;
const LIST_STALE = 30_000;

/**
 * The tree's cache key: the exams, the language and the filters — never the
 * ticked nodes, so ticking costs no request (UX 4.2). Lists are sorted so the
 * same filters picked in another order share an entry.
 */
export function treeKeyScope(scope: CtScope): Omit<CtScope, "nodes"> {
    const sorted = <T>(list: T[] | null) => (list && list.length ? [...list].sort() : null);
    return {
        categories: [...scope.categories].sort(),
        language: scope.language,
        paper_types: sorted(scope.paper_types),
        years: sorted(scope.years),
        papers: sorted(scope.papers),
        answer_types: sorted(scope.answer_types),
        history: scope.history ?? "any",
    };
}

export const ctKeys = {
    all: ["custom-tests"] as const,
    gate: () => ["custom-tests", "gate"] as const,
    bank: () => ["custom-tests", "bank"] as const,
    tree: (scope: CtScope) => ["custom-tests", "tree", treeKeyScope(scope)] as const,
    questions: (scope: CtScope, page: number, pageSize: number) =>
        ["custom-tests", "questions", { ...treeKeyScope(scope), nodes: [...(scope.nodes ?? [])].sort() }, page, pageSize] as const,
    questionsByIds: (language: string, ids: string[]) => ["custom-tests", "questions-ids", language, ids] as const,
    hadBefore: (ids: string[]) => ["custom-tests", "had-before", ids] as const,
    list: () => ["custom-tests", "list"] as const,
    test: (testId: string) => ["custom-tests", "test", testId] as const,
    result: (attemptId: string) => ["custom-tests", "result", attemptId] as const,
    shared: (code: string) => ["custom-tests", "shared", code] as const,
    /** A start payload handed over by create + start, for the runner's first paint. */
    start: (attemptId: string) => ["custom-tests", "start", attemptId] as const,
};

function retry(failureCount: number, error: unknown): boolean {
    if (isCtApiError(error) && (error.kind === "missing" || error.kind === "auth")) return false;
    return failureCount < 1;
}

// ── Wiring: the account on this phone, and sittings the runner reports ──────

/**
 * Who each cache belongs to. In the app there is one QueryClient and one
 * entry; `identity` is "<user id>:<user_type>", "anon", or undefined before
 * the first word from auth, and `lastUserId` the last student signed in, so a
 * different student's sign-in can also drop the builder draft.
 */
type CacheOwner = { identity: string | undefined; lastUserId: string | null };
const clients = new Map<QueryClient, CacheOwner>();
let sittingsWired = false;

/** Every custom-test read but the gate, which is the same for everyone. */
const perAccount = (query: Query) => query.queryKey[0] === "custom-tests" && query.queryKey[1] !== "gate";

type AuthSession = { user?: { id?: string; user_metadata?: { user_type?: string } | null } | null } | null;

function onAuth(qc: QueryClient, owner: CacheOwner, session: AuthSession) {
    const user = session?.user?.id ? session.user : null;
    const next = user ? `${user.id}:${user.user_metadata?.user_type ?? ""}` : "anon";
    if (owner.identity === undefined) {
        owner.identity = next;
        owner.lastUserId = user?.id ?? null;
        return;
    }
    if (next === owner.identity) return;
    owner.identity = next;
    // Out of the auth callback first: supabase-js holds its auth lock while it
    // runs listeners, and a refetch asks that lock for the new token.
    setTimeout(() => {
        void qc.cancelQueries({ predicate: perAccount });
        // Reset drops the data and refetches what is on screen, as the new account.
        void qc.resetQueries({ predicate: perAccount });
    }, 0);
    if (user?.id) {
        // Another student on the same phone: restoring someone else's picks,
        // pins and token would be a leak, not a help.
        if (owner.lastUserId && owner.lastUserId !== user.id) clearDraft(browserStorage());
        owner.lastUserId = user.id;
    }
}

function onSitting(event: CtSittingEvent) {
    for (const qc of clients.keys()) {
        if (event.kind === "checked") {
            // Practice: each Check writes a verdict, so "Not seen before" and "Got
            // wrong before" count differently now, even if the sitting is never
            // submitted. Marked stale only — nothing is fetched while the runner is
            // on screen; the builder reads the tree again once, when it next opens.
            void qc.invalidateQueries({ queryKey: ["custom-tests", "tree"], refetchType: "none" });
            void qc.invalidateQueries({ queryKey: ["custom-tests", "questions"], refetchType: "none" });
            void qc.invalidateQueries({ queryKey: ["custom-tests", "had-before"], refetchType: "none" });
            continue;
        }
        void qc.invalidateQueries({ queryKey: ctKeys.list() });
        void qc.invalidateQueries({ queryKey: event.testId ? ctKeys.test(event.testId) : ["custom-tests", "test"] });
        if (event.kind === "submitted") {
            void qc.invalidateQueries({ queryKey: ctKeys.result(event.attemptId) });
            // What the student has answered moved: "Not seen before" and "Got
            // wrong before" count differently now, in the tree and the lists.
            void qc.invalidateQueries({ queryKey: ["custom-tests", "tree"] });
            void qc.invalidateQueries({ queryKey: ["custom-tests", "questions"] });
            void qc.invalidateQueries({ queryKey: ["custom-tests", "had-before"] });
        }
    }
}

function wire(qc: QueryClient) {
    if (!sittingsWired) {
        sittingsWired = true;
        onCtSitting(onSitting);
    }
    if (clients.has(qc)) return;
    const owner: CacheOwner = { identity: undefined, lastUserId: null };
    clients.set(qc, owner);
    try {
        // Kept for the life of the page, like the cache it guards: a sign-out on
        // another screen must still clear what the hub cached.
        supabase.auth?.onAuthStateChange?.((_event, session) => onAuth(qc, owner, session as AuthSession));
    } catch {
        // No auth to watch (a stubbed client): nothing can change hands either.
    }
}

/** The QueryClient, wired for account changes and sittings. */
function useWiredClient(): QueryClient {
    const qc = useQueryClient();
    useEffect(() => wire(qc), [qc]);
    return qc;
}

/** A refusal that says the feature is off means the gate on screen is stale. */
function noteRefusal<T>(qc: QueryClient, value: T): T {
    if (isRefused(value) && value.reason === "not_enabled") void qc.invalidateQueries({ queryKey: ctKeys.gate() });
    return value;
}

// ── Reads ────────────────────────────────────────────────────────────────────

/**
 * Installed, on or off (gate.ts). 'loading' until the settings row has been
 * read; 'absent' means show no entry point at all. A failed read is never
 * 'absent': the gate known before it stays (this session's, else today's "on"
 * on this phone), else 'loading', and the read is tried again quietly, backing
 * off to every 30 s.
 */
export function useCustomTestsGate(): CtGate {
    useWiredClient();
    const query = useQuery({
        queryKey: ctKeys.gate(),
        queryFn: fetchCustomTestsGate,
        staleTime: FIVE_MINUTES,
        retry: true,
        retryDelay: (attempt) => Math.min(30_000, 1000 * 2 ** attempt),
    });
    const failed = query.failureCount > 0 || query.isError;
    const known = useMemo(() => (failed ? lastKnownGate() : null), [failed]);
    if (query.data) return query.data;
    return known ?? CT_GATE_LOADING;
}

/** Groups, categories, limits, today's quota and the caller's role. */
export function useCtBank(enabled = true) {
    const qc = useWiredClient();
    return useQuery({
        queryKey: ctKeys.bank(),
        queryFn: () => ctBank().then((r) => noteRefusal(qc, r)),
        enabled,
        staleTime: FIVE_MINUTES,
        retry,
    });
}

/**
 * The tree for a scope. Keyed on exams, language and filters only, cached five
 * minutes — or until a sitting is submitted or a Practice answer is checked,
 * which moves the history counts (onSitting) — and the previous tree kept on screen while a new one loads
 * (`isPlaceholderData` is the bar's "counting…").
 */
export function useCtTree(scope: CtScope | null, enabled = true) {
    const qc = useWiredClient();
    return useQuery({
        queryKey: scope ? ctKeys.tree(scope) : ["custom-tests", "tree", null],
        queryFn: () => ctTree(scope as CtScope).then((r) => noteRefusal(qc, r)),
        enabled: enabled && !!scope && scope.categories.length > 0,
        staleTime: FIVE_MINUTES,
        placeholderData: keepPreviousData,
        retry,
    });
}

/** Step 2's list, one page at a time; the last page stays up while the next loads. */
export function useCtQuestionsPage(scope: CtScope | null, page: number, pageSize = 20, enabled = true) {
    const qc = useWiredClient();
    return useQuery({
        queryKey: scope ? ctKeys.questions(scope, page, pageSize) : ["custom-tests", "questions", null],
        queryFn: () => ctQuestions(scope as CtScope, { page, pageSize }).then((r) => noteRefusal(qc, r)),
        enabled: enabled && !!scope && scope.categories.length > 0,
        staleTime: FIVE_MINUTES,
        placeholderData: keepPreviousData,
        retry,
    });
}

/** Exactly these questions (the Pinned and Removed views), whatever the rest of the scope says. */
export function useCtQuestionsByIds(scope: CtScope | null, ids: string[], enabled = true) {
    const qc = useWiredClient();
    return useQuery({
        queryKey: ctKeys.questionsByIds(scope?.language ?? "", ids),
        queryFn: () => ctQuestions(scope as CtScope, { ids }).then((r) => noteRefusal(qc, r)),
        enabled: enabled && !!scope && ids.length > 0,
        staleTime: FIVE_MINUTES,
        placeholderData: keepPreviousData,
        retry,
    });
}

/**
 * Which of these questions the student has had before: asked only for the ones
 * always included or left out, and only while a history filter is on (the
 * caller passes an empty list otherwise, and nothing is requested). The reply
 * carries the ids it is about (`asked`), because the last answer stays up
 * while a changed list loads. Null data: the server cannot say (api.ts
 * ctHadBefore). Stale after a sitting, like the tree's history counts.
 */
export function useCtHadBefore(ids: string[]) {
    const qc = useWiredClient();
    return useQuery({
        queryKey: ctKeys.hadBefore(ids),
        queryFn: async () => {
            const reply = noteRefusal(qc, await ctHadBefore(ids));
            return reply && !isRefused(reply) ? { ...reply, asked: ids } : null;
        },
        enabled: ids.length > 0,
        staleTime: FIVE_MINUTES,
        placeholderData: keepPreviousData,
        retry,
    });
}

export function useCtList(enabled = true) {
    const qc = useWiredClient();
    // 30 s: going hub → test page → hub refetched the list on every mount. Every
    // change to it (create, rename, delete, submit, accept) invalidates it, so
    // a stale list can only be one someone else changed — another tab.
    return useQuery({ queryKey: ctKeys.list(), queryFn: () => ctList().then((r) => noteRefusal(qc, r)), enabled, retry, staleTime: LIST_STALE });
}

export function useCtTest(testId: string | null | undefined, enabled = true) {
    const qc = useWiredClient();
    return useQuery({
        queryKey: ctKeys.test(testId ?? ""),
        queryFn: () => ctGet(testId as string).then((r) => noteRefusal(qc, r)),
        enabled: enabled && !!testId,
        retry,
    });
}

/**
 * A graded attempt never changes, so its result is fetched once — except that
 * a rename or a delete of its test, or its own submit, refreshes it.
 */
export function useCtResult(attemptId: string | null | undefined, enabled = true) {
    const qc = useWiredClient();
    return useQuery({
        queryKey: ctKeys.result(attemptId ?? ""),
        queryFn: () => ctResult(attemptId as string).then((r) => noteRefusal(qc, r)),
        enabled: enabled && !!attemptId,
        staleTime: Infinity,
        retry,
    });
}

export function useCtShared(code: string | null | undefined, enabled = true) {
    useWiredClient();
    return useQuery({
        queryKey: ctKeys.shared(code ?? ""),
        queryFn: () => ctShared(code as string),
        enabled: enabled && !!code,
        retry,
    });
}

// ── Writes ───────────────────────────────────────────────────────────────────

/** Cached results of one test's sittings (they carry its name, or go with it). */
const resultsOf = (testId: string) => (query: Query) =>
    query.queryKey[0] === "custom-tests" &&
    query.queryKey[1] === "result" &&
    (query.state.data as CtResult | undefined)?.attempt?.test_id === testId;

/** After a build: the list and quota move, and a started attempt is handed to the runner. */
function afterCreate(qc: QueryClient, result: CtCreateResult) {
    if (isRefused(result)) {
        // A limit refusal carries fresh numbers; the bank's "left today" is stale.
        if (result.reason === "daily_limit" || result.reason === "saved_limit") void qc.invalidateQueries({ queryKey: ctKeys.bank() });
        // Switched off since the gate was read: every screen should say so.
        if (result.reason === "not_enabled") void qc.invalidateQueries({ queryKey: ctKeys.gate() });
        return;
    }
    if (result.attempt) seedStart(qc, result.attempt);
    void qc.invalidateQueries({ queryKey: ctKeys.list() });
    void qc.invalidateQueries({ queryKey: ctKeys.bank() });
}

/** Put a start payload where the runner looks first, so it opens without a second call. */
export function seedStart(qc: QueryClient, payload: CtStartPayload) {
    qc.setQueryData(ctKeys.start(payload.attempt.id), payload);
}

/** The payload create + start left for this attempt, if any (read once by the runner). */
export function takeSeededStart(qc: QueryClient, attemptId: string): CtStartPayload | null {
    const payload = qc.getQueryData<CtStartPayload>(ctKeys.start(attemptId)) ?? null;
    if (payload) qc.removeQueries({ queryKey: ctKeys.start(attemptId) });
    return payload;
}

export function useCtCreate() {
    const qc = useWiredClient();
    return useMutation({
        mutationFn: (input: CtCreateInput) => ctCreate(input),
        onSuccess: (result) => afterCreate(qc, result),
    });
}

export function useCtCreateFromAttempt() {
    const qc = useWiredClient();
    return useMutation({
        mutationFn: (input: {
            attemptId: string;
            which: CtMistakesWhich;
            name: string;
            mode: CtMode;
            clientToken: string;
            start: boolean;
        }) => ctCreateFromAttempt(input),
        onSuccess: (result) => afterCreate(qc, result),
    });
}

export function useCtUpdate() {
    const qc = useWiredClient();
    return useMutation({
        mutationFn: ({ testId, patch }: { testId: string; patch: CtTestPatch }) => ctUpdate(testId, patch),
        onSuccess: (result, { testId }) => {
            if (isRefused(result)) return;
            void qc.invalidateQueries({ queryKey: ctKeys.test(testId) });
            void qc.invalidateQueries({ queryKey: ctKeys.list() });
            // A result page names its test: a rename shows there too.
            void qc.invalidateQueries({ predicate: resultsOf(testId) });
        },
    });
}

function afterDelete(qc: QueryClient, testIds: string[]) {
    for (const id of testIds) {
        qc.removeQueries({ queryKey: ctKeys.test(id) });
        // Its sittings went with it (ON DELETE CASCADE).
        qc.removeQueries({ predicate: resultsOf(id) });
    }
    void qc.invalidateQueries({ queryKey: ctKeys.list() });
}

export function useCtDelete() {
    const qc = useWiredClient();
    return useMutation({
        mutationFn: (testId: string) => ctDelete(testId),
        onSuccess: (result, testId) => {
            if (isRefused(result)) return;
            afterDelete(qc, [testId]);
        },
    });
}

export function useCtDeleteMany() {
    const qc = useWiredClient();
    return useMutation({
        mutationFn: (testIds: string[]) => ctDeleteMany(testIds),
        onSuccess: (result, testIds) => {
            if (isRefused(result)) return;
            afterDelete(qc, testIds);
        },
    });
}

export function useCtShare() {
    const qc = useWiredClient();
    return useMutation({
        mutationFn: ({ testId, enable }: { testId: string; enable: boolean }) => ctShare(testId, enable),
        onSuccess: (result, { testId }) => {
            if (isRefused(result)) {
                if (result.reason === "not_enabled") void qc.invalidateQueries({ queryKey: ctKeys.gate() });
                return;
            }
            void qc.invalidateQueries({ queryKey: ctKeys.test(testId) });
            void qc.invalidateQueries({ queryKey: ctKeys.list() });
            // Stopping kills the old link; a landing cached for it is no longer true.
            void qc.invalidateQueries({ queryKey: ["custom-tests", "shared"] });
        },
    });
}

export function useCtAccept() {
    const qc = useWiredClient();
    return useMutation({
        mutationFn: (code: string) => ctAccept(code),
        onSuccess: (result, code) => {
            if (isRefused(result)) return;
            void qc.invalidateQueries({ queryKey: ctKeys.shared(code) });
            void qc.invalidateQueries({ queryKey: ctKeys.list() });
        },
    });
}
