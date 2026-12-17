/**
 * AskAnswers — what can be tapped now, under the thread (contract 8; plan
 * 9.2, 11): the answers of the open question (one tap; or, where the question
 * takes several — "What do you want to practise?", "Which one?" — tick
 * several and send them with one button, which stays in view at the bottom of
 * the thread once anything is ticked), the line under them, the summary card
 * with "See your test →", Skip, the links (the mock library, My tests, Log in)
 * and "Undo that". The extra answers (Add all of …, Use Practice mode, …) are
 * not here: AskThread draws them under the reply line they belong to.
 *
 * Drawn from the session's latest view only, so an old question's answers can
 * never be tapped. Each answer says what it does (copy.ts offerLabel); long
 * topic names wrap inside a 360 px screen. Every word comes from ask/copy.ts.
 */
import { useState } from "react";
import {
    answersTicked,
    linkAgain,
    linkLibrary,
    linkLogin,
    linkMyTests,
    offerLabel,
    summarySkip,
} from "@/lib/customTests/ask/copy";
import type { AskLink, AskOffer } from "@/lib/customTests/ask/types";
import type { AskTalkView } from "@/lib/customTests/ask/talk";
import AskSummary from "./AskSummary";

export type AskAnswersProps = {
    view: AskTalkView;
    keyboard: boolean;
    onTap: (offers: AskOffer[]) => void;
    onUndo: () => void;
    onSkip: () => void;
    onSee: () => void;
    onLink: (link: AskLink) => void;
};

const WRAP = "break-words [overflow-wrap:anywhere]";

const ANSWER =
    "flex min-h-11 w-full items-center rounded-xl border border-[#6C3EF4]/30 bg-background px-3 py-2 text-left text-sm font-medium text-foreground " +
    "transition-colors duration-150 motion-reduce:transition-none [@media(hover:hover)]:hover:bg-[#6C3EF4]/5 " +
    `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${WRAP}`;

const LINK =
    "inline-flex min-h-11 items-center rounded-lg px-1 text-left text-sm font-semibold text-[#6C3EF4] underline-offset-4 hover:underline " +
    `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${WRAP}`;

const LINK_WORDS: Record<AskLink, string> = { library: linkLibrary, my_tests: linkMyTests, login: linkLogin };

/** Several to tick, then one button that sends what is ticked. "Everything" stays one tap. */
const TickList = ({ offers, onTap }: { offers: AskOffer[]; onTap: (offers: AskOffer[]) => void }) => {
    const [ticked, setTicked] = useState<number[]>([]);
    const toggle = (i: number) => setTicked((t) => (t.includes(i) ? t.filter((x) => x !== i) : [...t, i]));
    const chosen = offers.filter((_, i) => ticked.includes(i));
    return (
        <div className="space-y-2">
            <ul className="space-y-2">
                {offers.map((offer, i) => {
                    const label = offerLabel(offer);
                    if (offer.kind === "everything") {
                        return (
                            <li key={i}>
                                <button type="button" className={ANSWER} onClick={() => onTap([offer])}>
                                    {label}
                                </button>
                            </li>
                        );
                    }
                    return (
                        <li key={i}>
                            <label className={`${ANSWER} cursor-pointer gap-3 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring`}>
                                <input
                                    type="checkbox"
                                    className="h-5 w-5 shrink-0 accent-[#6C3EF4]"
                                    checked={ticked.includes(i)}
                                    onChange={() => toggle(i)}
                                />
                                <span className={WRAP}>{label}</span>
                            </label>
                        </li>
                    );
                })}
            </ul>
            {chosen.length > 0 && (
                // Always in view once anything is ticked: it sticks to the bottom edge of the thread's scrolling
                // area over the answers above it (the window's own background, a band of it above and below),
                // and sits in its own place under the list once the end of the list is in view, so it never
                // covers the last answer.
                <div className="sticky bottom-0 z-10 bg-background pb-2 pt-2" data-ask-ticked-send="">
                    <button
                        type="button"
                        className="flex min-h-11 w-full items-center justify-center rounded-xl bg-[#6C3EF4] px-4 py-2 text-sm font-semibold text-white hover:bg-[#5B2FE3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                        onClick={() => onTap(chosen)}
                    >
                        {answersTicked(chosen.length)}
                    </button>
                </div>
            )}
        </div>
    );
};

/** One tap per answer. Also the extra answers, which AskThread draws under the reply they belong to. */
export const OneTap = ({ offers, onTap }: { offers: AskOffer[]; onTap: (offers: AskOffer[]) => void }) => (
    <ul className="space-y-2">
        {offers.map((offer, i) => (
            <li key={i}>
                <button type="button" className={ANSWER} onClick={() => onTap([offer])}>
                    {offerLabel(offer)}
                </button>
            </li>
        ))}
    </ul>
);

const AskAnswers = ({ view, keyboard, onTap, onUndo, onSkip, onSee, onLink }: AskAnswersProps) => {
    const q = view.question;
    const offers = q?.offers ?? [];
    const has = offers.length || q?.note || view.summary || view.skip || view.links.length || view.undo;
    if (!has) return null;
    return (
        <div className="mt-4 space-y-3" data-ask-answers="">
            {offers.length > 0 &&
                (q?.many ? (
                    // A new question (or new answers) starts with nothing ticked.
                    <TickList key={JSON.stringify([q.id, offers])} offers={offers} onTap={onTap} />
                ) : (
                    <OneTap offers={offers} onTap={onTap} />
                ))}
            {q?.note && <p className={`text-sm text-muted-foreground ${WRAP}`}>{q.note}</p>}
            {view.summary && <AskSummary line={view.summary} keyboard={keyboard} onSee={onSee} />}
            {(view.skip || view.links.length > 0 || view.undo) && (
                <div className="flex flex-wrap items-center gap-x-4">
                    {view.skip && (
                        <button type="button" className={LINK} onClick={onSkip}>
                            {summarySkip}
                        </button>
                    )}
                    {view.links.map((link) => (
                        <button key={link} type="button" className={LINK} onClick={() => onLink(link)}>
                            {LINK_WORDS[link]}
                        </button>
                    ))}
                    {view.undo && (
                        <button type="button" className={LINK} onClick={onUndo}>
                            {linkAgain}
                        </button>
                    )}
                </div>
            )}
        </div>
    );
};

export default AskAnswers;
