/**
 * TestCard — one saved test in "My custom tests" (UX 3.2). It shows and asks;
 * the hub does: every button calls onAction, nothing here fetches or navigates.
 *
 *   SSC MTS · Percentage, Ratio · 25 Q             ⋯   name (2 lines), menu
 *   Exam mode · 25 min · taken 2 times                  meta
 *   Last try: 17 of 25 right · Tue 2 Dec                last result
 *   (Same questions again) (New questions)
 *
 * Buttons by state: never taken → Start test; a sitting open → Resume (with
 * how far it got); taken → "Same questions again" + "New questions". Some
 * questions gone → badge "23 of 25 available"; all gone → badge "No questions
 * left" and only "New questions" / "Delete". `missing` is null on older
 * tests (the list computes it for the 30 most recent only): no badge then.
 *
 * Section 12 of the UX spec: the words are the test page's own ("Start test",
 * "Exam mode", "New questions" — one name for one action everywhere; the
 * all-gone "Build one like this" was the same link under a second name), and
 * the last result is one plain sentence with its unit ("17 of 25 right"), not
 * three bare numbers behind marks a first-timer has to decode.
 *
 * Every button on a card is an outline: the hub's one filled purple button is
 * "Build a test" (or Continue's Resume). Ten purple Starts in a grid gave the
 * eye nowhere to land. Start and Resume carry the brand colour in their
 * outline; the two "again" buttons are the plain house outline.
 *
 * Rhythm on a 4 px grid: 16 padding, the title's 24 px line, 4 to the meta's
 * 20 px lines, 12 to a badge, 16 to the buttons. The ⋯ menu sits in the
 * corner on its own (absolute), so its 44 px target no longer sets the title
 * row's height (it held one-line titles 26 px above their meta line).
 *
 * The name is the card's link (a stretched button: tapping anywhere outside
 * the buttons opens the test page), so the card has one tab stop for "open"
 * and the buttons keep their own. It wraps balanced, at words only, and its
 * count keeps its unit ("25 Q" never leaves the Q alone on a line).
 */
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { fmtInt, keepTogether } from "@/lib/customTests/format";
import { displayName } from "@/lib/customTests/names";
import type { CtTestSummary } from "@/lib/customTests/types";
import { formatDayDate, openTry, takenLine, testMinutes } from "./helpers";

export type TestCardAction = "open" | "start" | "resume" | "again" | "recipe" | "share" | "rename" | "delete" | "buildLike";

export type TestCardProps = {
    test: CtTestSummary;
    onAction: (action: TestCardAction, test: CtTestSummary) => void;
    /** Sharing is switched off: no Share in the menu. */
    sharing?: boolean;
    /** No new tests left today: "New questions" is off. */
    newTestsBlocked?: boolean;
    /** The action in flight, drawn busy and not pressable twice. */
    busy?: TestCardAction | null;
    className?: string;
};

/** The house outline, two lines allowed, a 44 px floor; the shadcn hover only where a pointer hovers. */
const OUTLINE =
    "h-auto min-h-11 whitespace-normal rounded-xl px-3 py-2 text-[13px] font-semibold leading-tight [text-wrap:balance] hover:bg-background hover:text-foreground [@media(hover:hover)]:hover:bg-muted";
/** Start and Resume: still an outline, in the brand colour. */
const ACCENT = "border-[#6C3EF4]/40 text-[#5B2FE3] hover:text-[#5B2FE3] [@media(hover:hover)]:hover:bg-[#6C3EF4]/[0.06]";
const DANGER = "text-[hsl(0_72%_42%)] hover:text-[hsl(0_72%_42%)]";
/** Two buttons side by side from 360 px; stacked on a 320 px phone, where each half held one word a line. */
const PAIR = "grid grid-cols-1 gap-2 min-[360px]:grid-cols-2";
/**
 * "Same questions again" with the place it may break: on a narrow card it takes two lines, "Same questions / again" —
 * never "Same / questions again".
 */
const SAME_AGAIN = (
    <span>
        <span className="whitespace-nowrap">Same questions</span> again
    </span>
);
const NEW_QUESTIONS = <span className="whitespace-nowrap">New questions</span>;
/** "17 of 25 correct": the questions asked last time and how many were correct (the result's word, UX 12 rule 2). */
const lastRight = (last: { correct: number; wrong: number; skipped: number }) =>
    `${fmtInt(last.correct)} of ${fmtInt(last.correct + last.wrong + last.skipped)} correct`;
const AMBER_BADGE = "border-[hsl(38_92%_80%)] bg-[hsl(38_92%_95%)] text-[hsl(38_92%_30%)]";

const TestCard = ({ test, onAction, sharing = true, newTestsBlocked = false, busy = null, className }: TestCardProps) => {
    const act = (action: TestCardAction) => () => onAction(action, test);
    const minutes = testMinutes(test);
    const name = test.shared_by ? `From ${test.shared_by} · ${test.name}` : test.name;
    const meta = [test.mode === "practice" ? "Practice mode" : "Exam mode", minutes ? `${minutes} min` : "No timer", takenLine(test.attempts)].join(" · ");
    const missing = test.missing ?? 0;
    const allGone = test.missing !== null && test.question_count > 0 && missing >= test.question_count;
    const someGone = !allGone && missing > 0;

    let buttons;
    if (allGone) {
        buttons = (
            <div className={PAIR}>
                <Button type="button" variant="outline" className={OUTLINE} disabled={newTestsBlocked || busy !== null} onClick={act("buildLike")}>
                    {NEW_QUESTIONS}
                </Button>
                <Button type="button" variant="outline" className={cn(OUTLINE, DANGER)} disabled={busy !== null} onClick={act("delete")}>
                    Delete
                </Button>
            </div>
        );
    } else if (test.active) {
        buttons = (
            <div className="flex items-center justify-between gap-3">
                <p className="text-[13px] leading-5 tabular-nums text-muted-foreground">
                    {keepTogether(`${openTry(test)?.answered ?? 0} of ${openTry(test)?.total ?? 0} answered`)}
                </p>
                <Button type="button" variant="outline" className={cn(OUTLINE, ACCENT, "px-5")} disabled={busy !== null} aria-busy={busy === "resume" || undefined} onClick={act("resume")}>
                    Resume
                </Button>
            </div>
        );
    } else if (test.last) {
        buttons = (
            <div className={PAIR}>
                <Button type="button" variant="outline" className={OUTLINE} disabled={busy !== null} aria-busy={busy === "again" || undefined} onClick={act("again")}>
                    {SAME_AGAIN}
                </Button>
                <Button type="button" variant="outline" className={OUTLINE} disabled={newTestsBlocked || busy !== null} onClick={act("recipe")}>
                    {NEW_QUESTIONS}
                </Button>
            </div>
        );
    } else {
        buttons = (
            <Button type="button" variant="outline" className={cn(OUTLINE, ACCENT, "w-full")} disabled={busy !== null} aria-busy={busy === "start" || undefined} onClick={act("start")}>
                Start test
            </Button>
        );
    }

    return (
        <article
            className={cn(
                "relative flex min-w-0 flex-col rounded-xl border border-border/60 bg-card p-4 transition-all duration-200 motion-reduce:transition-none",
                "[@media(hover:hover)]:hover:-translate-y-0.5 [@media(hover:hover)]:hover:shadow-lg [@media(hover:hover)]:hover:shadow-black/5 motion-reduce:hover:translate-y-0",
                className,
            )}
        >
            {/* pr-9 keeps the title clear of the corner menu. */}
            <div className="pr-9">
                <h3 className="text-base font-bold leading-6 text-foreground">
                    <button
                        type="button"
                        onClick={act("open")}
                        className="-my-2.5 block w-full py-2.5 text-left break-words [text-wrap:balance] after:absolute after:inset-0 after:rounded-xl after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
                    >
                        {displayName(name, test.categories)}
                    </button>
                </h3>
                <div className="mt-1 text-[13px] leading-5 text-muted-foreground">
                    <p>{keepTogether(meta)}</p>
                    {test.last && (
                        <p className="tabular-nums">
                            {keepTogether(`Last try: ${lastRight(test.last)}`)}{" "}
                            <span className="whitespace-nowrap">· {formatDayDate(test.last.submitted_at)}</span>
                        </p>
                    )}
                </div>
            </div>

            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`More actions for ${name}`}
                        // The dialogs this menu opens give focus back here when they close.
                        data-test-menu={test.id}
                        // The icon's centre on the title's first line, its right edge on the card's padding.
                        className="absolute right-1.5 top-1.5 z-10 h-11 w-11 rounded-xl text-muted-foreground hover:bg-transparent hover:text-foreground [@media(hover:hover)]:hover:bg-muted"
                    >
                        <MoreHorizontal aria-hidden="true" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-[10rem]">
                    {sharing && !allGone && (
                        <DropdownMenuItem className="min-h-11" onSelect={act("share")}>
                            Share
                        </DropdownMenuItem>
                    )}
                    <DropdownMenuItem className="min-h-11" onSelect={act("rename")}>
                        Rename
                    </DropdownMenuItem>
                    <DropdownMenuItem className="min-h-11 text-[hsl(0_72%_42%)] focus:text-[hsl(0_72%_42%)]" onSelect={act("delete")}>
                        Delete
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>

            {(someGone || allGone) && (
                <p className="mt-3 flex">
                    <span className={cn("inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold", AMBER_BADGE)}>
                        {allGone ? "No questions left" : keepTogether(`${test.question_count - missing} of ${test.question_count} available`)}
                    </span>
                </p>
            )}

            {/* Above the stretched name link, so the buttons are their own targets. */}
            <div className="relative z-10 mt-auto pt-4">{buttons}</div>
        </article>
    );
};

export default TestCard;
