/**
 * ask/copy.ts — every line the hub button, the window, the hand-off notice and
 * the admin card of "Create custom test with AI" show. The deck is
 * docs/custom-tests-ask.md section 11 (same keys). Pure strings and small
 * functions: no React, no I/O.
 *
 * Rules (docs/custom-tests-ux.md section 12, plan 9 and 11):
 *  - A line the plan words is written exactly as the plan has it.
 *  - Three lines are the owner's rulings (ASK_RULED_LINES) and never change.
 *  - No line says "I", "please", or "!". No line says "real exam papers"
 *    (some library papers are mock papers). The builder's own names are used:
 *    "Build a test", "Your test", "Got wrong before", "Not seen before".
 *  - Numbers go through ../format (en-IN grouping, "1 question").
 */
import { fmtInt, fmtMinutes, plural } from "../format";
import type { AskOffer, AskUnsupported } from "./types";

// ── The owner's rulings ──────────────────────────────────────────────────────

/** The name, on the button and as the window's title. */
export const ASK_NAME = "Create custom test with AI";
/** Said in the opening, in this exact form. */
export const ASK_NOT_A_CHAT_BOT = "This is not a chat bot.";
/** The sentence that says the AI does not write questions. */
export const ASK_DOES_NOT_WRITE = "The AI does not write questions.";
/** The three lines that must never change (a test pins them). */
export const ASK_RULED_LINES = [ASK_NAME, ASK_NOT_A_CHAT_BOT, ASK_DOES_NOT_WRITE] as const;

// ── Button (hub) ─────────────────────────────────────────────────────────────

export const buttonLabel = ASK_NAME;
export const buttonHint = "Type what you want. The AI finds questions from papers already on MockSetu.";

// ── Opening ──────────────────────────────────────────────────────────────────

export const windowTitle = ASK_NAME;
export const windowClose = "Close";
export const windowLoading = "Loading…";
export const windowLogLabel = "Conversation";
export const openingFormat = "Topic, how many questions, how many minutes";
export const openingDoesNotWrite = `${ASK_DOES_NOT_WRITE} It finds them in the papers already on MockSetu.`;
export const openingNotChatBot = `${ASK_NOT_A_CHAT_BOT} It cannot solve doubts or explain answers.`;
export const openingCheck = "You can check and change your test before you start it.";
export function openingLead(examName: string): string {
    return `Type the test you want for ${examName}, like this:`;
}
/** Example 1: a chapter and numbers it can fill. */
export function exampleEnglish(chapter: string, n: number, minutes: number): string {
    return `${chapter}, ${plural(n, "question", "questions")}, ${fmtMinutes(minutes)}`;
}
/** Example 2: the same, in Hindi words typed in English letters. */
export function exampleHindi(chapter: string, n: number, minutes: number): string {
    return `${chapter} ke ${fmtInt(n)} sawal, ${fmtInt(minutes)} minute`;
}
/** Example 3: a subject with no timer. */
export function exampleNoTimer(subject: string, n: number): string {
    return `${subject}, ${plural(n, "question", "questions")}, no timer`;
}

// ── Box ──────────────────────────────────────────────────────────────────────

export const boxPlaceholder = "Type here: topic, questions, minutes";
/** Inside the empty box, at 14 px: one line at 320 px (boxPlaceholder stays the box's accessible name). */
export const boxHint = "Topic, questions, minutes";
export const boxSend = "Send";
/** Characters the box takes (plan 9.2). */
export const BOX_MAX_CHARS = 300;
export const boxPrivacyShort = "Google's AI may read this. Do not type name, phone, e-mail.";
export const boxPrivacyFull =
    "Do not type your name, phone number or e-mail. Google's AI (Gemini) may read what you type. " +
    "Google may use it to make its products better, and people at Google may read it. " +
    "MockSetu does not save what you type.";
export const boxPhoneOnly = "Read on your phone. Nothing is sent to Google.";

// ── Reading ──────────────────────────────────────────────────────────────────

export const readingNow = "Reading what you typed…";
export const readingSlow = "Still reading. This can take a few seconds.";

// ── Questions ────────────────────────────────────────────────────────────────

export const askExam = "Which exam?";
export const askTopics = "What do you want to practise?";
export const askWhichOne = "Which one?";
export const askSize = "How big?";
export const askCount = "How many?";
export const askTime = "How long?";
export const askOneSubject = askTopics;
/** A bare "30": questions or minutes? (worded by the builder of this deck) */
export function askUnit(value: number): string {
    return `Do you mean ${plural(value, "question", "questions")} or ${fmtMinutes(value)}?`;
}
/** "time 2": hours or minutes? (worded by the builder of this deck) */
export function askHoursOrMinutes(value: number): string {
    return `Do you mean ${plural(value, "hour", "hours")} or ${fmtMinutes(value)}?`;
}
/** Under the unit answers when the test already has every question. */
export function unitReason(name: string, n: number): string {
    return `${name} has only ${plural(n, "question", "questions")}.`;
}
/** The same, for several topics (added by the rules builder). */
export function unitReasonMany(n: number): string {
    return `These topics have only ${plural(n, "question", "questions")}.`;
}

// ── Answers (what a tap says: each says what it does) ────────────────────────

/** A topic, subject or row to tick, with its count. */
export function answerWithCount(name: string, n: number): string {
    return `${name} (${plural(n, "question", "questions")})`;
}
export function answerEverything(n: number): string {
    return `Everything (${plural(n, "question", "questions")})`;
}
export function answerUnit(unit: "questions" | "minutes", value: number, all: boolean): string {
    if (unit === "minutes") return fmtMinutes(value);
    return all ? `All ${plural(value, "question", "questions")}` : plural(value, "question", "questions");
}
export function answerHoursOrMinutes(unit: "hours" | "minutes", value: number): string {
    return unit === "hours" ? plural(value, "hour", "hours") : fmtMinutes(value);
}
/** "25 questions · 34 min", "25 questions · no timer", "22 questions · fits 30 min", "All 12 questions · 16 min". */
export function answerSize(n: number, all: boolean, time: "suggested" | "none" | "given", minutes: number | null): string {
    const count = all ? `All ${plural(n, "question", "questions")}` : plural(n, "question", "questions");
    if (time === "none" || minutes == null) return `${count} · no timer`;
    if (time === "given" && !all) return `${count} · fits ${fmtMinutes(minutes)}`;
    return `${count} · ${fmtMinutes(minutes)}`;
}
export function answerTime(minutes: number | null): string {
    return minutes == null ? "No timer" : `${fmtMinutes(minutes)} · like the real exam`;
}
export function answerAddAll(name: string, n: number): string {
    return `Add all of ${name} (${plural(n, "question", "questions")})`;
}
export const answerPracticeMode = "Use Practice mode";
export const answerNotSeen = "Only questions not seen before";
export const answerShortTest = "Make a short test on one subject";
export const linkLibrary = "Open the mock library";
export const linkMyTests = "Open My tests";
export const linkLogin = "Log in";
export const linkAgain = "Undo that";

/** The words of one answer, from the offer talk.ts made. Exams, subjects and rows carry their own names. */
export function offerLabel(offer: AskOffer): string {
    switch (offer.kind) {
        case "exam":
            return offer.name;
        case "subject":
        case "row":
            return answerWithCount(offer.row.name, offer.n);
        case "everything":
            return answerEverything(offer.n);
        case "unit":
            return answerUnit(offer.unit, offer.value, offer.all);
        case "hours_or_minutes":
            return answerHoursOrMinutes(offer.unit, offer.value);
        case "size":
            return answerSize(offer.n, offer.all, offer.time, offer.minutes);
        case "time":
            return answerTime(offer.minutes);
        case "add_all":
            return answerAddAll(offer.row.name, offer.n);
        case "practice_mode":
            return answerPracticeMode;
        case "not_seen":
            return answerNotSeen;
        case "short_test":
            return answerShortTest;
    }
}

// ── Summary ──────────────────────────────────────────────────────────────────

export const summarySee = "See your test →";
export const summarySkip = "Skip — finish on Your test";
/** "SSC MTS · Percentage · 5 questions · 7 min": the parts that are known, in this order. */
export function summaryLine(parts: { exam: string; topics: string; questions: number; minutes: number | null }): string {
    const time = parts.minutes == null ? "no timer" : fmtMinutes(parts.minutes);
    return [parts.exam, parts.topics, plural(parts.questions, "question", "questions"), time].join(" · ");
}
/** The topics part of the summary line for the whole exam, and for the whole exam less some rows (added by the rules builder). */
export const summaryEverything = "Everything";
export function summaryExcept(names: string[]): string {
    return `Everything except ${names.join(", ")}`;
}
/** The default the window took after a second miss, said so (worded by the builder of this deck). */
export const summaryDefaultTaken = "Not answered, so the usual choice was used.";

// ── Endings ──────────────────────────────────────────────────────────────────

/** The helpline's number: inside endingDistress, the one link the thread draws (tel:). */
export const HELPLINE_NUMBER = "14416";
export const endingDistress = "That sounds really hard. You can talk to someone right now, free, at any hour: Tele-MANAS, call 14416.";
export const endingStress = "Exams are heavy. One small step helps.";
export function typeLike(example: string | null): string {
    return example ? `Type like this: ${example}.` : "";
}
function withExample(first: string, example: string | null): string {
    return example ? `${first} ${typeLike(example)}` : first;
}
/** `example` null while no exam is settled: the line stops after its first sentence. */
export function endingOffTopic(example: string | null): string {
    return withExample("This only makes tests.", example);
}
export function endingPersonal(example: string | null): string {
    return withExample("Do not type phone numbers, e-mail or other personal details here.", example);
}
/** An exam the library lacks. `name` null = only AI reading caught it. */
export function endingExamMissing(name: string | null): string {
    return name ? `MockSetu has no ${name} questions yet. You can practise:` : "MockSetu has no questions for that exam yet. You can practise:";
}
export const endingExamUnsettled = "Tap your exam first. What you typed is kept.";

// ── Cannot-do (one fixed line each) ──────────────────────────────────────────

export const cannotDo: Record<AskUnsupported, string> = {
    difficulty: "Difficulty cannot be chosen yet.",
    negative_marking: "Marks and negative marking cannot be set yet.",
    marks: "Marks and negative marking cannot be set yet.",
    explanations: "This cannot solve doubts or explain answers. In Practice mode you see the right answer after each question.",
    new_questions: "It cannot make new questions. Your test uses questions from papers already on MockSetu.",
    full_paper: "Full papers are in the mock library.",
    other_language: "Questions are in English only for now.",
    repeat_last: "Your earlier tests are in My tests.",
    other: "Part of what you typed cannot be set here.",
};
/** Under which cannot-do line a tap or link is offered. */
export const cannotDoOffer: Partial<Record<AskUnsupported, "practice_mode" | "not_seen" | "library" | "my_tests">> = {
    explanations: "practice_mode",
    new_questions: "not_seen",
    full_paper: "library",
    repeat_last: "my_tests",
};
/** (final review, F-1) "again" / "same test" from a student whose My tests is empty: in place of cannotDo.repeat_last, with no link. */
export const repeatLastNone = "You have no earlier tests saved yet.";
export function splitMixed(n: number): string {
    return `They are mixed: ${plural(n, "question", "questions")}. To set a number for each, open More options on Your test.`;
}

// ── Merge lines: fewer than asked, over a limit, not found, filters ──────────

/** `where`: "these two chapters", or ASK_WHERE_PICKED. */
export function onlyFound(n: number, where: string): string {
    return `Only ${plural(n, "question", "questions")} in ${where} — set to ${fmtInt(n)}.`;
}
export const ASK_WHERE_PICKED = "what you picked";
/** `where` for several rows of one level: "these two chapters", "these 3 topics" (added by the rules builder). */
export function whereMany(count: number, level: 2 | 3 | 4): string {
    const noun = level === 2 ? "subjects" : level === 3 ? "chapters" : "topics";
    return `these ${count === 2 ? "two" : fmtInt(count)} ${noun}`;
}
export function overQuestions(max: number): string {
    return `${fmtInt(max)} is the most in one test — set to ${fmtInt(max)}.`;
}
export function overMinutes(max: number): string {
    return `${fmtMinutes(max)} is the most — set to ${fmtMinutes(max)}.`;
}
export function notFound(phrase: string, exam: string): string {
    return `Could not find '${phrase}' in ${exam}.`;
}
/** A word the phone cannot place; with `phrase` null, the whole message (worded by the builder of this deck). */
export function notUnderstood(phrase: string | null): string {
    return phrase ? `Could not understand '${phrase}'.` : "Could not understand that.";
}
/** How many left-over phrases one line quotes; a message that leaves more ends "and other words". */
export const NOT_UNDERSTOOD_QUOTED = 3;
/**
 * (integration) All the left-over phrases of ONE message in ONE line, each quoted as typed and once: a long
 * sentence read on the phone alone is not answered with a line per word. One phrase reads as `notUnderstood`.
 */
export function notUnderstoodAll(phrases: string[]): string {
    const unique = [...new Set(phrases.filter((p) => p))];
    if (unique.length <= 1) return notUnderstood(unique[0] ?? null);
    const quoted = unique.map((p) => `'${p}'`);
    if (quoted.length <= NOT_UNDERSTOOD_QUOTED) return `Could not understand ${quoted.slice(0, -1).join(", ")} and ${quoted[quoted.length - 1]}.`;
    return `Could not understand ${quoted.slice(0, NOT_UNDERSTOOD_QUOTED).join(", ")} and other words.`;
}
export const filterNoWrong = "You haven't got any questions wrong yet.";
export const filterNoUnseen = "You have seen every question in these topics. Nothing is new yet.";
export function filterNoYears(years: number[]): string {
    return `No ${years.join(", ")} papers yet.`;
}
export const filterNoPaperType = "No papers of that kind in these topics yet.";
export const filterNoAnswerType = "No questions of that kind in these topics yet.";
/** The filtered counts leave nothing in the picked topics (added by the rules builder). */
export const filterNoWrongHere = "You haven't got any questions wrong in these topics yet.";
export const filterNothingHere = "Nothing in these topics fits those filters, so they are dropped.";

// ── Failures ─────────────────────────────────────────────────────────────────

const UNDERSTOOD = "Here is what MockSetu understood. Check it before you start.";
/**
 * Appended to a failure line when the phone understood something; else the format line replaces it. (final
 * review) On a phone the window covers the whole screen and holds no Build a test: the line says to close it.
 */
export function failureTail(understood: boolean, example: string | null): string {
    if (understood) return UNDERSTOOD;
    return example ? `Type like this: ${example}. Or close this window and tap Build a test.` : "Or close this window and tap Build a test.";
}
function failure(first: string, understood: boolean, example: string | null): string {
    return `${first} ${failureTail(understood, example)}`;
}
export function failBusy(understood: boolean, example: string | null): string {
    return failure("Google's AI is busy right now.", understood, example);
}
export function failFailed(understood: boolean, example: string | null): string {
    return failure("The AI could not read this.", understood, example);
}
export function failDailyLimit(sent: number, understood: boolean, example: string | null): string {
    // (fix 8, Q-1) The admin's number set to 0: the student sent nothing — the site's sentence, never "sent 0 messages".
    if (sent <= 0) return failSiteLimit(understood, example);
    return failure(
        `You have sent ${plural(sent, "message", "messages")} to the AI today, the most for one day. You get ${fmtInt(sent)} more tomorrow.`,
        understood,
        example,
    );
}
export function failSiteLimit(understood: boolean, example: string | null): string {
    return failure("The AI cannot read more messages today.", understood, example);
}
export function failSignedOut(understood: boolean, example: string | null): string {
    return failure("Log in again to use the AI.", understood, example);
}
/** The window's daily test limit mid-chat (worded by the builder of this deck). */
export const failTestLimit = "You have reached today's limit for custom tests. Try again tomorrow.";

// ── Hand-off ─────────────────────────────────────────────────────────────────

export const handoffMade = "Made from what you typed. Check it, then start.";
export const handoffExamMode = "Exam mode — change it below";
export const handoffNoSpec = "Your typed request did not come through. Build your test here.";
export const handoffTopicsGone = "Some topics in this test no longer exist.";
/** The named form, as recipeDraft words it (added by the rules builder). */
export function handoffTopicsGoneNamed(names: string[]): string {
    return names.length ? `Some topics in this test no longer exist: ${names.join(", ")}.` : handoffTopicsGone;
}

// ── Admin card ───────────────────────────────────────────────────────────────

export const adminTitle = ASK_NAME;
export const adminSwitchLabel = "Who sees it";
export const adminSwitchOff = "Off";
export const adminSwitchTesters = "Testers only";
export const adminSwitchOn = "On";
export const adminSwitchHelp = "Off hides the button from everyone. Testers only shows it to the tester accounts alone.";
export const adminTestersLabel = "Tester e-mails";
export const adminTestersHelp = "Student accounts. An admin account is not a student: add a student account of your own.";
export const adminPerStudent = "Messages per student per day";
export const adminPerSite = "Messages per day for the site";
export const adminCountsAgain = "Counts again from midnight, India time.";
export const adminCheck = "Check";
export const adminChecking = "Checking…";
export const adminCheckVersion = "Function version";
export const adminCheckVersionSame = "Same as the site";
export const adminCheckVersionDiffers = "Different from the site";
export const adminCheckModel = "Model";
export const adminCheckForm = "Request form";
export const adminCheckModelIgnored = "The CT_ASK_MODEL value was ignored.";
export const adminCheckKeys = "Keys";
export const adminKeyPresent = "There";
export const adminKeyMissing = "Not set";
export const adminKeyAnswered = "Answered";
export const adminKeyNoAnswer = "Did not answer";
export const adminCheckLastGood = "Last good reply";
export const adminToday = "Today";
export const adminLastSeven = "Last 7 days";
export const adminStatsNote = "Information only. No figure here switches anything off.";
export const adminReadOnPhone = "Messages read on the phone alone";
export const adminReadByGemini = "Messages Gemini read";
export const adminStudents = "Students";
export const adminUnderstood = "Understood";
export const adminNotUnderstood = "Not understood";
export const adminOffTopic = "Off topic";
export const adminExamMissing = "Asked for an exam the library lacks";
export const adminTopicMissing = "Asked for a topic the library lacks";
export const adminCannotDo = "Asked for something the builder cannot do";
export const adminFailures = "Failures";
export const adminFailGoogleRefused = "Google refused: no free allowance left, or busy";
export const adminFailGoogleError = "A Google error";
export const adminFailKeyRefused = "A key refused";
export const adminFailNeedsVerifying = "A key that needs verifying";
export const adminFailModelMissing = "The model missing";
export const adminFailTooSlow = "Too slow";
export const adminFailBadReply = "A bad reply";
export const adminFailBlocked = "Blocked by Google";
export const adminFailOther = "Any other error";
export const adminStopped = "Messages stopped by our own limits";
export const adminSiteLimitReached = "The site's limit was reached";
export const adminHeaviest = "The five heaviest users today";
export const adminSpeed = "How fast the replies were";
export const adminTestsBegun = "Tests begun from the window";
export const adminTestsWithGemini = "With Gemini";
export const adminTestsWithoutGemini = "Without Gemini";
export const adminPhoneCounts = "Counted on students' phones and sent when the window closes, so close, not exact.";
export const adminNoteGoogleRefused = "If this happens on most days, a key of its own for this window may help (plan, section 6).";
export const adminNoteNeedsVerifying = "Google wants this key's project verified in AI Studio.";
export const adminNoteOwnKeyRefused = "The window's own key is refused. The shared keys are in use.";
export function adminNeedsSql(file: string): string {
    return `${ASK_NAME} needs \`${file}\``;
}

// ── Window (added by the window builder) ─────────────────────────────────────

/** The exam's topics could not be fetched: what was asked was not done (turn.ts "trouble"). */
export function troubleLine(exam: string | null): string {
    return exam ? `The topics of ${exam} did not load. Send or tap again.` : "The topics did not load. Send or tap again.";
}
/** Under a question that takes several ticks: the button that sends the ticked answers. */
export function answersTicked(n: number): string {
    return n === 1 ? "Practise this one" : `Practise these ${fmtInt(n)}`;
}
/**
 * The test so far, after each message (plan 9.2): the parts that are known, in
 * the summary's order. `minutes` undefined = the time is not known yet; null = no timer.
 */
export function soFarLine(parts: { exam: string; topics: string | null; questions: number | null; minutes: number | null | undefined }): string {
    const out = [parts.exam];
    if (parts.topics) out.push(parts.topics);
    if (parts.questions != null) out.push(plural(parts.questions, "question", "questions"));
    if (parts.minutes !== undefined) out.push(parts.minutes == null ? "no timer" : fmtMinutes(parts.minutes));
    return out.join(" · ");
}

// ── Window (added by the window's review) ────────────────────────────────────

/** The window's body could not be downloaded (a weak network, or the site was updated meanwhile). */
export const windowLoadFailed = "This did not load. Check your internet, close this and open it again.";
