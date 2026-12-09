/**
 * TestHistory — the test page's two lists (UX 3.10):
 *
 *   Your results                                 every sitting, newest first
 *    Try 2 · Today                             ›  a finished one links to its result
 *    ✓ 17 correct  ✗ 5 wrong  – 3 skipped · took 21:40
 *    Try 3 · In progress · Today                  an open one does not: it has no result yet
 *   What's in it
 *    Coding-Decoding 6 Q · Series 7 Q · +5 more
 *
 * Section 12: every number says what it counts. "#2" became "Try 2", the
 * marks carry their words ("17 correct"), the time spent says "took" (a bare
 * "21:40" read as the time of day), and a topic's count carries "Q".
 *
 * Results stay listed even when every question has left the bank: past
 * results keep their numbers (plan section 1).
 */
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronRight, Minus, X } from "lucide-react";
import { fmtClock, fmtInt, fmtWhen, keepTogether } from "@/lib/customTests/format";
import { ctRoutes } from "@/lib/customTests/routes";
import type { CtAttemptRow } from "@/lib/customTests/types";
import { contentsPreview, tryLabel } from "./testModel";

const ROW = "flex min-h-14 items-center gap-3 px-4 py-3";

/** One count with its mark and its word: "✓ 17 correct", the mark a lucide icon (amendment 15). */
const Count = ({ icon, n, word, tone }: { icon: "right" | "wrong" | "skipped"; n: number; word: string; tone: string }) => {
    const Icon = icon === "right" ? Check : icon === "wrong" ? X : Minus;
    return (
        <span className={`inline-flex items-center gap-1 whitespace-nowrap ${tone}`}>
            <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" strokeWidth={2.5} />
            <span className="tabular-nums">
                {fmtInt(n)} {word}
            </span>
        </span>
    );
};

export const TestResults = ({ attempts }: { attempts: CtAttemptRow[] }) => {
    if (attempts.length === 0) return null;
    return (
        <section aria-labelledby="ct-results" className="space-y-3">
            <h2 id="ct-results" className="text-base font-bold tracking-tight text-foreground">
                Your results
            </h2>
            <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60 bg-card">
                {attempts.map((a) => {
                    const no = <span className="font-semibold tabular-nums text-foreground">{keepTogether(tryLabel(a.attempt_no))}</span>;
                    if (!a.submitted_at) {
                        return (
                            <li key={a.id} className={`${ROW} text-[13px] text-muted-foreground`}>
                                <span>
                                    {no} · In progress · {fmtWhen(a.started_at)}
                                </span>
                            </li>
                        );
                    }
                    const time = fmtClock(a.time_spent_seconds ?? 0);
                    const when = fmtWhen(a.submitted_at);
                    // Said as one line: "Try 2 · Today · 17 correct, 5 wrong, 3 skipped · took 21:40" (the result's words).
                    const name = `${tryLabel(a.attempt_no)} · ${when} · ${fmtInt(a.correct ?? 0)} correct, ${fmtInt(a.wrong ?? 0)} wrong, ${fmtInt(a.skipped ?? 0)} skipped · took ${time}`;
                    return (
                        <li key={a.id}>
                            <Link
                                to={ctRoutes.result(a.id)}
                                aria-label={name}
                                className={`${ROW} transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring`}
                            >
                                {/* "Try 2 · Today" over the counts with their words; "took 21:40" moves to a line of its own whole on a narrow phone. */}
                                <span className="min-w-0 flex-1 space-y-1 text-[13px] text-muted-foreground">
                                    <span className="block">
                                        {no} · {when}
                                    </span>
                                    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                                        <Count icon="right" n={a.correct ?? 0} word="correct" tone="text-[hsl(152_69%_28%)]" />
                                        <Count icon="wrong" n={a.wrong ?? 0} word="wrong" tone="text-[hsl(0_72%_42%)]" />
                                        <Count icon="skipped" n={a.skipped ?? 0} word="skipped" tone="text-muted-foreground" />
                                        <span className="whitespace-nowrap tabular-nums">took {time}</span>
                                    </span>
                                </span>
                                <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
                            </Link>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
};

export const TestContents = ({ contents }: { contents: { name: string; n: number }[] }) => {
    const [all, setAll] = useState(false);
    const firstMore = useRef<HTMLLIElement>(null);
    // "+5 more" goes away once pressed: focus moves to the first topic it
    // showed, rather than falling to the page's top.
    const opened = useRef(false);
    useEffect(() => {
        if (!all || !opened.current) return;
        opened.current = false;
        firstMore.current?.focus();
    }, [all]);
    if (contents.length === 0) return null;
    const shownFirst = contentsPreview(contents).items.length;
    const { items, more } = all ? { items: contents, more: 0 } : contentsPreview(contents);
    return (
        <section aria-labelledby="ct-contents" className="space-y-3">
            <h2 id="ct-contents" className="text-base font-bold tracking-tight text-foreground">
                What's in it
            </h2>
            <ul className="flex flex-wrap gap-2">
                {items.map((c, i) => (
                    <li
                        key={c.name}
                        ref={all && i === shownFirst ? firstMore : undefined}
                        tabIndex={all && i === shownFirst ? -1 : undefined}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border/60 bg-card px-3 text-[13px] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        {c.name}
                        <span className="whitespace-nowrap text-xs font-medium tabular-nums text-muted-foreground">{keepTogether(`${fmtInt(c.n)} Q`)}</span>
                    </li>
                ))}
                {more > 0 && (
                    <li>
                        <button
                            type="button"
                            onClick={() => {
                                opened.current = true;
                                setAll(true);
                            }}
                            className="inline-flex h-11 items-center rounded-full px-3 text-[13px] font-semibold text-[#5B2FE3] hover:bg-[#6C3EF4]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            +{fmtInt(more)} more
                        </button>
                    </li>
                )}
            </ul>
        </section>
    );
};
