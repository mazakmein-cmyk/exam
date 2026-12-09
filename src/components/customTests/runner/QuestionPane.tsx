/**
 * QuestionPane — the question on screen (UX 3.12, 3.13):
 *
 *   Q 13 of 25 · Single choice
 *                     (‹ Prev) (⚑ Mark for review)     44 px each
 *   ┌ the question, its passage beside it from 1024 px ┐
 *   │ ( ) KRWUH                                         │
 *   │ (●) KRXVH                                         │
 *   └───────────────────────────────────────────────────┘
 *   [practice band]
 *
 * The card is the simulator's (a purple top edge on a white card). The answer
 * control sits in QuestionBody's answer slot; once practice mode has checked
 * the question, VerdictOptions takes the same slot with the same rows, so
 * nothing moves when the verdict lands.
 *
 * Memoised: the clock ticks every second above it, and a question with maths
 * in it should not be drawn again for that.
 */
import { memo } from "react";
import type { ReactNode } from "react";
import { ChevronLeft, Flag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AnswerInput, QuestionBody, VerdictOptions } from "@/components/customTests/kit";
import { cn } from "@/lib/utils";
import type { CtAnswer, CtJson, CtQuestion } from "@/lib/customTests/types";
import { FAMILY_LABEL } from "./runnerText";
import { OUTLINE_HOVER } from "@/components/customTests/kit/targets";

export type QuestionPaneProps = {
    question: CtQuestion;
    number: number;
    total: number;
    answer: CtAnswer | undefined;
    /** Practice: sent for checking, so the options are locked. */
    locked: boolean;
    canPrev: boolean;
    onPrev: () => void;
    /** False once checked: a checked question is final. */
    canMark: boolean;
    onToggleMark: () => void;
    onAnswer: (value: CtJson) => void;
    band?: ReactNode;
    headingId: string;
};

/** What the flag does, said on it: "Mark" alone left "for what?" (UX 12 rule 5). */
const MARK_LABEL = "Mark for review";
const MARKED_LABEL = "Marked for review";

const QuestionPane = ({ question, number, total, answer, locked, canPrev, onPrev, canMark, onToggleMark, onAnswer, band, headingId }: QuestionPaneProps) => {
    const marked = !!answer?.m;
    const checked = !!answer?.x;
    const label = `Question ${number}`;
    return (
        <section aria-labelledby={headingId} className="space-y-3">
            {/* "Q 13 of 25" over "Single choice": stacked, the heading, Prev and Mark
                share one line at 360 px (on one line the heading pushed Prev and
                Mark onto a row of their own, 56 px lost above the fold). */}
            <div className="flex items-center gap-3">
                <h2 id={headingId} tabIndex={-1} className="mr-auto flex min-w-0 flex-col text-foreground outline-none">
                    <span className="whitespace-nowrap text-sm font-semibold tabular-nums">
                        Q {number} of {total}
                    </span>
                    <span className="text-xs font-medium text-muted-foreground">
                        <span className="sr-only"> · </span>
                        {FAMILY_LABEL[question.family]}
                    </span>
                </h2>
                <div className="flex shrink-0 gap-2">
                    {/* Below 360 px Prev is its icon alone (still named "Prev"). */}
                    <Button type="button" variant="outline" onClick={onPrev} disabled={!canPrev} className={cn("h-11 min-w-11 rounded-xl px-3 max-[359px]:px-0 min-[360px]:min-w-[5.5rem]", OUTLINE_HOVER)}>
                        <ChevronLeft aria-hidden="true" />
                        <span className="max-[359px]:sr-only">Prev</span>
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        aria-pressed={marked}
                        onClick={onToggleMark}
                        disabled={!canMark}
                        className={cn(
                            // The words say why (UX 12 rule 5), in the submit dialog's and the
                            // simulator's words. Below 400 px they take two lines in the 44 px
                            // button ("Mark for / review"), so Prev and the heading keep their room.
                            "h-11 min-w-[6.75rem] whitespace-normal rounded-xl px-3 text-left text-[13px] leading-tight min-[400px]:whitespace-nowrap min-[400px]:text-sm",
                            OUTLINE_HOVER,
                            marked && "border-status-review bg-status-review/15 text-[hsl(38_92%_30%)] hover:bg-status-review/25 hover:text-[hsl(38_92%_30%)]",
                        )}
                    >
                        <Flag aria-hidden="true" className={cn(marked && "fill-current")} />
                        <span className="max-w-[4.75rem] min-[400px]:max-w-none">{marked ? MARKED_LABEL : MARK_LABEL}</span>
                    </Button>
                </div>
            </div>

            <div className="rounded-xl border border-t-4 border-border/70 border-t-primary bg-card p-4 shadow-sm">
                <QuestionBody question={question} passage="full" priority>
                    {checked ? (
                        <VerdictOptions question={question} answer={answer?.a ?? null} correct={answer?.c ?? null} verdict={answer?.k === true ? "right" : "wrong"} />
                    ) : (
                        <AnswerInput question={question} value={answer?.a ?? null} onChange={onAnswer} locked={locked} label={label} />
                    )}
                </QuestionBody>
            </div>

            {band}
        </section>
    );
};

export default memo(QuestionPane);
