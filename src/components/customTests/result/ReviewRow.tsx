/**
 * ReviewRow — one question of the review (docs/custom-tests-ux.md 3.16).
 *
 * Closed, it is for finding a question:
 *
 *   Q 13  ✗ Wrong                    58 s
 *   If MOUSE is written as PRUQC…              two lines at most
 *
 * Tapping it opens the question where it stands: the content as the runner
 * drew it (the passage folded away), the options marked with the student's
 * answer and the right one (VerdictOptions, coloured by the server's own
 * verdict), the topic, and the paper it came from as a link that opens in a
 * new tab, so the review is not lost.
 *
 * A question whose paper has since been taken down has nothing to open: the
 * row says "Paper removed", and the list says once, above the rows, that the
 * answers still counted.
 */
import { useId, type ReactNode } from "react";
import { Check, ChevronDown, ExternalLink, Minus, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { QuestionBody, VerdictOptions } from "@/components/customTests/kit";
import { buildQuestionPreview, previewFallbackLabel } from "@/lib/questionPreview.js";
import { renderMathInText } from "@/lib/renderMath";
import { ctRoutes } from "@/lib/customTests/routes";
import { cn } from "@/lib/utils";
import type { CtReviewQuestion, CtVerdict } from "@/lib/customTests/types";
import { keyChangedLine, REMOVED_SHORT, questionTime, sourceLine, VERDICT_WORDS } from "./resultModel";

export type ReviewRowProps = {
    q: CtReviewQuestion;
    open: boolean;
    onOpenChange: (open: boolean) => void;
};

const VERDICT_TONE: Record<CtVerdict, string> = {
    right: "text-[hsl(152_69%_28%)]",
    wrong: "text-[hsl(0_72%_42%)]",
    skipped: "text-muted-foreground",
};

const VERDICT_ICON: Record<CtVerdict, LucideIcon> = { right: Check, wrong: X, skipped: Minus };

/** The verdict as an icon and a word, never a colour alone (UX 8): "✗ Wrong". */
export const Verdict = ({ verdict, className }: { verdict: CtVerdict; className?: string }) => {
    const Icon = VERDICT_ICON[verdict];
    return (
        <span className={cn("inline-flex items-center gap-1 text-sm font-semibold", VERDICT_TONE[verdict], className)}>
            <Icon aria-hidden="true" strokeWidth={3} className="h-3.5 w-3.5 shrink-0" />
            {VERDICT_WORDS[verdict].word}
        </span>
    );
};

/**
 * "Q 13  ✗ Wrong  58 s" — one line, the time pinned right so the column never
 * jumps. A row with nothing to open keeps the chevron's place empty, so its
 * time sits under every other row's.
 */
const Header = ({ q, chevron }: { q: CtReviewQuestion; chevron: ReactNode }) => {
    const time = questionTime(q);
    return (
        <span className="flex w-full items-center gap-3">
            <span className="w-12 shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums text-foreground">Q {q.number}</span>{" "}
            <span className="min-w-0 flex-1">
                <Verdict verdict={q.verdict} />
            </span>
            {time && " "}
            {time && (
                <span className="shrink-0 whitespace-nowrap text-[13px] font-medium tabular-nums text-muted-foreground">
                    <span className="sr-only">Time spent: </span>
                    {time}
                </span>
            )}
            {chevron}
        </span>
    );
};

const ReviewRow = ({ q, open, onOpenChange }: ReviewRowProps) => {
    const bodyId = useId();
    const question = q.available ? q.question : null;

    if (!question) {
        // What happened to it is said once, above the list (ReviewList).
        return (
            <li data-qid={q.id} className="px-3 py-3">
                <div className="flex min-h-6 items-center">
                    <Header q={q} chevron={<span aria-hidden="true" className="w-4 shrink-0" />} />
                </div>
                <p className="mt-1 text-sm leading-snug text-muted-foreground">{REMOVED_SHORT}</p>
            </li>
        );
    }

    const preview = buildQuestionPreview(question.text);
    const keyNote = keyChangedLine(q);
    const topic = question.topic?.topic ?? question.topic?.chapter ?? question.topic?.subject ?? null;

    return (
        <li data-qid={q.id} className={cn("bg-card", open && "bg-muted/20")}>
            <button
                type="button"
                data-review-row
                aria-expanded={open}
                aria-controls={bodyId}
                onClick={() => onOpenChange(!open)}
                className="flex w-full flex-col gap-1 px-3 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
                <span className="flex min-h-6 w-full items-center">
                    <Header
                        q={q}
                        chevron={
                            <ChevronDown
                                aria-hidden="true"
                                className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none", open && "rotate-180")}
                            />
                        }
                    />
                </span>{" "}
                {!open && (
                    <span
                        className={cn(
                            "line-clamp-2 break-words text-sm leading-snug text-foreground [&_.katex-display]:m-0 [&_.katex-display]:inline",
                            preview.isEmpty && "italic text-muted-foreground",
                        )}
                        dangerouslySetInnerHTML={{ __html: renderMathInText(preview.isEmpty ? previewFallbackLabel(preview) : preview.text) }}
                    />
                )}
            </button>
            {open && (
                <div id={bodyId} className="space-y-3 px-3 pb-4 duration-150 animate-in fade-in-0 motion-reduce:animate-none">
                    <QuestionBody question={question} passage="collapsed">
                        <VerdictOptions question={question} answer={q.answer?.a ?? null} correct={q.correct_answer} verdict={q.verdict} />
                    </QuestionBody>
                    {keyNote && (
                        <p className="rounded-lg bg-[hsl(38_92%_95%)] px-3 py-2 text-sm leading-snug text-[hsl(38_92%_30%)]">{keyNote}</p>
                    )}
                    {/* The topic and the paper on lines of their own: side by side, a wrapped
                        link left "Mirror Images ·" dangling at the end of the first line. */}
                    <div className="flex flex-col items-start text-sm text-muted-foreground">
                        {topic && <p className="font-medium text-foreground">{topic}</p>}
                        <a
                            href={ctRoutes.paper(question.source.exam_id)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-11 items-center gap-1 rounded-lg font-medium text-[#5B2FE3] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            {sourceLine(question.source)}
                            <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
                            <span className="sr-only">(opens in a new tab)</span>
                        </a>
                    </div>
                </div>
            )}
        </li>
    );
};

export default ReviewRow;
