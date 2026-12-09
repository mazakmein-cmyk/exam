/**
 * /custom-tests/result/:attemptId — how a custom test went, and every
 * question of it (docs/custom-tests-ux.md 3.15, 3.16).
 *
 *   ‹ My custom tests
 *   SSC MTS · Reasoning · 25 Q · Try 2
 *   [ ✓ 17 ][ ✗ 5 ][ – 3 ]               the three numbers lead
 *   77% accuracy on the 22 you answered
 *   21:40 of 25:00 · about 52 s a question
 *   ( Same questions again       ( New questions
 *     The exact questions you      Same topics and settings,
 *     had, in a new order. )       different questions. )     one under the other on a phone
 *   + Build another test
 *   By section · Where it went wrong     bars, most wrong first
 *   Every question                       chips, 20 rows a page
 *   ▓ (Share)   [ Practise my 5 wrong ] ▓ pinned thumb bar below 1280 px
 *
 * Right, wrong and skipped, and nothing else: no marks, no rank, no
 * percentile. The owner ruled them out, and nothing here even names them.
 *
 * One request: custom_test_result, which returns everything at once (UX 0.8)
 * and never changes once the sitting is graded. An attempt that is not the
 * student's, or is still open, is "not found" — the database says the same
 * for both, and so does this page, calmly, with the way back to their tests.
 *
 * Layout: one column up to 1280 px (the accuracy is a fourth tile from 768,
 * the actions one row); from 1280 two columns — the summary, actions and
 * topics on the left (5/12, sticky), the review on the right (7/12) — and the
 * thumb bar becomes a row in the left column.
 */
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Notice, ResultSkeleton, ResultTiles, ShareButton, SlowHint, StudentOnly } from "@/components/customTests/kit";
import { againLine, RECIPE_LINE, tryLabel as tryWords } from "@/components/customTests/test/testModel";
import NotFoundCard from "@/components/customTests/kit/NotFoundCard";
import { PageShell } from "@/components/customTests/hub/PageShell";
import { useRetryGate, useShareLink, useStartTest } from "@/components/customTests/test/TestActions";
import { MistakesDrawer } from "@/components/customTests/result/MistakesDrawer";
import ReviewList from "@/components/customTests/result/ReviewList";
import TopicBars from "@/components/customTests/result/TopicBars";
import {
    accuracyLine,
    accuracyOf,
    notAskedRows,
    practisable,
    practiseOffer,
    reviewRows,
    sectionBars,
    shareMessage,
    timeLimitOf,
    timeLine,
    topicBars,
    topicsLine,
    topicsTitle,
    TOPICS_SHOWN,
    unavailableLine,
} from "@/components/customTests/result/resultModel";
import { useCtBank, useCtResult, useCustomTestsGate } from "@/hooks/use-custom-tests";
import { useUserRole } from "@/hooks/use-user-role";
import { isCtApiError, isRefused } from "@/lib/customTests/api";
import { fmtInt } from "@/lib/customTests/format";
import { displayName } from "@/lib/customTests/names";
import { dailyLimitLine } from "@/lib/customTests/quick";
import { ctRoutes, isCtId } from "@/lib/customTests/routes";
import { limitsOf } from "@/lib/customTests/setup";
import type { CtGate, CtResult, CtRole } from "@/lib/customTests/types";
import { cn } from "@/lib/utils";
import { OUTLINE_HOVER } from "@/components/customTests/kit/targets";

const PAGE_TITLE = "Your result";
const BACK = { to: ctRoutes.hub(), label: "My custom tests" };
const UNEXPECTED = "Something went wrong. Your choices are kept.";
const CLOCK_FILED = "Your time ran out while you were away. Here's your result.";

const STICKY_TOP = 84;

/** The one filled purple button. Its label is never cut: nothing beside it is wider than a 48 px square on a phone. */
const PRIMARY =
    "flex h-12 min-w-0 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#6C3EF4] px-4 text-base font-semibold text-white shadow-lg shadow-[#6C3EF4]/30 transition-colors hover:bg-[#5B2FE3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
/**
 * The two retakes: each its name and, under it, one line saying what it does
 * (UX 12's table: "recipe" was our word, and the two names alone did not say
 * how they differ). One under the other on a phone, side by side from 768.
 */
const OUTLINE = cn(
    "h-auto min-h-14 w-full min-w-0 flex-col items-start justify-center gap-0.5 whitespace-normal rounded-xl px-4 py-2.5 text-left leading-tight",
    OUTLINE_HOVER,
);
const RetakeLabel = ({ name, line }: { name: string; line: string }) => (
    <>
        <span className="text-[15px] font-semibold text-foreground">{name}</span>{" "}
        <span className="text-[13px] font-normal leading-snug text-muted-foreground [text-wrap:pretty]">{line}</span>
    </>
);
/** "Same questions again" says what it will ask: the questions whose papers are still there (the test page says the same). */
const sameAgain = (stillHave: number, someGone: boolean) => <RetakeLabel name="Same questions again" line={againLine(stillHave, someGone)} />;
const SAME_RECIPE = <RetakeLabel name="New questions" line={RECIPE_LINE} />;
const QUIET_LINK =
    "inline-flex min-h-11 items-center gap-1.5 rounded-lg px-1 text-sm font-semibold text-[#5B2FE3] underline-offset-4 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function useMinWidth(px: number): boolean {
    const query = `(min-width: ${px}px)`;
    const read = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches;
    const [on, setOn] = useState(read);
    useEffect(() => {
        if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
        const mql = window.matchMedia(query);
        const change = () => setOn(mql.matches);
        change();
        mql.addEventListener?.("change", change);
        return () => mql.removeEventListener?.("change", change);
    }, [query]);
    return on;
}

/** Not the student's, still open, or no such attempt: said once, without blame. */
const NotFound = () => (
    <PageShell title={PAGE_TITLE} back={BACK} width="narrow">
        <NotFoundCard
            title="This result isn't here"
            line="It may be a test that hasn't been submitted yet, or a link from another account."
            action={{ label: "Go to my tests", to: ctRoutes.hub() }}
        />
    </PageShell>
);

/**
 * True while `el` fits in the window under the navbar. The summary column is
 * sticky at 1280 only then: a column taller than the window would otherwise
 * need a scroller of its own, and a second scroller beside the page's hides
 * whatever is below its fold (the topic rows, their Show all).
 */
function useFitsWindow(el: HTMLElement | null, top: number, on: boolean): boolean {
    const [fits, setFits] = useState(false);
    useEffect(() => {
        if (!on || !el || typeof window === "undefined") {
            setFits(false);
            return;
        }
        const check = () => setFits(el.offsetHeight + top + 24 <= window.innerHeight);
        check();
        const ro = typeof ResizeObserver === "function" ? new ResizeObserver(check) : null;
        ro?.observe(el);
        window.addEventListener("resize", check);
        return () => {
            ro?.disconnect();
            window.removeEventListener("resize", check);
        };
    }, [el, top, on]);
    return fits;
}

const ResultScreen = ({ data }: { data: CtResult }) => {
    const { attempt, test, result } = data;
    const wide = useMinWidth(1280);
    const { start, startingId } = useStartTest();
    const { prepare } = useShareLink();
    const [mistakesOpen, setMistakesOpen] = useState(false);
    const [summary, setSummary] = useState<HTMLDivElement | null>(null);
    const sticky = useFitsWindow(summary, STICKY_TOP, wide);

    const name = test?.name ?? PAGE_TITLE;
    // The test page's word for it (UX 12 rule 2): "Try 2", never "Try #2".
    const tryLabel = tryWords(attempt.attempt_no);
    const accuracy = accuracyOf(result);
    const notAsked = unavailableLine(result.unavailable);
    const canShare = data.sharing && !!test;
    const sections = sectionBars(data.sections);
    const topics = topicBars(data.topics);
    const rows = reviewRows(data.questions, result.unavailable);
    // The tiles keep the numbers of the sitting; the offer counts only the
    // wrong and skipped answers whose papers are still there to draw from.
    const stillThere = practisable(rows);
    const offer = practiseOffer(stillThere);
    const stubs = notAskedRows(data.questions, result.unavailable);
    const starting = !!test && startingId === test.id;
    // Read now, not at the submit: a paper taken down since leaves fewer to ask
    // again. A row is "not available" when its paper was down at the sitting OR
    // is down now, so the questions the sitting could not ask say nothing about
    // now (their paper may be back): only the ones it asked that have gone since
    // are counted. "The exact questions you had" stays true either way.
    const goneSince = Math.max(0, data.questions.filter((q) => !q.available).length - result.unavailable);
    const stillHave = test ? Math.max(0, test.question_count - result.unavailable - goneSince) : 0;

    // The daily limit, as far as this visit already knows it: the bank the
    // hub, the builder or the test page left in the cache. It is never fetched
    // from here — one more request on every result, for a line few students
    // ever need. At the limit, building is off under the line (UX 4.11), and
    // "Same questions again" stays.
    const cachedBank = useCtBank(false).data;
    const bank = cachedBank && !isRefused(cachedBank) ? cachedBank : null;
    const blockedLine = bank ? dailyLimitLine(bank.today, limitsOf(bank).max_tests_per_day) : null;

    // "+ Build another test": a quiet link under the two retakes, never a
    // third full-width button between the numbers and where it went wrong.
    const buildAnother = blockedLine ? (
        <button type="button" disabled className={cn(QUIET_LINK, "cursor-not-allowed opacity-50")}>
            <Plus aria-hidden="true" className="h-4 w-4" />
            Build another test
        </button>
    ) : (
        <Link to={ctRoutes.builder()} className={QUIET_LINK}>
            <Plus aria-hidden="true" className="h-4 w-4" />
            Build another test
        </Link>
    );

    // The link is asked of the server on the first tap, never taken from this
    // result: a result is cached for the whole visit, and its test's link may
    // have been stopped (and so be dead) since. custom_test_share hands back
    // the live link, or makes one.
    //
    // Below 400 px Share is a 48 px square with its icon (its name stays
    // "Share" for a screen reader): beside it the purple button's label —
    // "Practise my 100 skipped" — always fits whole.
    const share = canShare && test && (
        <ShareButton
            url={null}
            text={shareMessage(test)}
            title={test.name}
            onPrepare={() => prepare({ id: test.id, share_code: null })}
            iconOnlyBelow={400}
            className="h-12 px-4 font-semibold"
        />
    );

    // The thumb bar: Share and the one thing most worth doing next.
    const barRow = (
        <div className="flex items-center gap-2">
            {share}
            {offer ? (
                <button type="button" onClick={() => setMistakesOpen(true)} className={PRIMARY}>
                    <span className="tabular-nums">{offer.label}</span>
                </button>
            ) : blockedLine ? (
                <button type="button" disabled className={cn(PRIMARY, "cursor-not-allowed opacity-50 shadow-none")}>
                    <Plus aria-hidden="true" className="h-4 w-4 shrink-0" />
                    <span>Build another test</span>
                </button>
            ) : (
                <Link to={ctRoutes.builder()} className={PRIMARY}>
                    <Plus aria-hidden="true" className="h-4 w-4 shrink-0" />
                    <span>Build another test</span>
                </Link>
            )}
        </div>
    );

    // The two ways to take it again, side by side at every width; from 768 to
    // 1279 the quiet "Build another test" joins them on the row.
    const actions = (
        <div className="space-y-1 md:flex md:items-center md:gap-4 md:space-y-0 xl:block xl:space-y-1">
            {test && (
                <div className="grid gap-2 md:flex-1 md:grid-cols-2">
                    {/* Every paper gone: nothing to ask again (the test page offers only New questions too). */}
                    {stillHave > 0 && (
                        <Button
                            type="button"
                            variant="outline"
                            className={cn(OUTLINE, "relative pr-10")}
                            onClick={() => void start(test.id)}
                            disabled={!!startingId}
                            aria-busy={starting || undefined}
                        >
                            {sameAgain(stillHave, goneSince > 0)}
                            {starting && <Loader2 aria-hidden="true" className="absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin motion-reduce:animate-none" />}
                        </Button>
                    )}
                    {blockedLine ? (
                        <Button type="button" variant="outline" className={OUTLINE} disabled>
                            {SAME_RECIPE}
                        </Button>
                    ) : (
                        <Button asChild variant="outline" className={OUTLINE}>
                            <Link to={ctRoutes.builder({ step: "setup", from: test.id })}>{SAME_RECIPE}</Link>
                        </Button>
                    )}
                </div>
            )}
            {/* With nothing to practise the bar already offers a new test. */}
            {offer && buildAnother}
        </div>
    );

    return (
        <PageShell title={`${name} · ${tryLabel}`} back={BACK}>
            <div className="xl:grid xl:grid-cols-12 xl:items-start xl:gap-10">
                <div ref={setSummary} className={cn("space-y-6 xl:col-span-5", sticky && "xl:sticky xl:top-[84px]")}>
                    <header className="space-y-4">
                        <div className="space-y-1">
                            <p className="text-sm font-semibold tabular-nums text-muted-foreground">{tryLabel}</p>
                            <h1 className="break-words font-display text-2xl font-bold leading-tight tracking-tight text-foreground [text-wrap:balance]">
                                {displayName(name, test?.categories ?? [])}
                            </h1>
                        </div>
                        {attempt.filed_by === "clock" && <Notice tone="info" text={CLOCK_FILED} />}
                        <ResultTiles correct={result.correct} wrong={result.wrong} skipped={result.skipped} accuracy={accuracy} />
                        <div className="space-y-1 text-[15px] leading-snug tabular-nums">
                            <p className={cn("font-medium text-foreground", accuracy !== null && "md:hidden")}>{accuracyLine(result)}</p>
                            <p className="text-muted-foreground">{timeLine(result, timeLimitOf(attempt, test))}</p>
                            {notAsked && <p className="text-sm text-muted-foreground [text-wrap:pretty]">{notAsked}</p>}
                        </div>
                    </header>

                    {(test || offer) && actions}
                    {blockedLine && <p className="-mt-4 text-[13px] leading-snug text-muted-foreground">{blockedLine}</p>}
                    {wide && barRow}

                    {sections.length > 0 && <TopicBars title="By section" rows={sections} />}
                    <TopicBars title={topicsTitle(result)} line={topicsLine(result)} rows={topics} limit={TOPICS_SHOWN} />
                </div>

                <div className="mt-10 xl:col-span-7 xl:mt-0">
                    <ReviewList rows={rows} notAsked={stubs} sections={data.sections} />
                </div>
            </div>

            {!wide && (
                <>
                    {/* Room under the last row, so the pinned bar never covers it. */}
                    <div aria-hidden="true" className="h-24" />
                    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border/60 bg-card px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 shadow-[0_-8px_24px_-12px_rgba(15,23,42,0.18)]">
                        <div className="mx-auto w-full md:max-w-xl">{barRow}</div>
                    </div>
                </>
            )}

            {offer && (
                <MistakesDrawer
                    open={mistakesOpen}
                    onOpenChange={setMistakesOpen}
                    attemptId={attempt.id}
                    testId={attempt.test_id}
                    testName={test?.name ?? ""}
                    wrong={stillThere.wrong}
                    skipped={stillThere.skipped}
                />
            )}
        </PageShell>
    );
};

const CustomTestResult = () => {
    const { attemptId: raw } = useParams();
    const attemptId = isCtId(raw) ? raw : null;
    const retryGate = useRetryGate();
    const gate = useCustomTestsGate();
    const { role, loading } = useUserRole();
    const ctRole: CtRole | null = loading ? null : role ?? "guest";

    const ready = gate.state === "on" && ctRole === "student" && !!attemptId;
    const query = useCtResult(attemptId, ready);
    const data = query.data;

    // The database has the last word on the gate: a missing function means the
    // migration is not there, a refusal that it is off or not for this account.
    const missing = isCtApiError(query.error) && query.error.kind === "missing";
    const refusal = data && isRefused(data) ? data.reason : null;
    const state: CtGate["state"] = missing ? "absent" : refusal === "not_enabled" ? "off" : gate.state;
    const shownRole: CtRole | null = refusal === "not_student" ? "creator" : ctRole;

    const loadingView = (
        <PageShell title={PAGE_TITLE} back={BACK}>
            <div className="space-y-4 xl:max-w-[calc((100%-2rem)*5/12)]">
                <ResultSkeleton />
                {/* Before the result can be asked for, the settings are what is slow: ask for them again. */}
                <SlowHint
                    loading
                    onRetry={() => {
                        if (ready) void query.refetch();
                        else void retryGate();
                    }}
                />
            </div>
        </PageShell>
    );

    let body;
    if (!attemptId || (refusal && refusal !== "not_enabled" && refusal !== "not_student")) {
        body = <NotFound />;
    } else if (data && !isRefused(data)) {
        body = <ResultScreen data={data} />;
    } else if (query.isError && !missing) {
        body = (
            <PageShell title={PAGE_TITLE} back={BACK} width="narrow">
                <Notice tone="error" text={UNEXPECTED} actions={[{ label: "Try again", onClick: () => void query.refetch() }]} />
            </PageShell>
        );
    } else {
        body = loadingView;
    }

    return (
        <StudentOnly gate={{ state }} role={shownRole} fallback={loadingView}>
            {body}
        </StudentOnly>
    );
};

export default CustomTestResult;
