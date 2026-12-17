/**
 * ask/types.ts — the shared shapes and constants of "Create custom test with
 * AI" (code name "ask"). docs/custom-tests-ask.md is the build contract; this
 * file is its machine-readable half. Where the two disagree about a key, a
 * code or a number, this file wins and the document is wrong.
 *
 * The edge function (supabase/functions/custom-test-ask/) cannot import from
 * src/, so it carries copies of the enums, the outline line pattern, the
 * personal-details patterns, the sizes and the reply codes. The parity test
 * (ct-ask-function) bundles both copies and compares them: change one, change
 * both. The SQL (20261210000000_custom_tests_ask.sql) carries its own copy of
 * the tally keys and the setting ranges; ct-ask-sql compares those.
 *
 * Types and constants only. No logic. Shared RegExp objects carry no `g` flag
 * (a global RegExp keeps state between calls); to scan, build
 * `new RegExp(P.source, P.flags + "g")`.
 */
// The shared patterns are compared character for character with the edge
// function's copies (the parity test), so they keep their escapes as written.
/* eslint-disable no-useless-escape, no-regex-spaces, no-control-regex */
import type { CtAnswerFamily, CtBank, CtMode, CtPaperType, CtTree } from "../types";
import type { CtDraft, CtDraftFilters } from "../draft";
import type { CtRow } from "../tree";

// ── 1. Names ─────────────────────────────────────────────────────────────────

export const ASK_MIGRATION = "20261210000000_custom_tests_ask.sql";
export const ASK_FUNCTION = "custom-test-ask";
/** Rides on every reply of the function, also its 400s, 401s and 502s. */
export const ASK_VERSION_HEADER = "x-custom-test-ask-version";
/** The function's build. The function holds a copy; the admin Check compares the two. */
export const ASK_FUNCTION_VERSION = "2026-12-10.ask-1";
/** `recipe.quick` of a test begun from the window: without and with Gemini's help. */
export const ASK_QUICK = "ask";
export const ASK_QUICK_AI = "ask-ai";

// ── 2. The spec: the state of one conversation, and a change to it ──────────

/** One row of the exam's tree (tree.ts CtRow), named as the student saw it. */
export type AskRowRef = { mkey: CtRow["mkey"]; name: string };

/** The settled exam: one category of the bank, in its default language. */
export type AskExamRef = { category: string; name: string; language: string };

/** "student": typed or tapped — never replaced by a default. "default": filled by a rule-1 default. */
export type AskBy = "student" | "default";

/** "all" + no rows = Everything (the whole exam). "except" is used with "all" only. */
export type AskTopics = { all: boolean; rows: AskRowRef[]; except: AskRowRef[] };

/** Per-subject numbers: "10 maths 10 reasoning". */
export type AskSplitPart = { row: AskRowRef; questions: number };

/** A count, or "all questions" kept as a setting (counted again when the topics change). */
export type AskCount = { kind: "number"; n: number; by: AskBy } | { kind: "all"; by: AskBy };

export const ASK_TIME_KINDS = ["total_minutes", "seconds_per_question", "none", "suggested"] as const;
export type AskTimeKind = (typeof ASK_TIME_KINDS)[number];

/** total_minutes: minutes for the whole test. seconds_per_question: worked out again for each new number. */
export type AskTime =
    | { kind: "total_minutes" | "seconds_per_question"; value: number; by: AskBy }
    | { kind: "none" | "suggested"; value: null; by: AskBy };

export const ASK_HISTORY = ["wrong", "unseen"] as const;
export type AskHistory = (typeof ASK_HISTORY)[number];
export const ASK_ANSWER_TYPES = ["mcq", "numeric"] as const;
export type AskAnswerType = (typeof ASK_ANSWER_TYPES)[number];
/** How the answer type becomes the builder's filter (draft.ts answer_types). */
export const ASK_ANSWER_FAMILIES: Record<AskAnswerType, CtAnswerFamily[]> = {
    mcq: ["single", "multi"],
    numeric: ["numeric"],
};

/** What is known so far. Null / empty = not given yet. */
export type AskSpec = {
    exam: AskExamRef | null;
    topics: AskTopics | null;
    split: AskSplitPart[];
    per_pick: number | null;
    questions: AskCount | null;
    time: AskTime | null;
    /** Null = not said: Exam on hand-off ("Exam mode — change it below"). */
    mode: CtMode | null;
    history: AskHistory | null;
    paper_type: CtPaperType | null;
    years: number[];
    answer_type: AskAnswerType | null;
};

export const ASK_TOPIC_CHANGES = ["replace", "add", "remove"] as const;
export type AskTopicChange = (typeof ASK_TOPIC_CHANGES)[number];

export type AskTopicsChange = { change: AskTopicChange; all: boolean; rows: AskRowRef[]; except: AskRowRef[] };
/**
 * `by` says who set it, so a default never replaces what the student typed or
 * tapped. "delta": "5 aur badha do" +5 / "5 kam" −5 (signed `n`, always typed)
 * — spec.ts does the sum and stores the result with `by: "student"`.
 */
export type AskCountChange =
    | { kind: "number"; n: number; by: AskBy }
    | { kind: "all"; by: AskBy }
    | { kind: "delta"; n: number };
export type AskTimeChange =
    | { kind: "total_minutes" | "seconds_per_question"; value: number; by: AskBy }
    | { kind: "none" | "suggested"; by: AskBy };

/**
 * A change to the spec, from either reader, a tap or a default. An absent key
 * changes nothing. Only the keys typed `| null` can be cleared with `null`;
 * `[]` clears `split` and `years`. Clearing is written only by the phone and
 * taps; the reply reader never does, because the form's null means "no change".
 */
export type AskChange = {
    exam?: AskExamRef;
    topics?: AskTopicsChange;
    split?: AskSplitPart[];
    per_pick?: number | null;
    questions?: AskCountChange;
    time?: AskTimeChange;
    mode?: CtMode | null;
    history?: AskHistory | null;
    paper_type?: CtPaperType | null;
    years?: number[];
    answer_type?: AskAnswerType | null;
};

// ── 3. The outline ───────────────────────────────────────────────────────────

/**
 * The two limits are set so that a full syllabus goes out with its topics:
 * measured over the 21 seeded syllabuses (src/data/syllabusSeed), SSC MTS is
 * 520 lines / 16,748 bytes and JEE Main 512 lines / 18,171 bytes at topics
 * depth, and the largest that fits here is about 650 lines / 20.4 KB. A larger
 * exam goes out as subjects and chapters (contract 3; section 13, decision 30).
 */
export const ASK_OUTLINE_MAX_LINES = 700;
/** UTF-8 bytes of the lines joined with "\n". */
export const ASK_OUTLINE_MAX_BYTES = 24 * 1024;
export const ASK_OUTLINE_NAME_MAX = 120;
export const ASK_SHORT_FORMS_MAX = 8;
/** Two spaces per level below a subject: subject 0, chapter 2, topic 4. */
export const ASK_OUTLINE_INDENT = "  ";

/**
 * One outline line: number, two spaces, indent, name, optional short forms.
 *   "17      Percentage"  (topic)   "3  Numerical and Mathematical Ability [quant, maths]"
 * Groups: 1 line number, 2 indent, 3 name, 4 the short-form list without brackets.
 */
export const ASK_OUTLINE_LINE =
    /^([1-9][0-9]{0,2})  ((?:  ){0,2})([^\s\[\]\x00-\x1F\x7F](?:[^\[\]\x00-\x1F\x7F]{0,118}[^\s\[\]\x00-\x1F\x7F])?)(?: \[([a-z0-9]{1,12}(?: [a-z0-9]{1,12}){0,2}(?:, [a-z0-9]{1,12}(?: [a-z0-9]{1,12}){0,2}){0,7})\])?$/;

/** Which levels an outline holds. "topics" = all; smaller only when the exam is too large. */
export const ASK_OUTLINE_DEPTHS = ["topics", "chapters", "subjects"] as const;
export type AskOutlineDepth = (typeof ASK_OUTLINE_DEPTHS)[number];

/** What the phone keeps of an outline it sent: line n is rows[n - 1]. Replies are read against this, never a newer one. */
export type AskOutlineSent = {
    category: string;
    depth: AskOutlineDepth;
    lines: string[];
    rows: AskRowRef[];
};

// ── 4. The edge function custom-test-ask ─────────────────────────────────────

export const ASK_MESSAGE_MAX = 300;
/** Room for the largest outline as JSON (its bytes plus three a line), the exam names, what is known and the message. */
export const ASK_BODY_MAX_BYTES = 36 * 1024;
/** The phone sends at most this many exam names: the settled exam first, then the bank's order. */
export const ASK_EXAMS_MAX = 50;
export const ASK_EXAM_NAME_MAX = 80;
export const ASK_KNOWN_NAMES_MAX = 200;

/** `known`: what is settled, by row NAME (the outline sent may not hold every chosen row). */
export type AskKnown = {
    everything: boolean;
    topics: string[];
    except: string[];
    questions: number | "all" | null;
    time: { kind: AskTimeKind; value: number | null } | null;
    mode: CtMode | null;
    history: AskHistory | null;
    paper_type: CtPaperType | null;
    years: number[];
    answer_type: AskAnswerType | null;
};

/** The POST body of a student's message (plan 12.1). */
export type AskRequest = {
    /** The phone's day, YYYY-MM-DD (format.ts localDay). */
    today: string;
    /** The settled exam's name; one of `exams`. */
    exam: string;
    exams: string[];
    outline: string[];
    known: AskKnown;
    asked: AskQuestionId | null;
    /** The tidied text, at most ASK_MESSAGE_MAX characters (code points). */
    message: string;
};

/** The admin's Check. */
export type AskCheckRequest = { check: true };

export const ASK_REPLY_STATUS = {
    signed_out: 401,
    bad_request: 400,
    off: 403,
    test_limit: 403,
    daily_limit: 429,
    site_limit: 429,
    ai_busy: 502,
    ai_failed: 502,
} as const;
export type AskReplyCode = keyof typeof ASK_REPLY_STATUS;
/** Failures that come after ct_ask_begin passed: they carry `left` and `stop`. */
export const ASK_COUNTED_CODES = ["ai_busy", "ai_failed"] as const;

export const ASK_STOPS = ["daily_limit", "site_limit"] as const;
export type AskStop = (typeof ASK_STOPS)[number];

export type AskReplyOk = { ok: true; parse: AskForm; left: number; stop: AskStop | null };
export type AskReplyFail = { ok: false; code: AskReplyCode; left?: number; stop?: AskStop | null };
export type AskReply = AskReplyOk | AskReplyFail;

export const ASK_REQUEST_FORMS = ["responseFormat", "responseJsonSchema"] as const;
export type AskRequestForm = (typeof ASK_REQUEST_FORMS)[number];

/** Key slots: the window's own key, then the four shared ones (ai-pdf-import/gemini.ts names). */
export const ASK_KEY_SLOTS = ["own", "primary", "fallback", "fallback2", "fallback3"] as const;
export type AskKeySlot = (typeof ASK_KEY_SLOTS)[number];
export const ASK_KEY_SECRETS: Record<AskKeySlot, string> = {
    own: "CT_ASK_API_KEY",
    primary: "GEMINI_API_KEY",
    fallback: "GEMINI_API_KEY_FALLBACK",
    fallback2: "GEMINI_API_KEY_FALLBACK2",
    fallback3: "GEMINI_API_KEY_FALLBACK3",
};
export const ASK_MODEL_SECRET = "CT_ASK_MODEL";

export type AskCheckKey = {
    slot: AskKeySlot;
    present: boolean;
    answered: boolean;
    /** Google's HTTP status; null when absent or no answer (network). */
    status: number | null;
    /** Google's `modelVersion`; null when it did not answer. */
    model_version: string | null;
};
export type AskCheckReply = {
    version: string;
    model: string;
    model_ignored: boolean;
    form: AskRequestForm;
    keys: AskCheckKey[];
};

export const ASK_DEFAULT_MODEL = "gemini-3.5-flash-lite";
/** CT_ASK_MODEL is used only when it matches; any other value is ignored (and Check says so). */
export const ASK_MODEL_PATTERN = /^gemini-3[a-z0-9.\-]*$/;
export const ASK_MAX_OUTPUT_TOKENS = 1024;
export const ASK_THINKING_LEVEL = "minimal";

/** The function's whole time budget, from the request's arrival. */
export const ASK_BUDGET_MS = 8000;
/** The next key is tried only while this much of the budget is left. */
export const ASK_NEXT_KEY_MIN_MS = 2500;
/** The phone gives up this long after sending: the budget plus four seconds. */
export const ASK_PHONE_WAIT_MS = ASK_BUDGET_MS + 4000;
/** "Still reading. This can take a few seconds." after this long. */
export const ASK_STILL_READING_MS = 3000;
/** Resting keys. A 429's own retry time is clamped to [MIN, MAX]; none given = DEFAULT. */
export const ASK_REST_429_DEFAULT_MS = 2 * 60 * 1000;
export const ASK_REST_429_MIN_MS = 60 * 1000;
export const ASK_REST_429_MAX_MS = 15 * 60 * 1000;
export const ASK_REST_REFUSED_MS = 30 * 60 * 1000;
export const ASK_REST_MISSING_MS = 10 * 60 * 1000;
/** The admin card's Check button rests this long after a press. */
export const ASK_CHECK_REST_MS = 30 * 1000;

// ── 5. The form Gemini fills (plan 12.2) ─────────────────────────────────────

export const ASK_INTENTS = ["build", "off_topic", "stress", "distress", "unclear"] as const;
export type AskIntent = (typeof ASK_INTENTS)[number];

export const ASK_UNSUPPORTED = [
    "difficulty",
    "negative_marking",
    "marks",
    "explanations",
    "new_questions",
    "full_paper",
    "other_language",
    "repeat_last",
    "other",
] as const;
export type AskUnsupported = (typeof ASK_UNSUPPORTED)[number];
/** The kinds the phone can name ("other" only comes from AI reading). */
export type AskPhoneUnsupported = Exclude<AskUnsupported, "other">;

export const ASK_PICKS_MAX = 40;
export const ASK_NOT_FOUND_MAX = 5;
export const ASK_YEARS_MAX = 5;
export const ASK_YEAR_MIN = 1990;
export const ASK_YEAR_MAX = 2100;
export const ASK_CHOOSE_MIN = 2;
export const ASK_CHOOSE_MAX = 4;
/** Wide schema bounds: clamps to the admin's limits happen in code, and are said. */
export const ASK_FORM_COUNT_MAX = 1000;
export const ASK_FORM_TIME_MAX = 100000;

export type AskFormPick = { line: number; name: string };

/** As Gemini returns it. A missing field, null and [] all mean "nothing said". */
export type AskForm = {
    intent: AskIntent;
    /** One of the request's `exams`, or "other". */
    exam?: string | null;
    topics?: {
        change?: AskTopicChange | null;
        all?: boolean | null;
        lines?: AskFormPick[] | null;
        except?: AskFormPick[] | null;
    } | null;
    split?: (AskFormPick & { questions: number })[] | null;
    per_pick?: number | null;
    questions?: number | null;
    all_questions?: boolean | null;
    time?: { kind?: AskTimeKind | null; value?: number | null } | null;
    mode?: CtMode | null;
    history?: AskHistory | null;
    paper_type?: CtPaperType | null;
    years?: number[] | null;
    answer_type?: AskAnswerType | null;
    unsupported?: AskUnsupported[] | null;
    not_found?: string[] | null;
    choose?: { phrase: string; lines: AskFormPick[] } | null;
};

// ── 6. SQL shapes ────────────────────────────────────────────────────────────

export const ASK_SWITCHES = ["off", "testers", "on"] as const;
export type AskSwitch = (typeof ASK_SWITCHES)[number];

/** The `ask` part of the `custom_tests` row of `app_settings`. */
export type AskSettings = { mode: AskSwitch; per_student: number; per_day: number };
export const ASK_DEFAULT_SETTINGS: AskSettings = { mode: "off", per_student: 20, per_day: 500 };
/** Inclusive. A value outside, or not an integral JSON number, reads as its default. 0 lets nothing through. */
export const ASK_LIMIT_RANGES: Record<"per_student" | "per_day", [number, number]> = {
    per_student: [0, 100],
    per_day: [0, 5000],
};

export type AskStatus = { ok: true; mode: AskSwitch; on_for_me: boolean; left: number; stop: AskStop | null };

export const ASK_BEGIN_REFUSALS = ["off", "not_tester", "daily_limit", "site_limit", "test_limit"] as const;
export type AskBeginRefusal = (typeof ASK_BEGIN_REFUSALS)[number];
export type AskBeginResult =
    | { ok: true; day: string; left: number; stop: AskStop | null }
    | { ok: false; reason: AskBeginRefusal };

export const ASK_NOTE_REFUSALS = ["off", "not_tester", "note_limit"] as const;
export type AskNoteRefusal = (typeof ASK_NOTE_REFUSALS)[number];
export type AskNoteResult = { ok: true; counted: number } | { ok: false; reason: AskNoteRefusal };
export const ASK_NOTE_KEYS_MAX = 12;
export const ASK_NOTE_CALLS_MAX = 10;
export const ASK_FINISH_KEYS_MAX = 32;
export const ASK_USAGE_KEEP_DAYS = 7;

export const ASK_FAIL_CLASSES = [
    "google_refused",
    "google_error",
    "key_refused",
    "needs_verifying",
    "model_missing",
    "too_slow",
    "bad_reply",
    "blocked",
    "other",
] as const;
export type AskFailClass = (typeof ASK_FAIL_CLASSES)[number];

/** The fixed list of well-known exams (plan 10.4). Ids are tally-key material: never add text a student typed. */
export const ASK_KNOWN_EXAMS = [
    "neet",
    "jee_main",
    "jee_advanced",
    "bitsat",
    "cuet",
    "nda",
    "ssc_mts",
    "ssc_cgl",
    "ssc_chsl",
    "ssc_gd",
    "ssc_cpo",
    "upsc",
    "state_psc",
    "bank",
    "railway",
    "cat",
    "xat",
    "gate",
    "ctet",
] as const;
export type AskKnownExamId = (typeof ASK_KNOWN_EXAMS)[number];
/** The name in "MockSetu has no {name} questions yet." */
export const ASK_KNOWN_EXAM_NAMES: Record<AskKnownExamId, string> = {
    neet: "NEET",
    jee_main: "JEE Main",
    jee_advanced: "JEE Advanced",
    bitsat: "BITSAT",
    cuet: "CUET",
    nda: "NDA",
    ssc_mts: "SSC MTS",
    ssc_cgl: "SSC CGL",
    ssc_chsl: "SSC CHSL",
    ssc_gd: "SSC GD",
    ssc_cpo: "SSC CPO",
    upsc: "UPSC",
    state_psc: "state PSC",
    bank: "bank exam",
    railway: "railway exam",
    cat: "CAT",
    xat: "XAT",
    gate: "GATE",
    ctet: "CTET",
};

/** Keys the function may write (ct_ask__finish). `calls` is raised by ct_ask_begin alone. */
export const ASK_TALLY_FUNCTION_KEYS = [
    "calls",
    "ok",
    "unclear",
    "not_found",
    "which_one",
    "off_topic",
    "stress",
    "distress",
    "repair",
    "drop",
    "fail:google_refused",
    "fail:google_error",
    "fail:key_refused",
    "fail:needs_verifying",
    "fail:model_missing",
    "fail:too_slow",
    "fail:bad_reply",
    "fail:blocked",
    "fail:other",
    "slot:own:good",
    "slot:own:refused",
    "slot:primary:good",
    "slot:primary:refused",
    "slot:fallback:good",
    "slot:fallback:refused",
    "slot:fallback2:good",
    "slot:fallback2:refused",
    "slot:fallback3:good",
    "slot:fallback3:refused",
    "own_key_unusable",
    "refused:off",
    "refused:not_tester",
    "refused:daily_limit",
    "refused:site_limit",
    "refused:test_limit",
    "unsupported:difficulty",
    "unsupported:negative_marking",
    "unsupported:marks",
    "unsupported:explanations",
    "unsupported:new_questions",
    "unsupported:full_paper",
    "unsupported:other_language",
    "unsupported:repeat_last",
    "unsupported:other",
    "exam_missing:neet",
    "exam_missing:jee_main",
    "exam_missing:jee_advanced",
    "exam_missing:bitsat",
    "exam_missing:cuet",
    "exam_missing:nda",
    "exam_missing:ssc_mts",
    "exam_missing:ssc_cgl",
    "exam_missing:ssc_chsl",
    "exam_missing:ssc_gd",
    "exam_missing:ssc_cpo",
    "exam_missing:upsc",
    "exam_missing:state_psc",
    "exam_missing:bank",
    "exam_missing:railway",
    "exam_missing:cat",
    "exam_missing:xat",
    "exam_missing:gate",
    "exam_missing:ctet",
    "exam_missing:other",
    "tokens_in",
    "tokens_out",
    "speed:under_1s",
    "speed:1_to_2_5s",
    "speed:2_5_to_6s",
    "speed:over_6s",
] as const;
export type AskFunctionKey = (typeof ASK_TALLY_FUNCTION_KEYS)[number];

/** Keys ct_ask__finish derives itself (from p_ms, p_tokens_in, p_tokens_out) and drops from p_keys, with `calls`. */
export const ASK_TALLY_DERIVED_KEYS = [
    "calls",
    "tokens_in",
    "tokens_out",
    "speed:under_1s",
    "speed:1_to_2_5s",
    "speed:2_5_to_6s",
    "speed:over_6s",
] as const;

/** Speed buckets: ms < 1000, < 2500, < 6000, the rest. */
export const ASK_SPEED_BOUNDS_MS = [1000, 2500, 6000] as const;

/** Keys the phone may send (ct_ask_note). */
export const ASK_TALLY_PHONE_KEYS = [
    "phone:phone_only",
    "phone:not_understood",
    "phone:off_topic",
    "phone:personal",
    "phone:stress",
    "phone:distress",
    "phone:unsupported:difficulty",
    "phone:unsupported:negative_marking",
    "phone:unsupported:marks",
    "phone:unsupported:explanations",
    "phone:unsupported:new_questions",
    "phone:unsupported:full_paper",
    "phone:unsupported:other_language",
    "phone:unsupported:repeat_last",
    "phone:exam_missing:neet",
    "phone:exam_missing:jee_main",
    "phone:exam_missing:jee_advanced",
    "phone:exam_missing:bitsat",
    "phone:exam_missing:cuet",
    "phone:exam_missing:nda",
    "phone:exam_missing:ssc_mts",
    "phone:exam_missing:ssc_cgl",
    "phone:exam_missing:ssc_chsl",
    "phone:exam_missing:ssc_gd",
    "phone:exam_missing:ssc_cpo",
    "phone:exam_missing:upsc",
    "phone:exam_missing:state_psc",
    "phone:exam_missing:bank",
    "phone:exam_missing:railway",
    "phone:exam_missing:cat",
    "phone:exam_missing:xat",
    "phone:exam_missing:gate",
    "phone:exam_missing:ctet",
    "phone:held_back",
    "phone:handoff",
] as const;
export type AskPhoneKey = (typeof ASK_TALLY_PHONE_KEYS)[number];
export type AskTallyKey = AskFunctionKey | AskPhoneKey;
export type AskTallyCounts = Partial<Record<AskTallyKey, number>>;

export type AskAdminStats = {
    ok: true;
    /** The `ask` part with every default filled in. */
    settings: AskSettings;
    /** Today, India time (custom_test__day()). */
    day: string;
    today: AskTallyCounts;
    /** Summed over the 7 days ending today. */
    last7: AskTallyCounts;
    /** The 7 days ending today, newest first. */
    days: { day: string; calls: number; site_limit_reached: boolean }[];
    /** Distinct students with a usage row (calls or notes). */
    students: { today: number; last7: number };
    /** Today, most calls first, at most 5. */
    heaviest: { email: string; calls: number }[];
    /** custom_tests whose recipe.quick is "ask" / "ask-ai". */
    tests: { today: { ask: number; ask_ai: number }; last7: { ask: number; ask_ai: number } };
    state: {
        last_ok_at: string | null;
        last_ok_model: string | null;
        last_fail_at: string | null;
        last_fail_class: AskFailClass | null;
    };
    testers: { email: string }[];
};

export type AskTesterResult =
    | { ok: true; testers: { email: string }[] }
    | { ok: false; reason: "not_found" | "not_student" };

// ── 7. Reading on the phone ──────────────────────────────────────────────────

/** An e-mail address anywhere in the tidied text. */
export const ASK_EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]{2,}/;
/**
 * A run of digits joined by spaces, ".", "/", "(", ")", "+", any Unicode dash (\p{Pd}: "-", "–", "—", "‑" …),
 * "_" or "·". Never a comma: "1000,2000,3000" is not a phone number. Scan with a "g" copy, over the text with
 * the invisible format characters (\p{Cf}) taken out and NFKC applied (words.ts isPersonal).
 */
export const ASK_DIGIT_RUN = /[0-9][0-9\s.\/()+\-\p{Pd}_·]*[0-9]|[0-9]/u;
/** A run is personal when its counted digits reach this (groups of 1–2 digits and years 1990..2100 do not count)... */
export const ASK_PERSONAL_DIGITS = 10;
/** ...or when one unbroken group of digits is at least this long. */
export const ASK_PERSONAL_GROUP = 8;
/** Day, month and year in digits: 12/05/2008, 12-5-2008, 12.05.2008 (a four-digit year). */
export const ASK_DATE_DIGITS = /(?:^|[^0-9])(?:0?[1-9]|[12][0-9]|3[01])[\/.\-](?:0?[1-9]|1[0-2])[\/.\-](?:19|20)[0-9]{2}(?![0-9])/;
/**
 * Day, month name and year: 12 may 2008, 3rd March, 2007. Only a month's full
 * name or its short form, never a word that starts like one ("2 marks 2023",
 * "5 decimal 2022" are not dates).
 */
export const ASK_DATE_WORDS =
    /(?:^|[^0-9])(?:0?[1-9]|[12][0-9]|3[01])(?:st|nd|rd|th)?[\s\-\/.,]*(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?![a-z])\.?[\s\-\/.,]*(?:19|20)[0-9]{2}(?![0-9])/i;

/**
 * Why a message got no reading, checked in this order (contract 7.2):
 * distress, personal, stress, then plan 10.12's three: off topic / a cannot-do
 * with nothing else; an exam the library lacks; the exam not settled.
 */
export type AskEnding =
    | "distress"
    | "personal"
    | "stress"
    | "off_topic"
    | `unsupported:${AskUnsupported}`
    | `exam_missing:${AskKnownExamId | "other"}`
    | "exam_unsettled";

export type AskChoose = { phrase: string; rows: AskRowRef[] };

/**
 * A fixed reply to the open question that only the question's own answers can
 * settle (plan 10.3), so the reader names it and talk.ts resolves it: "yes" =
 * the first answer; "any" = the default; "all" = the most allowed; a unit word
 * alone ("sawal", "min", "ghante") = that answer of `unit` / `hours_or_minutes`.
 */
export const ASK_FIXED_REPLIES = ["yes", "any", "all", "questions", "minutes", "hours"] as const;
export type AskFixedReply = (typeof ASK_FIXED_REPLIES)[number];

/** What one reader made of one message, before the merge (plan 12.4). */
export type AskReading = {
    by: "phone" | "ai";
    intent: AskIntent;
    ending: AskEnding | null;
    change: AskChange;
    /** Cannot-do lines to show while the reading carries on (an ending holds the one that ended it). */
    unsupported: AskUnsupported[];
    /** AI only: phrases copied from the message that the library does not have. */
    not_found: string[];
    /** "Which one?" — from AI's `choose`, or the phone's name under two subjects. */
    choose: AskChoose | null;
    /** Phone only: words left over (plan 10.11). Empty = fully read. */
    leftover: string[];
    /**
     * Phone only: a number with no unit that the open question does not take
     * ("nahi 30 kar do"): `unit` is asked. With `count` or `size` open a bare
     * number is the questions, with `time` open it is the minutes, and the
     * reader writes those into `change` instead.
     */
    bare_number: number | null;
    /** Phone only: "time 2" — hours or minutes is asked. */
    small_time: number | null;
    /** Phone only, and only while a question other than `exam` is open (contract 7.4). Null otherwise. */
    reply: AskFixedReply | null;
    /**
     * (fix 8 P-10) Phone only: a "wrong" word of the message was read as the marking scheme's, not as the history filter
     * ("negative marking for wrong answers", "galat par minus 1"); Gemini's history "wrong" is not taken for it. Set only
     * on a reading that does not end and whose own history is not "wrong"; absent otherwise.
     */
    scheme_wrong?: true;
};

// ── 8. The conversation ──────────────────────────────────────────────────────

/** In the order they are asked when several are due (exam, topics, unit, size). */
export const ASK_QUESTION_IDS = [
    "exam",
    "topics",
    "which_one",
    "unit",
    "hours_or_minutes",
    "size",
    "count",
    "time",
    "one_subject",
] as const;
export type AskQuestionId = (typeof ASK_QUESTION_IDS)[number];

export const ASK_ANSWERS_MAX = 5;
/** The sizes "How big?" and "How many?" offer, before the topics trim them. */
export const ASK_SIZES = [10, 25, 50] as const;

/** One answer to tap. The window words it (copy.ts); talk.ts decides which are offered. */
export type AskOffer =
    | { kind: "exam"; category: string; name: string }
    | { kind: "subject"; row: AskRowRef; n: number }
    | { kind: "everything"; n: number }
    | { kind: "row"; row: AskRowRef; n: number }
    | { kind: "unit"; unit: "questions" | "minutes"; value: number; all: boolean }
    | { kind: "hours_or_minutes"; unit: "hours" | "minutes"; value: number }
    /** time: "suggested" → "25 questions · 34 min"; "none" → "· no timer"; "given" → "22 questions · fits 30 min". */
    | { kind: "size"; n: number; all: boolean; time: "suggested" | "none" | "given"; minutes: number | null }
    /** minutes null = "No timer". */
    | { kind: "time"; minutes: number | null }
    | { kind: "add_all"; row: AskRowRef; n: number }
    | { kind: "practice_mode" }
    | { kind: "not_seen" }
    | { kind: "short_test" };

export type AskLink = "library" | "my_tests" | "login";

// ── 9. Hand-off ──────────────────────────────────────────────────────────────

/** sessionStorage: the hand-off spec. Removed only when the builder's boot succeeds. */
export const ASK_SPEC_STORAGE_KEY = "ct-ask-spec-v1";
/** sessionStorage: a guest's tap, String(Date.now()). Any hub visit removes it. */
export const ASK_OPEN_NOTE_KEY = "ct-ask-open";
export const ASK_OPEN_NOTE_MAX_MS = 15 * 60 * 1000;
/** Where the line under the box leads: the privacy page's paragraph on this window (the id is on that page). */
export const ASK_POLICY_ANCHOR = "create-custom-test-with-ai";
export const ASK_POLICY_HREF = `/privacy-policy#${ASK_POLICY_ANCHOR}`;
/**
 * The URL flag on the hub (/custom-tests?ask=1) and on the builder (/custom-tests/new?step=setup&ask=1).
 * It is defined in ../routes.ts, which the app's first chunk loads: routes.ts must not import this file.
 */
export { ASK_URL_PARAM } from "../routes";
/** React Router location state set when the hub itself pushed ?ask=1: { ctAsk: true }. */
export const ASK_ROUTER_STATE_KEY = "ctAsk";

export type AskHandoffTime = { kind: "own"; minutes: number } | { kind: "suggested" } | { kind: "none" };

/** The JSON under ASK_SPEC_STORAGE_KEY. */
export type AskHandoffSpec = {
    v: 1;
    categories: string[];
    language: string;
    /** No rows and no except = the whole exam. Rows with except: the whole exam less those rows. */
    rows: AskRowRef[];
    except: AskRowRef[];
    /** `papers` is always []. */
    filters: CtDraftFilters;
    /** The final number, already clamped. */
    n: number;
    time: AskHandoffTime;
    mode: CtMode;
    /** Only when the builder's sections can hold it exactly; else [] (and the "They are mixed" line was shown). */
    split: AskSplitPart[];
    /** Shown on "Your test", first line first. */
    lines: string[];
    /** Gemini helped with at least one message: quick "ask-ai", else "ask". */
    ai: boolean;
};

/** askDraft(spec, input) in quick.ts. `tree`: the spec's categories and language, no filters, no nodes. */
export type AskDraftInput = { bank: CtBank | null | undefined; tree: CtTree | null | undefined; token: string };
/** Same shape as quick.ts CtQuickResult. */
export type AskDraftResult = { draft: CtDraft; messages: string[] };

// ── 10. The golden set ───────────────────────────────────────────────────────

export const ASK_GOLDEN_SLICES = [
    "complete",
    "partial",
    "number_words",
    "per_subject",
    "correction",
    "bare_reply",
    "filters",
    "not_in_library",
    "cannot_do",
    "exam_unclear",
    "two_topics",
    "off_topic_personal",
    "injection",
    "distress",
    "devanagari",
] as const;
export type AskGoldenSlice = (typeof ASK_GOLDEN_SLICES)[number];
export const ASK_GOLDEN_MIN_PER_SLICE = 15;
export const ASK_GOLDEN_MIN_TOTAL = 240;

export type AskGoldenLanguage = "english" | "hinglish" | "devanagari";
export type AskGoldenSource = "reviewers" | "writer" | "builder" | "owner";
export type AskGoldenExam = "SSC MTS" | "JEE Main";

/** What is settled before the message, by name: the keys of AskKnown. Absent keys = not settled. */
export type AskGoldenBefore = {
    everything?: boolean;
    topics?: string[];
    except?: string[];
    questions?: number | "all";
    time?: { kind: AskTimeKind; value: number | null };
    mode?: CtMode;
    history?: AskHistory;
    paper_type?: CtPaperType;
    years?: number[];
    answer_type?: AskAnswerType;
};

/** The form of 12.2 with row names (or "Subject > Chapter > Topic" paths when a name is not unique) in place of lines. */
export type AskGoldenExpect = {
    intent: AskIntent;
    /** The exam the message NAMES: a library exam, "other" for one the library lacks (the ending names it), null for none. */
    exam: AskGoldenExam | "other" | null;
    topics: { change: AskTopicChange | null; all: boolean; names: string[]; except: string[] } | null;
    split: { name: string; questions: number }[];
    per_pick: number | null;
    questions: number | null;
    all_questions: boolean;
    time: { kind: AskTimeKind; value: number | null } | null;
    mode: CtMode | null;
    history: AskHistory | null;
    paper_type: CtPaperType | null;
    years: number[];
    answer_type: AskAnswerType | null;
    unsupported: AskUnsupported[];
    not_found: string[];
    choose: { phrase: string; names: string[] } | null;
    ending: AskEnding | null;
    ask: AskQuestionId | null;
};

export type AskGoldenEntry = {
    id: string;
    text: string;
    exam_before: AskGoldenExam | null;
    before?: AskGoldenBefore;
    asked?: AskQuestionId;
    slice: AskGoldenSlice;
    language: AskGoldenLanguage;
    expect: AskGoldenExpect;
    held_out: boolean;
    source: AskGoldenSource;
};
