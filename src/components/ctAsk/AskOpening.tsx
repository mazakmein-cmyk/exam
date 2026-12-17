/**
 * AskOpening — the first thing in the thread once the exam is known (plan 2,
 * 9.2): what to type and the format set apart, what the AI does not do, that
 * the test can be checked before it starts, and three examples to tap made
 * from the exam's own topics (turn.ts: talk.ts askExamples). Tapping one sends
 * it. The examples wait for the exam's topics; if those do not load, the
 * thread says so (a "trouble" line) and the opening stands without them.
 */
import { openingCheck, openingDoesNotWrite, openingFormat, openingLead, openingNotChatBot } from "@/lib/customTests/ask/copy";
import type { AskExamRef } from "@/lib/customTests/ask/types";
import type { AskExamples } from "@/lib/customTests/ask/turn";

export type AskOpeningProps = {
    exam: AskExamRef;
    examples: AskExamples | null;
    /** Lines 2–4 with it: false once the thread has said them (contract 13.54). */
    intro: boolean;
    canSend: boolean;
    onExample: (text: string) => void;
};

const WRAP = "break-words [overflow-wrap:anywhere]";

/** Lines 2–4 of the opening: what the AI does not do, and that the test can be checked first. */
const IntroLines = () => (
    <div className="space-y-1 text-muted-foreground">
        <p className={WRAP}>{openingDoesNotWrite}</p>
        <p className={WRAP}>{openingNotChatBot}</p>
        <p className={WRAP}>{openingCheck}</p>
    </div>
);

/**
 * The same three lines alone, first in a thread that starts with "Which exam?" (contract 13.54): the
 * window says what it is to every student before anything is typed.
 */
export const AskIntro = () => (
    <div className="text-sm leading-relaxed" data-ask-intro="">
        <IntroLines />
    </div>
);

export const EXAMPLE_BUTTON =
    "flex min-h-11 w-full items-center rounded-xl border border-border/70 bg-background px-3 py-2 text-left text-sm font-medium text-foreground " +
    "transition-colors duration-150 motion-reduce:transition-none [@media(hover:hover)]:hover:bg-muted " +
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 aria-disabled:cursor-default aria-disabled:opacity-60";

const AskOpening = ({ exam, examples, intro, canSend, onExample }: AskOpeningProps) => (
    <div className="space-y-3 text-sm leading-relaxed text-foreground" data-ask-opening="">
        <div className="space-y-1.5">
            <p className={`font-medium ${WRAP}`}>{openingLead(exam.name)}</p>
            <p className={`rounded-xl border border-dashed border-[#6C3EF4]/40 bg-[#6C3EF4]/5 px-3 py-2 font-semibold ${WRAP}`}>{openingFormat}</p>
        </div>
        {intro && <IntroLines />}
        {examples && (
            <div className="flex flex-col gap-2" data-ask-examples="">
                {[examples.english, examples.hindi, examples.noTimer].map((text) => (
                    <button
                        key={text}
                        type="button"
                        aria-disabled={!canSend || undefined}
                        onClick={() => {
                            if (canSend) onExample(text);
                        }}
                        className={`${EXAMPLE_BUTTON} ${WRAP}`}
                    >
                        {text}
                    </button>
                ))}
            </div>
        )}
    </div>
);

export default AskOpening;
