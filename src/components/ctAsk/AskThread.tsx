/**
 * AskThread — the conversation of "Create custom test with AI" (plan 9.2):
 * the opening, the student's messages and taps, the window's short lines, and
 * "Reading what you typed…" while a message is read.
 *
 * A polite live region (role="log"), so a screen reader hears each reply.
 * Masked for Clarity (data-clarity-mask): it holds what the student typed.
 * Past replies keep their lines and their question. The latest reply alone
 * carries, right under its lines, the extra answers its lines offer ("Add all
 * of …" under the "Only N" line, "Use Practice mode" under the explain line),
 * then the test so far, then its question; the question's own answers are
 * drawn once, under the thread (AskAnswers). So nothing of an old reply can be
 * tapped; nor can the examples of an opening whose exam is no longer the one
 * asked about (they are back after an Undo to that exam). The newest reply
 * also says, hidden from sight, the summary card's line and the question's
 * note, which are drawn under the thread, outside the live region, while they
 * are on screen. The helpline number in the distress line is a link that calls it;
 * no other line holds a link. Every word comes from ask/copy.ts.
 */
import { forwardRef } from "react";
import {
    endingDistress,
    HELPLINE_NUMBER,
    linkAgain,
    offerLabel,
    readingNow,
    readingSlow,
    troubleLine,
    windowLogLabel,
} from "@/lib/customTests/ask/copy";
import type { AskOffer } from "@/lib/customTests/ask/types";
import type { AskThreadItem } from "@/lib/customTests/ask/turn";
import AskOpening, { AskIntro } from "./AskOpening";
import { OneTap } from "./AskAnswers";

export type AskThreadProps = {
    thread: AskThreadItem[];
    busy: boolean;
    slow: boolean;
    canSend: boolean;
    /**
     * The exam the conversation is about now (its category key). An opening of another exam keeps its words
     * but not its examples: they were made for that exam, and a tap would be read against this one.
     */
    exam: string | null;
    /** "The test so far" under the reply with this id (the last one, after a message or a tap). */
    soFar: { id: number; line: string } | null;
    /** The summary card's line, said (not shown) in the reply with this id: the newest, while the card is on screen. */
    summary: { id: number; line: string } | null;
    /** The open question's note, said (not shown) after the question in the reply with this id: the newest. */
    note: { id: number; line: string } | null;
    /** The extra answers of the latest view, under the reply with this id (the latest reply); null while busy. */
    extras: { id: number; offers: AskOffer[] } | null;
    /** An example tapped in the opening: it is sent as typed. */
    onExample: (text: string) => void;
    /** An extra answer tapped. */
    onTap: (offers: AskOffer[]) => void;
};

/** Long names and typed text wrap inside a 360 px screen instead of widening it. */
const WRAP = "whitespace-pre-wrap break-words [overflow-wrap:anywhere]";

const HELPLINE_LINK =
    "rounded-sm font-semibold text-[#6C3EF4] underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

const Mine = ({ children }: { children: string }) => (
    <div className="flex justify-end">
        <p className={`max-w-[85%] rounded-2xl rounded-br-md bg-[#6C3EF4]/10 px-3 py-2 text-sm leading-relaxed text-foreground ${WRAP}`}>{children}</p>
    </div>
);

/** One line of a reply. In the distress reply the helpline's number is a link that calls it; the text is the line, unchanged. */
const Line = ({ text, distress }: { text: string; distress: boolean }) => {
    const at = distress && text === endingDistress ? text.indexOf(HELPLINE_NUMBER) : -1;
    if (at < 0) {
        return (
            <p className={WRAP} data-ask-line="">
                {text}
            </p>
        );
    }
    return (
        <p className={WRAP} data-ask-line="">
            {text.slice(0, at)}
            <a href={`tel:${HELPLINE_NUMBER}`} className={HELPLINE_LINK}>
                {HELPLINE_NUMBER}
            </a>
            {text.slice(at + HELPLINE_NUMBER.length)}
        </p>
    );
};

const AskThread = forwardRef<HTMLDivElement, AskThreadProps>(({ thread, busy, slow, canSend, exam, soFar, summary, note, extras, onExample, onTap }, ref) => (
    <div
        ref={ref}
        role="log"
        aria-live="polite"
        aria-label={windowLogLabel}
        data-clarity-mask="true"
        tabIndex={-1}
        className="space-y-4 focus:outline-none"
    >
        {thread.map((item) => {
            switch (item.kind) {
                case "opening":
                    return (
                        <AskOpening
                            key={item.id}
                            exam={item.exam}
                            examples={item.exam.category === exam ? item.examples : null}
                            intro={item.intro}
                            canSend={canSend}
                            onExample={onExample}
                        />
                    );
                case "intro":
                    return <AskIntro key={item.id} />;
                case "student":
                    return <Mine key={item.id}>{item.text}</Mine>;
                case "tap":
                    return <Mine key={item.id}>{item.offers.map((o) => offerLabel(o)).join(", ")}</Mine>;
                case "undo":
                    return <Mine key={item.id}>{linkAgain}</Mine>;
                case "trouble":
                    return (
                        <p key={item.id} className={`text-sm leading-relaxed text-foreground ${WRAP}`}>
                            {troubleLine(item.exam?.name ?? null)}
                        </p>
                    );
                case "reply": {
                    const v = item.view;
                    const line = soFar && soFar.id === item.id ? soFar.line : null;
                    const said = summary && summary.id === item.id ? summary.line : null;
                    const noted = note && note.id === item.id ? note.line : null;
                    const more = extras && extras.id === item.id && extras.offers.length > 0 ? extras.offers : null;
                    const distress = v.ending === "distress";
                    return (
                        // `relative`: the hidden copies below (sr-only, absolutely placed) are held inside the reply.
                        // Without it they were placed against the panel and made it overflow (289 px on the keyboard
                        // screenshot), where a screen reader moving to them could scroll the whole panel.
                        <div key={item.id} className="relative space-y-2 text-sm leading-relaxed text-foreground" data-ask-reply="">
                            {v.lines.map((l, i) => (
                                <Line key={i} text={l} distress={distress} />
                            ))}
                            {more && (
                                <div className="pt-1" data-ask-extras="">
                                    <OneTap offers={more} onTap={onTap} />
                                </div>
                            )}
                            {line && (
                                <p className={`text-[13px] font-medium text-muted-foreground ${WRAP}`} data-ask-so-far="">
                                    {line}
                                </p>
                            )}
                            {v.question?.text && (
                                <p className={`font-semibold ${WRAP}`} data-ask-question="">
                                    {v.question.text}
                                </p>
                            )}
                            {/* The note and the card are drawn under the thread, outside the live region: their words
                                are said here too, hidden from sight, so a screen reader hears them with the reply. */}
                            {noted && (
                                <p className="sr-only" data-ask-note-said="">
                                    {noted}
                                </p>
                            )}
                            {said && (
                                <p className="sr-only" data-ask-summary-said="">
                                    {said}
                                </p>
                            )}
                        </div>
                    );
                }
            }
            return null;
        })}
        {busy && (
            <p className="text-sm text-muted-foreground" data-ask-reading="">
                {slow ? readingSlow : readingNow}
            </p>
        )}
    </div>
));
AskThread.displayName = "AskThread";

export default AskThread;
