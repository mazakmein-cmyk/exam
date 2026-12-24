/**
 * OptionContent — one answer option's text and picture, drawn exactly as the
 * mock simulator draws them (ExamSimulator renderAnswerInput): the text through
 * renderMathInRichText, which takes both plain and editor-made options, and
 * the option image under it. Shared by the answer control, the graded rows and
 * the read-only list, so an option looks the same before and after grading.
 *
 * Spans throughout: it sits inside a <label>, where only phrasing content is
 * allowed.
 */
import { renderMathInRichText } from "@/lib/renderMath";

export type OptionContentProps = {
    option: unknown;
    imageUrl: string | null;
    /** For the image's alt text: "Option B". */
    letter: string;
};

const OptionContent = ({ option, imageUrl, letter }: OptionContentProps) => (
    <span className="block min-w-0 flex-1 break-words [overflow-wrap:anywhere] pt-0.5 text-[15px] leading-6 text-foreground [&_p]:my-0" dir="auto">
        {String(option ?? "").trim() !== "" && (
            <span dangerouslySetInnerHTML={{ __html: renderMathInRichText(option) }} />
        )}
        {imageUrl && (
            <img
                src={imageUrl}
                alt={`Option ${letter}`}
                loading="lazy"
                decoding="async"
                className="mt-1 block max-h-32 max-w-full rounded-md border border-border/60"
            />
        )}
    </span>
);

export default OptionContent;
