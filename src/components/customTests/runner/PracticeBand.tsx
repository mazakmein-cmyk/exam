/**
 * PracticeBand — what practice mode says under a question once it has been
 * checked (UX 3.13):
 *
 *   right   ✓ Correct. 4 of 6 right so far.
 *   wrong   ✗ Not this time — the answer is (B) KRXVH.
 *           Coding-Decoding · SSC MTS Paper 1 2024 · Q 31      topic · source
 *   failed  Couldn't check — no connection. Your answer is saved.
 *           (Next question ›)                                           amber; the purple
 *                                         primary is "Try again", so the band does not repeat it
 *   refused the server will not take this answer: Something went wrong.
 *           (Next question ›) — no Try again, it would be refused again  amber
 *   gone    the paper left the bank mid-test: nothing to check  (Next question ›)
 *   hint    before the sitting's first check, one quiet line in the band's place:
 *           "Tap an answer, then Check answer to see if you're right." (UX 12 rule 8)
 *
 * Never colour alone: an icon (lucide Check / X, the size of the text), words
 * and colour each carry the verdict. The tints are written with the alpha
 * inside the colour (bg-[hsl(152_69%_31%/0.07)]): Tailwind draws nothing for
 * an opacity modifier on an arbitrary hsl() (bg-[hsl(…)]/[0.07]). It is
 * said by the runner's own live region, which is on the page before the
 * verdict lands (a status region that arrives already holding its words is
 * often not read out), so the band itself is not one. It rises 8 px and fades
 * in over 160 ms; under reduced motion it only fades, in 100 ms.
 */
import { Check, X } from "lucide-react";
import { Notice } from "@/components/customTests/kit";
import { renderMathInRichText } from "@/lib/renderMath";
import { cn } from "@/lib/utils";
import { RUNNER_COPY } from "./runnerText";
import type { KeyPart } from "./runnerText";

export type PracticeBandProps =
    | { phase: "right"; right: number; checked: number; source: string }
    | { phase: "wrong"; keyParts: KeyPart[]; typedKey: string | null; source: string }
    | { phase: "failed"; onNext: () => void }
    | { phase: "refused"; onNext: () => void }
    | { phase: "gone"; onNext: () => void }
    | { phase: "hint" };

// [animation-duration:…] rather than the duration utility with an arbitrary
// value: that one matches both transition-duration and tailwindcss-animate's
// animation-duration, and the build reports it as ambiguous.
const RISE =
    "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:[animation-duration:160ms] motion-reduce:animate-in motion-reduce:fade-in motion-reduce:duration-100";

const KeyText = ({ parts, typed }: { parts: KeyPart[]; typed: string | null }) => {
    if (typed !== null) return <span className="font-bold tabular-nums">{typed}</span>;
    return (
        <>
            {parts.map((part, i) => {
                const text = String(part.option ?? "").trim();
                return (
                    <span key={part.letter}>
                        {i > 0 && (i === parts.length - 1 ? " and " : ", ")}({part.letter})
                        {text && (
                            <>
                                {" "}
                                <span className="[&_p]:inline" dangerouslySetInnerHTML={{ __html: renderMathInRichText(part.option) }} />
                            </>
                        )}
                    </span>
                );
            })}
        </>
    );
};

const PracticeBand = (props: PracticeBandProps) => {
    if (props.phase === "hint") {
        // Where the verdict will land, before the sitting's first check: one quiet line, no box.
        return <p className="px-1 text-sm leading-snug text-muted-foreground">{RUNNER_COPY.practiceHint}</p>;
    }
    if (props.phase === "failed") {
        return (
            <div className={RISE}>
                <Notice
                    tone="amber"
                    text={RUNNER_COPY.checkFailed}
                    actions={[{ label: RUNNER_COPY.nextQuestion, onClick: props.onNext }]}
                />
            </div>
        );
    }
    if (props.phase === "refused") {
        return (
            <div className={RISE}>
                <Notice tone="amber" text={RUNNER_COPY.unexpected} actions={[{ label: RUNNER_COPY.nextQuestion, onClick: props.onNext }]} />
            </div>
        );
    }
    if (props.phase === "gone") {
        return (
            <div className={RISE}>
                <Notice tone="info" text={RUNNER_COPY.gone} actions={[{ label: RUNNER_COPY.nextQuestion, onClick: props.onNext }]} />
            </div>
        );
    }

    const right = props.phase === "right";
    const Mark = right ? Check : X;
    return (
        <div
            data-verdict={right ? "right" : "wrong"}
            className={cn(
                "flex gap-2.5 rounded-xl border px-4 py-3 text-sm leading-relaxed",
                right
                    ? "border-[hsl(152_69%_31%/0.3)] bg-[hsl(152_69%_31%/0.07)] text-[hsl(152_69%_22%)]"
                    : "border-[hsl(0_84%_60%/0.3)] bg-[hsl(0_84%_60%/0.06)] text-[hsl(0_72%_36%)]",
                RISE,
            )}
        >
            {/* The icon sits on the first line of text (leading-relaxed: 22.75 px), centred on it. */}
            <span
                aria-hidden="true"
                className={cn(
                    "mt-[3px] flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-white",
                    right ? "bg-[hsl(152_69%_31%)]" : "bg-[hsl(0_72%_45%)]",
                )}
            >
                <Mark strokeWidth={3.5} className="h-2.5 w-2.5" />
            </span>
            <div className="min-w-0 flex-1">
                <p className="font-semibold">
                    {right ? (
                        <>
                            Correct. <span className="tabular-nums">{props.right}</span> of <span className="tabular-nums">{props.checked}</span> right so far.
                        </>
                    ) : (
                        <>
                            Not this time — the answer is <KeyText parts={props.keyParts} typed={props.typedKey} />.
                        </>
                    )}
                </p>
                {props.source && <p className="mt-1 text-xs font-medium text-muted-foreground">{props.source}</p>}
            </div>
        </div>
    );
};

export default PracticeBand;
