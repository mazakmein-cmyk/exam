/**
 * QuestionBody — a bank question's content, drawn the way the mock simulator
 * draws it (ExamSimulator, the question card): the passage split off by
 * splitPassageContent, figures in the simulator's box through OptimizedImage
 * (lazy unless `priority`), the passage through renderMathInHtml and the
 * question through renderQuestionHtml, both of which sanitise. A student who
 * met a question in the list meets the same thing in the runner and the review.
 *
 * Two passage layouts:
 *   "full"       the simulator's: passage beside the question from 1024 px,
 *                above it below that. The runner.
 *   "collapsed"  "Passage · 64 words (Show)" above the question, opening in
 *                place. The question list and the review, where a passage
 *                repeated on every row of a set would bury the questions.
 *
 * The answer area goes in `children`, where the simulator puts its answer
 * input; `showOptions` instead lists the options read-only and lettered. A
 * CtQuestion carries no key, and nothing here could show one.
 */
import { useId, useState, type ReactNode } from "react";
import OptimizedImage from "@/components/OptimizedImage";
import { getQuestionTypeInfo, renderQuestionHtml, splitPassageContent } from "@/lib/questionContent";
import { renderMathInHtml } from "@/lib/renderMath";
import { cn } from "@/lib/utils";
import type { CtAnswerFamily, CtQuestion } from "@/lib/customTests/types";
import OptionContent from "./OptionContent";
import { displayOptions, formatCount, optionGridClass, optionImage, optionLetter } from "./helpers";

export type QuestionBodyProps = {
    question: Pick<CtQuestion, "text" | "image_url" | "image_urls" | "options" | "option_image_urls" | "family">;
    passage?: "full" | "collapsed";
    /** List the options read-only, lettered (A)–(D). */
    showOptions?: boolean;
    /** The question-type chip ("Single choice") with its one-line explanation. */
    showType?: boolean;
    /** The question on screen first: its figures load at once instead of lazily. */
    priority?: boolean;
    /** The answer area: AnswerInput in the runner, VerdictOptions after grading. */
    children?: ReactNode;
    className?: string;
};

const TYPE_LABEL: Record<CtAnswerFamily, string> = {
    single: "Single choice",
    multi: "Multiple choice",
    numeric: "Numeric",
    text: "Short answer",
};
/** The stored answer_type each family stands for, for getQuestionTypeInfo's wording. */
const TYPE_KEY: Record<CtAnswerFamily, string> = { single: "single", multi: "multi", numeric: "numeric", text: "text" };

// break-words and the scrolling maths/tables keep a long word, a wide equation
// or a table inside a 320 px screen instead of widening the page.
const PROSE =
    "min-w-0 break-words text-foreground whitespace-pre-wrap prose prose-sm max-w-none dark:prose-invert [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden [&_table]:block [&_table]:max-w-full [&_table]:overflow-x-auto [&_img]:max-w-full";

/** Words in a passage, for "Passage · 64 words". Tags and entities are not words. */
function countWords(html: string): number {
    return html
        .replace(/<[^>]+>/g, " ")
        .replace(/&[#a-z0-9]+;/gi, " ")
        .split(/\s+/)
        .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

const Figure = ({ src, alt, tall, priority }: { src: string; alt: string; tall: boolean; priority: boolean }) => (
    <div className="flex justify-center rounded-lg border bg-slate-50 p-4">
        <OptimizedImage
            src={src}
            alt={alt}
            priority={priority}
            className={cn("h-auto max-w-full rounded-md object-contain", tall ? "max-h-[400px]" : "max-h-[300px]")}
        />
    </div>
);

const QuestionBody = ({
    question,
    passage = "full",
    showOptions = false,
    showType = false,
    priority = false,
    children,
    className,
}: QuestionBodyProps) => {
    const [passageOpen, setPassageOpen] = useState(false);
    const passageId = useId();
    const { hasPassage, passageHtml, passageImageUrl, questionHtml } = splitPassageContent(question.text);
    const images = question.image_urls && question.image_urls.length > 0 ? question.image_urls : question.image_url ? [question.image_url] : [];
    const split = hasPassage && passage === "full";
    const passageWords = hasPassage ? countWords(passageHtml) : 0;

    const options = displayOptions(question.options);
    const typeInfo = getQuestionTypeInfo(TYPE_KEY[question.family], options.length > 0);

    const figures = images.length > 0 && (
        <div className="flex flex-col gap-4">
            {images.map((url, i) => (
                <Figure
                    key={`${i}-${url}`}
                    src={url}
                    alt={images.length > 1 ? `Question figure ${i + 1}` : "Question figure"}
                    tall={!split}
                    priority={priority}
                />
            ))}
        </div>
    );

    // Without a passage, splitPassageContent hands the whole text back as questionHtml.
    const questionText = questionHtml ? (
        <div className={PROSE} dir="auto" dangerouslySetInnerHTML={{ __html: renderQuestionHtml(questionHtml) }} />
    ) : null;

    const optionList = showOptions && options.length > 0 && (
        <ol aria-label="Options" className={cn("grid gap-x-4 gap-y-1", optionGridClass(options, question.option_image_urls))}>
            {/* Read-only, so drawn as a list, not as the runner's tappable rows. */}
            {options.map((option, i) => (
                <li key={i} className="flex items-start gap-3 py-1.5">
                    <span aria-hidden="true" className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">
                        {optionLetter(i)}
                    </span>
                    <span className="sr-only">Option {optionLetter(i)}:</span>
                    <OptionContent option={option} imageUrl={optionImage(question.option_image_urls, i)} letter={optionLetter(i)} />
                </li>
            ))}
        </ol>
    );

    const answerArea = (optionList || children) && (
        <div className="mt-4 space-y-3 border-t pt-4">
            {optionList}
            {children}
        </div>
    );

    const typeChip = showType && (
        <p className="flex">
            <span
                className="inline-flex select-none items-center rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary"
                title={typeInfo.description}
            >
                {TYPE_LABEL[question.family]}
                <span className="sr-only">. {typeInfo.description}</span>
            </span>
        </p>
    );

    const passageBody = (
        <>
            {passageImageUrl && <Figure src={passageImageUrl} alt="Passage" tall priority={priority} />}
            {passageHtml && <div className={PROSE} dir="auto" dangerouslySetInnerHTML={{ __html: renderMathInHtml(passageHtml) }} />}
        </>
    );

    if (split) {
        return (
            <div className={cn("space-y-4", className)}>
                {typeChip}
                <div className="flex flex-col gap-6 lg:flex-row">
                    <div className="space-y-4 lg:w-1/2 lg:border-r lg:pr-6">
                        <p className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Passage</p>
                        {passageBody}
                    </div>
                    <div className="space-y-4 lg:w-1/2">
                        <p className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Question</p>
                        {figures}
                        {questionText}
                        {answerArea}
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className={cn("space-y-4", className)}>
            {typeChip}
            {hasPassage && (
                <div className="rounded-xl border border-border/60 bg-muted/30">
                    <div className="flex min-h-11 items-center justify-between gap-3 pl-3.5 pr-1">
                        <p className="text-sm font-medium text-muted-foreground">
                            Passage · {passageWords === 1 ? "1 word" : `${formatCount(passageWords)} words`}
                        </p>
                        <button
                            type="button"
                            aria-expanded={passageOpen}
                            aria-controls={passageId}
                            onClick={() => setPassageOpen((open) => !open)}
                            className="h-11 rounded-lg px-3 text-sm font-semibold text-[#5B2FE3] transition-colors hover:bg-[#6C3EF4]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            {passageOpen ? "Hide" : "Show"}
                        </button>
                    </div>
                    <div id={passageId} hidden={!passageOpen} className="space-y-4 border-t border-border/60 p-3.5">
                        {passageOpen && passageBody}
                    </div>
                </div>
            )}
            {figures}
            {questionText}
            {answerArea}
        </div>
    );
};

export default QuestionBody;
