/**
 * VerdictOptions — a question's options after grading: practice-mode feedback
 * in the runner, and every row of the review (UX 3.13, 3.16).
 *
 *   the right option(s)       green tint, ✓, the word "Answer"
 *   the student's wrong pick  red tint, ✗, the words "Your answer"
 *   a right pick              green, one tag: ✓ "Your answer" (it IS the answer;
 *                             two stacked tags said the same thing twice)
 *
 * Colour is never the only signal: icon and words say it too (UX 8). The
 * rows keep AnswerInput's letters, sizes and columns, so in practice mode the
 * options do not move when the verdict replaces the control.
 *
 * Below 640 px the tag sits on its own line under the option text, so a long
 * option keeps the row's full width (beside it, a 60-character option wrapped
 * to seven lines at 320 px); from 640 px it sits at the row's right.
 *
 * Tints carry their alpha inside the colour (hsl(… / 0.1)): Tailwind writes no
 * CSS for bg-[hsl(…)]/10.
 *
 * The key is read with resolveAnswerIndexes against the options AS STORED, so
 * every key shape in the database works: an index (2 or "2"), a letter ("C"),
 * the option's text, or an array of any of them. The student's answer is the
 * simulator's shape (index strings) and resolves the same way.
 *
 * Numeric and text questions have no rows: "Your answer 12 · Answer 15". Their
 * right or wrong is the server's verdict when given (it grades with
 * grade_mock_answer); without one it falls back to normalizeAnswerText, the
 * client's copy of the same comparison.
 */
import { Check, Minus, X } from "lucide-react";
import { resolveAnswerIndexes, describeAnswerKey, hasAnswerKey } from "@/lib/answerKey.js";
import { normalizeAnswerText } from "@/lib/answerNormalize.js";
import { hasAnswer } from "@/lib/examNavigation.js";
import { cn } from "@/lib/utils";
import type { CtJson, CtQuestion, CtVerdict } from "@/lib/customTests/types";
import OptionContent from "./OptionContent";
import { displayOptions, optionGridClass, optionImage, optionLetter, rawOptions } from "./helpers";

export type VerdictOptionsProps = {
    question: Pick<CtQuestion, "family" | "options" | "option_image_urls">;
    /** The student's answer, in the simulator's shape. */
    answer: CtJson;
    /** The question's correct_answer, as the server returned it. */
    correct: CtJson;
    /** The server's verdict; decides a typed answer's colour. */
    verdict?: CtVerdict | null;
    className?: string;
};

const GREEN = "text-[hsl(152_69%_28%)]";
const RED = "text-[hsl(0_72%_42%)]";

const Tag = ({ tone, children }: { tone: "right" | "wrong"; children: string }) => (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold", tone === "right" ? GREEN : RED)}>
        {tone === "right" ? <Check aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={3} /> : <X aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={3} />}
        {children}
    </span>
);

const VerdictOptions = ({ question, answer, correct, verdict, className }: VerdictOptionsProps) => {
    const answered = hasAnswer(answer);

    if (question.family === "numeric" || question.family === "text") {
        const given = answered ? String(answer).trim() : "";
        const right =
            verdict === "right" ||
            (verdict == null &&
                answered &&
                (Array.isArray(correct) ? correct : [correct]).some((c) => normalizeAnswerText(c) === normalizeAnswerText(given)));
        return (
            <p className={cn("flex flex-wrap items-center gap-2 text-sm", className)}>
                {answered ? (
                    <span
                        className={cn(
                            "inline-flex min-h-9 items-center gap-1.5 rounded-lg border-2 px-3 py-1",
                            right ? "border-[hsl(152_69%_31%)] bg-[hsl(152_69%_31%/0.1)]" : "border-[hsl(0_84%_60%)] bg-[hsl(0_84%_60%/0.06)]",
                        )}
                    >
                        {right ? <Check aria-hidden="true" className={cn("h-4 w-4 shrink-0", GREEN)} strokeWidth={3} /> : <X aria-hidden="true" className={cn("h-4 w-4 shrink-0", RED)} strokeWidth={3} />}
                        <span className={cn("font-semibold", right ? GREEN : RED)}>Your answer</span>{" "}
                        <span className="break-all font-semibold tabular-nums text-foreground">{given}</span>
                    </span>
                ) : (
                    <span className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-muted/50 px-3 py-1 text-muted-foreground">
                        <Minus aria-hidden="true" className="h-4 w-4" strokeWidth={3} />
                        Not answered
                    </span>
                )}
                {/* Flex gaps space the chips for the eye; the text needs its own words. */}
                <span className="sr-only"> · </span>
                {hasAnswerKey(correct) && (
                    <span className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border-2 border-[hsl(152_69%_31%/0.4)] bg-[hsl(152_69%_31%/0.1)] px-3 py-1">
                        <Check aria-hidden="true" className={cn("h-4 w-4 shrink-0", GREEN)} strokeWidth={3} />
                        <span className={cn("font-semibold", GREEN)}>Answer</span>{" "}
                        <span className="break-all font-semibold tabular-nums text-foreground">{describeAnswerKey(correct, [])}</span>
                    </span>
                )}
            </p>
        );
    }

    const raw = rawOptions(question.options);
    const shown = displayOptions(question.options);
    const keyed = resolveAnswerIndexes(correct, raw);
    const chosen = answered ? resolveAnswerIndexes(answer, raw) : new Set<number>();

    return (
        <ol aria-label="Options" className={cn("grid gap-2.5", optionGridClass(shown, question.option_image_urls), className)}>
            {shown.map((option, i) => {
                const isKey = keyed.has(i);
                const isMine = chosen.has(i);
                const letter = optionLetter(i);
                return (
                    <li
                        key={i}
                        className={cn(
                            // One border width for every row, the emphasis drawn inside it
                            // (ring-inset), so nothing shifts by a pixel from AnswerInput's rows.
                            "flex min-h-[52px] items-start gap-3 rounded-xl border px-3 py-3",
                            isKey
                                ? "border-[hsl(152_69%_31%)] bg-[hsl(152_69%_31%/0.1)] ring-1 ring-inset ring-[hsl(152_69%_31%)]"
                                : isMine
                                  ? "border-[hsl(0_84%_60%)] bg-[hsl(0_84%_60%/0.06)] ring-1 ring-inset ring-[hsl(0_84%_60%)]"
                                  : "border-border bg-card",
                        )}
                    >
                        <span
                            aria-hidden="true"
                            className={cn(
                                "flex h-7 w-7 shrink-0 items-center justify-center border-2 text-xs font-bold",
                                question.family === "multi" ? "rounded-md" : "rounded-full",
                                isKey
                                    ? "border-[hsl(152_69%_31%)] bg-[hsl(152_69%_31%)] text-white"
                                    : isMine
                                      ? "border-[hsl(0_84%_60%)] text-[hsl(0_72%_42%)]"
                                      : "border-border text-muted-foreground",
                            )}
                        >
                            {letter}
                        </span>
                        <span className="sr-only">Option {letter}:</span>
                        <span className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-start sm:gap-3">
                            <OptionContent option={option} imageUrl={optionImage(question.option_image_urls, i)} letter={letter} />
                            {(isKey || isMine) && (
                                <span className="flex shrink-0 sm:pt-1">
                                    {isMine ? <Tag tone={isKey ? "right" : "wrong"}>Your answer</Tag> : <Tag tone="right">Answer</Tag>}
                                </span>
                            )}
                        </span>
                    </li>
                );
            })}
        </ol>
    );
};

export default VerdictOptions;
