/**
 * AnswerOptionLabel — one answer option as the student sees it, for the places
 * a creator PICKS an option: the correct-answer controls in the question form,
 * on the question row and in the Answer Key popup, and the snip-to-option list.
 *
 * Those lists used to print the option's source ("$\frac{1}{2}$"). The source
 * belongs only in the option's own editor; everywhere it is being chosen it
 * goes through renderMathInRichText, the renderer the exam screen uses (and
 * the one that sanitizes).
 *
 * Spans throughout: it sits inside <label>, <button> and Radix's ItemText.
 */
import { isRichTextEmpty } from "@/lib/richText";
import { renderMathInRichText } from "@/lib/renderMath";
import { cn } from "@/lib/utils";

type AnswerOptionLabelProps = {
    option: unknown;
    imageUrl?: string | null;
    /** What the option is called beside its content: "A.". */
    marker?: string;
    /** Shown when the option has neither text nor a picture. */
    emptyLabel?: string;
    className?: string;
};

const AnswerOptionLabel = ({ option, imageUrl, marker, emptyLabel, className }: AnswerOptionLabelProps) => {
    const hasText = !isRichTextEmpty(option);
    return (
        <span className={cn("flex min-w-0 items-start gap-1.5 text-left leading-6", className)}>
            {marker && <span className="shrink-0">{marker}</span>}
            <span className="block min-w-0 flex-1 break-words [overflow-wrap:anywhere] [&_p]:my-0" dir="auto">
                {hasText && <span dangerouslySetInnerHTML={{ __html: renderMathInRichText(option) }} />}
                {imageUrl && (
                    <img
                        src={imageUrl}
                        alt={hasText ? "" : "Option picture"}
                        className="my-0.5 block max-h-20 max-w-full rounded-md border border-border/60"
                    />
                )}
                {!hasText && !imageUrl && emptyLabel}
            </span>
        </span>
    );
};

export default AnswerOptionLabel;
