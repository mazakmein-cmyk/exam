/**
 * types.ts — the contract between the browser and the custom-test functions.
 *
 * A custom test is the third exam type: built by the student from the question
 * bank, taken in a CBT-style runner, and scored as right / wrong / skipped with
 * no rank (docs/custom-tests-plan.md).
 *
 * Every shape here is exactly what a `custom_test_*` function in
 * supabase/migrations/20261204000000_custom_tests.sql takes or returns. The
 * keys are the database's own (snake_case) and are used as they arrive: there
 * is no mapping layer to drift. docs/custom-tests-contract.md states the rules
 * behind each function; where a document and this file disagree about a key,
 * this file wins and the document is wrong.
 *
 * Types only. No runtime code lives here, so anything may import it.
 */

import type { AskSettings } from "./ask/types";

export const CUSTOM_TESTS_MIGRATION = "20261204000000_custom_tests.sql";
/** The `app_settings` key. The row existing is how the client knows the feature is installed. */
export const CUSTOM_TESTS_SETTINGS_KEY = "custom_tests";

// ── Small vocabularies ───────────────────────────────────────────────────────

/** Exam: answers at the end. Practice: the right answer straight after each question. */
export type CtMode = "exam" | "practice";
/** One clock for the whole test, one per section (run in order, locked behind you), or none. */
export type CtTimingKind = "none" | "total" | "sections";
export type CtHistory = "any" | "unseen" | "wrong";
/** How a question is answered. Essay and subjective questions are not in the bank. */
export type CtAnswerFamily = "single" | "multi" | "numeric" | "text";
export type CtPaperType = "mock" | "pyq";
export type CtRole = "guest" | "student" | "creator";

/** Opaque jsonb the simulator already knows how to read (options, answers). */
export type CtJson = unknown;

// ── Settings and limits ──────────────────────────────────────────────────────

export type CtLimits = {
    max_questions: number;
    max_minutes: number;
    max_tests_per_day: number;
    max_saved: number;
};

/** The value of the `custom_tests` row in `app_settings`. A missing key means the default. */
export type CtSettings = Partial<CtLimits> & {
    enabled?: boolean;
    sharing?: boolean;
};

export const CT_DEFAULT_LIMITS: CtLimits = {
    max_questions: 100,
    max_minutes: 300,
    max_tests_per_day: 20,
    max_saved: 100,
};

/** New tests built today and how many are left. The day turns at Indian midnight. */
export type CtToday = { created: number; left: number };

/**
 * What the client knows before it has asked the database anything about tests:
 * `absent` = the migration is not pasted (show no entry point, anywhere),
 * `off`    = installed but switched off by the admin,
 * `on`     = live.
 */
export type CtGate = {
    state: "loading" | "absent" | "off" | "on";
    sharing: boolean;
    limits: CtLimits;
    /**
     * "Create custom test with AI": present only when the settings row has an
     * `ask` part (its SQL pasted), read by docs/custom-tests-ask.md 6.1. Never
     * remembered for the day: a gate rebuilt after a failed first read has none.
     */
    ask?: AskSettings;
};

// ── Refusals ─────────────────────────────────────────────────────────────────

/** An expected "no". Functions return these as values; they never raise them. */
export type CtRefusal =
    | "not_enabled"
    | "not_student"
    | "not_found"
    | "daily_limit"
    | "saved_limit"
    | "too_few"
    | "bad_request"
    | "time_up"
    | "submitted"
    | "sharing_off"
    | "not_practice"
    | "gone";

/** A saved test the student could delete to make room. */
export type CtDeleteCandidate = {
    id: string;
    name: string;
    attempts: number;
    /** Last activity on it; null when it was never taken. */
    last_at: string | null;
};

export type CtRefused = {
    ok: false;
    reason: CtRefusal;
    /** `too_few`: how many could be drawn in all, and per section as asked. */
    available?: number;
    per_section?: { name: string; available: number }[];
    /** `saved_limit`: up to five tests to offer for deletion. */
    candidates?: CtDeleteCandidate[];
    /** `daily_limit`, `saved_limit`: the limit that was hit. */
    limit?: number;
    /** `submitted`: the attempt that is already graded. */
    attempt_id?: string;
};

// ── Scope: what the student asked to practise ────────────────────────────────

export type CtScope = {
    /** Category keys as `custom_test_bank()` returns them. One exam group only. */
    categories: string[];
    language: string;
    /**
     * Syllabus node ids of level 2, 3 or 4; the server takes each with its
     * subtree. Null or empty = no narrowing, the only case that includes
     * questions with no topic yet.
     */
    nodes: string[] | null;
    paper_types: CtPaperType[] | null;
    /** A year list leaves out papers that have no year. */
    years: number[] | null;
    /** Exam ids. */
    papers: string[] | null;
    answer_types: CtAnswerFamily[] | null;
    history: CtHistory;
};

// ── custom_test_bank() ───────────────────────────────────────────────────────

export type CtBankLanguage = { code: string; questions: number; papers: number };

export type CtBankCategory = {
    key: string;
    name: string;
    /** In its largest language (`languages[0]`). */
    questions: number;
    papers: number;
    /** Largest first. */
    languages: CtBankLanguage[];
    /** The real exam's pace, from its papers' own durations. Null when none is timed. */
    seconds_per_question: number | null;
};

export type CtBankGroup = {
    /** Null for the stand-in "Others" group on a database that has no such row. */
    id: string | null;
    name: string;
    slug: string;
    sort_order: number;
    categories: CtBankCategory[];
};

export type CtBank = {
    ok: true;
    enabled: boolean;
    sharing: boolean;
    role: CtRole;
    limits: CtLimits;
    /** Null for guests and creators. */
    today: CtToday | null;
    /** Only groups and categories that have questions, in the admin's order. */
    groups: CtBankGroup[];
};

// ── custom_test_tree(p_scope) ────────────────────────────────────────────────

export type CtTreeNode = {
    id: string;
    /** Null on a subject (level 2). */
    parent: string | null;
    level: 2 | 3 | 4;
    name: string;
    /** `syllabus_nodes.norm_key`: the same name under two categories has the same key. */
    key: string;
    /** The category key this node belongs to. */
    category: string;
    /** Questions under it for the scope's filters — the ticked nodes are ignored. */
    n: number;
};

export type CtFacetValue<V> = { v: V; n: number };
export type CtFacetPaper = { id: string; name: string; year: number | null; type: CtPaperType; n: number };

/** Each facet's counts ignore its own selection and the ticked nodes. */
export type CtFacets = {
    paper_types: CtFacetValue<CtPaperType>[];
    /** `v` null = papers with no year on them. */
    years: CtFacetValue<number | null>[];
    answer_types: CtFacetValue<CtAnswerFamily>[];
    /** At most 200, largest first. */
    papers: CtFacetPaper[];
    history: { unseen: number; wrong: number };
};

export type CtTree = {
    ok: true;
    /** Everything the filters allow, ticked nodes ignored, untagged included. */
    total: number;
    /** Of `total`, the questions that sit under no approved subject. */
    untagged: number;
    /** Approved nodes with `n > 0`, ancestors included. */
    nodes: CtTreeNode[];
    facets: CtFacets;
};

// ── A question, as a student may see it ──────────────────────────────────────

export type CtQuestionTopic = { subject: string | null; chapter: string | null; topic: string | null };

export type CtQuestionSource = {
    exam_id: string;
    name: string;
    type: CtPaperType;
    year: number | null;
    /** The question's number in its own paper. */
    number: number | null;
};

/** Never carries `correct_answer` or `answer_hint`. */
export type CtQuestion = {
    id: string;
    text: string | null;
    options: CtJson;
    answer_type: string | null;
    family: CtAnswerFamily;
    image_url: string | null;
    image_urls: string[] | null;
    option_image_urls: CtJson;
    /** Its level-4 topic when that topic is approved, else null. Not key material. */
    node_id: string | null;
    /** The approved part of its path; null when it has no approved subject. */
    topic: CtQuestionTopic | null;
    source: CtQuestionSource;
};

// ── custom_test_questions(p_scope, p_page, p_page_size, p_ids) ───────────────

export type CtQuestionPage = {
    ok: true;
    total: number;
    page: number;
    page_size: number;
    pages: number;
    /** True past row 2,000: the list stops, the draw still uses everything. */
    capped: boolean;
    questions: CtQuestion[];
    /** With `p_ids`: the ids that are no longer in the bank. */
    gone: string[];
};

// ── ct_had_before(p_ids) ─────────────────────────────────────────────────────

/** The file that adds `ct_had_before`, pasted after CUSTOM_TESTS_MIGRATION. The app works without it. */
export const CUSTOM_TESTS_HAD_BEFORE_MIGRATION = "20261209000000_custom_tests_had_before.sql";

/**
 * Of the ids asked about: the ones the student has answered before, and the
 * ones whose latest verdict was wrong — the judgement "Not seen before" and
 * "Got wrong before" make. An id in neither list has not been answered.
 */
export type CtHadBefore = {
    ok: true;
    seen: string[];
    wrong: string[];
};

// ── Building ─────────────────────────────────────────────────────────────────

export type CtTiming = { kind: "none" } | { kind: "total"; seconds: number } | { kind: "sections" };

/** A section as the student asked for it. */
export type CtSectionRecipe = {
    name: string;
    /** Null = the whole scope. With several sections each names its own nodes. */
    nodes: string[] | null;
    count: number;
    /** Its own clock; required on every section when timing is `sections`. */
    seconds: number | null;
};

/** What was asked for, kept so "New questions, same recipe" can ask again. Never the pins. */
export type CtRecipe = {
    scope: CtScope;
    sections: CtSectionRecipe[];
    timing: CtTiming;
    mode: CtMode;
    removed: string[];
    /** "quick10", "subject:<key>" or null. */
    quick: string | null;
    from_test: string | null;
    from_attempt: string | null;
};

/** `p_test` of `custom_test_create`. */
export type CtCreateInput = {
    name: string;
    /** True while the student has not typed a name: the server may suffix " · 2". */
    name_auto: boolean;
    scope: CtScope;
    mode: CtMode;
    timing: CtTiming;
    /** 1..8. */
    sections: CtSectionRecipe[];
    pinned: string[];
    removed: string[];
    /** Avoided unless they are needed to reach the count (≤ 100). */
    prefer_not: string[];
    /** A retry with the same token returns the first result instead of building twice. */
    client_token: string;
    /** False: refuse `too_few` before anything is inserted. */
    allow_short: boolean;
    /** True: also start it and return the payload as `attempt`. */
    start: boolean;
    quick?: string | null;
    from_test?: string | null;
};

export type CtCreated = {
    ok: true;
    id: string;
    question_count: number;
    sections: { name: string; count: number }[];
    /** Sections that came up short (only with `allow_short`). */
    short: { name: string; wanted: number; got: number }[];
    /** With `start`. */
    attempt?: CtStartPayload;
};

export type CtCreateResult = CtCreated | CtRefused;

// ── Saved tests ──────────────────────────────────────────────────────────────

export type CtTestSection = { name: string; count: number; seconds: number | null };

export type CtLastResult = {
    attempt_id: string;
    correct: number;
    wrong: number;
    skipped: number;
    total: number;
    unavailable: number;
    submitted_at: string;
};

export type CtActiveAttempt = {
    attempt_id: string;
    answered: number;
    total: number;
    deadline_at: string | null;
    section_index: number;
    section_deadline_at: string | null;
};

export type CtTestSummary = {
    id: string;
    name: string;
    name_auto: boolean;
    mode: CtMode;
    timing: CtTimingKind;
    total_seconds: number | null;
    question_count: number;
    sections: CtTestSection[];
    /** Display names. */
    categories: string[];
    group_name: string | null;
    language: string;
    created_at: string;
    /** Last activity: built, renamed, started or submitted. */
    updated_at: string;
    share_code: string | null;
    /** Set on a copy made from someone's link. */
    shared_by: string | null;
    from_attempt: string | null;
    /** Sittings begun. */
    attempts: number;
    /** Questions that have left the bank. Null when not computed (older tests in the list). */
    missing: number | null;
    last: CtLastResult | null;
    active: CtActiveAttempt | null;
};

export type CtList = {
    ok: true;
    tests: CtTestSummary[];
    count: number;
    today: CtToday;
    limits: CtLimits;
    sharing: boolean;
    /** The server's clock when the list was read: a Resume countdown is a deadline minus this. */
    server_now: string;
};

export type CtAttemptRow = {
    id: string;
    attempt_no: number;
    mode: CtMode;
    started_at: string;
    submitted_at: string | null;
    correct: number | null;
    wrong: number | null;
    skipped: number | null;
    total: number | null;
    time_spent_seconds: number | null;
};

export type CtTestDetail = CtTestSummary & {
    ok: true;
    recipe: CtRecipe;
    /** Per section, how many of its questions are still in the bank. */
    available_by_section: number[];
    /** Per section, its question ids (for "avoid these next time"). */
    section_question_ids: string[][];
    /** What is in it by topic, largest first. */
    contents: { name: string; n: number }[];
    /** Newest first. */
    attempt_list: CtAttemptRow[];
    sharing: boolean;
    /** The server's clock when the test was read: a Resume countdown is a deadline minus this. */
    server_now: string;
};

/** `p_patch` of `custom_test_update`. */
export type CtTestPatch = {
    name?: string;
    mode?: CtMode;
    timing?: { kind: CtTimingKind; seconds?: number; section_seconds?: number[] };
};

// ── Taking ───────────────────────────────────────────────────────────────────

/**
 * One answer. The browser sends `a`, `t`, `m`, `v`; the server alone writes
 * `k` and `x`, and adds `c` when it hands a checked answer back.
 */
export type CtAnswer = {
    /** The selected answer, in the shape the mock simulator stores. */
    a?: CtJson;
    /** Seconds spent on the question. */
    t?: number;
    /** Marked for review. */
    m?: boolean;
    /** Visited. */
    v?: boolean;
    /** Verdict: true right, false wrong, null skipped. */
    k?: boolean | null;
    /** Checked and locked (practice mode). */
    x?: boolean;
    /** The correct answer — only on an answer already checked, or in a result. */
    c?: CtJson;
};

export type CtAnswers = Record<string, CtAnswer>;

/** The server's clock. Remaining time is always a deadline minus `server_now`. */
export type CtClock = {
    server_now: string;
    /** Timing `total`. */
    deadline_at: string | null;
    section_index: number;
    /** Timing `sections`: when the current section ends. */
    section_deadline_at: string | null;
};

export type CtAttemptState = CtClock & {
    id: string;
    test_id: string;
    attempt_no: number;
    mode: CtMode;
    timing: CtTimingKind;
    total_seconds: number | null;
    section_seconds: number[] | null;
    started_at: string;
    submitted_at: string | null;
};

export type CtRunSection = {
    name: string;
    seconds: number | null;
    /** Only the questions still in the bank, in this attempt's order. */
    questions: CtQuestion[];
};

export type CtStartPayload = {
    ok: true;
    /** True when this attempt's clock ran out while the student was away: it has been graded. */
    expired: boolean;
    attempt: CtAttemptState;
    test: { id: string; name: string; question_count: number };
    sections: CtRunSection[];
    answers: CtAnswers;
    /** Questions of the test that have left the bank and will not be asked. */
    missing: number;
};

export type CtStartResult = CtStartPayload | CtRefused;

export type CtSaved = { ok: true } & CtClock;
export type CtSaveResult = CtSaved | CtRefused;

export type CtChecked = {
    ok: true;
    correct: boolean;
    correct_answer: CtJson;
    /**
     * The answer the server graded (a typed one with its ends trimmed). A
     * repeat check returns the first verdict and ignores the new answer, so
     * this can differ from what was sent; the screen shows this one beside
     * the verdict.
     */
    answer: CtJson;
};
export type CtCheckResult = CtChecked | CtRefused;

export type CtResultSummary = {
    correct: number;
    wrong: number;
    skipped: number;
    /** Questions asked (those still in the bank at submit). */
    total: number;
    /** Questions of the test that had left the bank and were not asked. */
    unavailable: number;
    time_spent_seconds: number;
};

export type CtSubmitted = { ok: true; attempt_id: string; result: CtResultSummary };
export type CtSubmitResult = CtSubmitted | CtRefused;

// ── custom_test_result(p_attempt_id) ─────────────────────────────────────────

export type CtBreakdownRow = { name: string; correct: number; wrong: number; skipped: number; total: number };

export type CtTopicRow = CtQuestionTopic & { correct: number; wrong: number; skipped: number; total: number };

export type CtVerdict = "right" | "wrong" | "skipped";

export type CtReviewQuestion = {
    id: string;
    section_index: number;
    /** 1-based position in the test as it was asked. */
    number: number;
    /** False when its paper has since been unpublished or deleted: no content, no key. */
    available: boolean;
    question: CtQuestion | null;
    correct_answer: CtJson | null;
    answer: CtAnswer | null;
    verdict: CtVerdict;
};

export type CtResult = {
    ok: true;
    attempt: {
        id: string;
        test_id: string;
        attempt_no: number;
        mode: CtMode;
        timing: CtTimingKind;
        total_seconds: number | null;
        /** Timing `sections`: this sitting's own section clocks (the test's may have changed since). */
        section_seconds: number[] | null;
        started_at: string;
        submitted_at: string;
        /** "clock" when the time ran out while the student was away. */
        filed_by: "student" | "clock";
    };
    /** Null if the test was deleted. */
    test: CtTestSummary | null;
    result: CtResultSummary;
    /** Empty for a test of one section. */
    sections: CtBreakdownRow[];
    topics: CtTopicRow[];
    questions: CtReviewQuestion[];
    sharing: boolean;
};

// ── Sharing ──────────────────────────────────────────────────────────────────

export type CtShareResult = { ok: true; share_code: string | null } | CtRefused;

/** What a share link shows. Never a question. */
export type CtShared = {
    ok: true;
    /** False for an unknown or stopped link, or when sharing is switched off. */
    alive: boolean;
    /** False when the whole feature is switched off (then `sharing` is false too). */
    enabled: boolean;
    /** False when sharing, or the whole feature, is switched off. */
    sharing: boolean;
    is_owner: boolean;
    /** The caller's own copy, if they already took the link. */
    mine: string | null;
    name: string | null;
    group_name: string | null;
    categories: string[];
    language: string | null;
    question_count: number;
    mode: CtMode | null;
    timing: CtTimingKind | null;
    total_seconds: number | null;
    sections: { name: string; count: number }[];
    /** The sharer's first name. */
    shared_by: string | null;
};

export type CtAcceptResult = { ok: true; id: string } | CtRefused;

// ── Admin ────────────────────────────────────────────────────────────────────

export type CtAdminStats = {
    ok: true;
    tests: number;
    attempts: number;
    submitted: number;
    students: number;
    shared: number;
    last7: { tests: number; attempts: number; students: number };
};
