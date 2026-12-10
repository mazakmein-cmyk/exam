/**
 * /custom-tests — the hub: the library's third tab, and the way into a
 * student-built test (docs/custom-tests-ux.md 3.1, 3.2, 4.11).
 *
 *   Exam Library · Mock Exams | Live Exams | Custom
 *   CONTINUE        (an open sitting)              ┐ only when there is one,
 *   YOUR MISTAKES   (a recent result with wrongs)  ┘ always above the rest
 *   Start a new test · Build a test · Ready-made tests (StartFast)
 *   My custom tests · n
 *
 * The order of those blocks never changes, and the starting points never move
 * or reshuffle (UX principle 6): new cards only ever appear above them.
 *
 * Who sees what: the gate decides first (migration not pasted → back to the
 * library, silently; switched off → "paused"); then the role the bank reports
 * (custom_test_bank answers anonymous callers too). A guest sees the numbers,
 * "Log in to build a test" and Quick 10 (which leads to login), but no subject
 * rows: the tree is for signed-in students. A creator gets the kit's
 * "student accounts" screen. Requests: the bank for everyone, then the list
 * and the hub exam's tree for a student — the tree under the builder's own
 * cache key, so going on to build costs nothing more.
 */
import { lazy, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Lock, PauseCircle, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import LazyDialogHost from "@/components/LazyDialogHost";
// The kit by file, never through its index: the index also re-exports the
// question pieces, which pull the maths renderer (katex, ~77 kB gzipped) into
// this page's static imports, and the hub never shows a question.
import { HubSkeleton } from "@/components/customTests/kit/Skeletons";
import LibraryTabs from "@/components/customTests/kit/LibraryTabs";
import type { LibraryTab } from "@/components/customTests/kit/LibraryTabs";
import Notice from "@/components/customTests/kit/Notice";
import SlowHint from "@/components/customTests/kit/SlowHint";
import StudentOnly from "@/components/customTests/kit/StudentOnly";
import type { TestCardAction } from "@/components/customTests/kit/TestCard";
import { PageShell } from "@/components/customTests/hub/PageShell";
import LibraryHeader from "@/components/customTests/hub/LibraryHeader";
import HubStartBlock from "@/components/customTests/hub/HubStartBlock";
import StartFast from "@/components/customTests/hub/StartFast";
import ContinueCard from "@/components/customTests/hub/ContinueCard";
import MistakesCard from "@/components/customTests/hub/MistakesCard";
import MyTests from "@/components/customTests/hub/MyTests";
import {
    START_FAST_MIN,
    categoryQuestions,
    continueTest,
    factLine,
    holdName,
    holdUnits,
    hubTreeScope,
    pickHubCategory,
    readHubCategory,
    subjectRows,
    subjectTestLine,
    writeHubCategory,
} from "@/components/customTests/hub/hubModel";
import { useStartTest } from "@/components/customTests/test/TestActions";
import { useCtBank, useCtList, useCtTree, useCustomTestsGate } from "@/hooks/use-custom-tests";
import { isCtApiError, isRefused } from "@/lib/customTests/api";
import { dailyLimitLine, pickMistakesCard } from "@/lib/customTests/quick";
import { ctRoutes } from "@/lib/customTests/routes";
import { paceFor } from "@/lib/customTests/setup";
import { bankCategories } from "@/lib/customTests/tree";
import type { CtGate, CtRole, CtTestSummary } from "@/lib/customTests/types";

// Behind a click, like the library's own copy of it.
const JoinLiveExamDialog = lazy(() => import("@/components/live/JoinLiveExamDialog"));

const PAGE_TITLE = "Custom tests";
const UNEXPECTED = "Something went wrong. Your choices are kept.";

/** Join with code shares the tab row's line from here; below it, the hub leaves it to the library. */
const JOIN_FITS = "(min-width: 768px)";

function useMedia(query: string): boolean {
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

/**
 * The paused and creator screens keep the whole library frame (header, tabs)
 * with the message where the hub's content would be: a student who meets them
 * without warning sees the page they asked for, not a lone card that looks
 * like a crash.
 */
const HubMessage = ({ icon, title, line, children }: { icon: ReactNode; title: string; line: string; children: ReactNode }) => (
    <section className="max-w-md rounded-2xl border border-border/60 bg-card p-6 shadow-sm">
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-[#6C3EF4]/20 bg-[#6C3EF4]/10 text-[#6C3EF4]">{icon}</div>
        <h2 className="font-display text-xl font-bold leading-snug text-foreground [text-wrap:balance]">{title}</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground [text-wrap:pretty]">{line}</p>
        <div className="mt-5">{children}</div>
    </section>
);

const CustomTests = () => {
    const navigate = useNavigate();
    const gate = useCustomTestsGate();
    const installed = gate.state === "on" || gate.state === "off";

    const bankQuery = useCtBank(installed);
    const bank = bankQuery.data && !isRefused(bankQuery.data) ? bankQuery.data : null;

    // The bank has the last word: a function that is not there means the
    // migration is not either, and `enabled: false` means off even when the
    // settings read was memoised before the admin flipped it.
    const missing = isCtApiError(bankQuery.error) && bankQuery.error.kind === "missing";
    const bankOff = (bankQuery.data && isRefused(bankQuery.data) && bankQuery.data.reason === "not_enabled") || bank?.enabled === false;
    const state: CtGate["state"] = missing ? "absent" : bankOff ? "off" : gate.state;
    const role: CtRole | null = bank ? bank.role : bankOff ? "student" : null;
    const isStudent = role === "student" && state === "on";

    const listQuery = useCtList(isStudent);
    const list = listQuery.data && !isRefused(listQuery.data) ? listQuery.data : null;
    const listOff = !!listQuery.data && isRefused(listQuery.data) && listQuery.data.reason === "not_enabled";

    const [chosen, setChosen] = useState<string | null>(null);
    const [stored] = useState(readHubCategory);
    const category = pickHubCategory(bank, chosen, stored);
    const categories = bankCategories(bank);
    const several = categories.length > 1;
    const scope = useMemo(() => hubTreeScope(bank, category?.key ?? null), [bank, category?.key]);

    const treeQuery = useCtTree(scope, isStudent);
    const tree = treeQuery.data && !isRefused(treeQuery.data) ? treeQuery.data : null;
    const treeFailed = treeQuery.isError || (!!treeQuery.data && isRefused(treeQuery.data));

    const { start, startingId } = useStartTest();
    const [pressed, setPressed] = useState<{ id: string; action: TestCardAction } | null>(null);
    const starting = startingId ? { id: startingId, action: pressed?.id === startingId ? pressed.action : ("start" as const) } : null;
    const startTest = (test: CtTestSummary, action: TestCardAction) => {
        setPressed({ id: test.id, action });
        void start(test.id);
    };

    const [joinOpen, setJoinOpen] = useState(false);
    // Join with code has nothing to do with custom tests: the hub offers it only
    // where it fits on the tab row's own line, never as a big green button on a
    // line of its own above the hub's content.
    const joinFits = useMedia(JOIN_FITS);

    const onTab = (tab: LibraryTab) => {
        if (tab === "mock") navigate(ctRoutes.library("mock"));
        else if (tab === "live") navigate(ctRoutes.library("live"));
    };
    const tabs = (
        <LibraryTabs
            active="custom"
            onSelect={onTab}
            showCustom
            joinSlot={
                role !== "creator" &&
                joinFits && (
                    <Button
                        onClick={() => setJoinOpen(true)}
                        className="h-11 rounded-xl bg-emerald-600 font-semibold text-white shadow-md shadow-emerald-600/20 transition-all duration-200 hover:-translate-y-px hover:bg-emerald-700 hover:shadow-emerald-600/30 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                    >
                        <Plus className="h-4 w-4" />
                        Join with code
                    </Button>
                )
            }
        />
    );

    const retryAll = () => {
        void bankQuery.refetch();
        if (isStudent) void listQuery.refetch();
    };

    // The gate, the role or (for a student) the list is still on its way.
    const waiting = (
        <PageShell title={PAGE_TITLE} library>
            <LibraryHeader />
            {/* The tab row's place, held until we know there is a Custom tab to show. */}
            <Skeleton aria-hidden="true" className="mb-6 h-[54px] w-full rounded-xl min-[400px]:w-96" />
            {bankQuery.isError && !missing ? (
                <Notice tone="error" text={UNEXPECTED} actions={[{ label: "Try again", onClick: retryAll }]} />
            ) : (
                <div className="space-y-4">
                    <HubSkeleton />
                    <SlowHint loading onRetry={retryAll} />
                </div>
            )}
        </PageShell>
    );

    // A guest's tap carries its intent through login: Quick 10 comes back to the
    // Quick 10 builder link, "Log in to build a test" to the builder, not to the
    // hub where the same tap would be needed again.
    const loginTo = (path: string) => `/student-auth?returnTo=${encodeURIComponent(path)}`;
    const today = list?.today ?? bank?.today ?? null;
    const limits = list?.limits ?? bank?.limits ?? gate.limits;
    const blockedLine = isStudent ? dailyLimitLine(today, limits.max_tests_per_day) : null;
    const sharing = (list?.sharing ?? true) && (bank?.sharing ?? true) && gate.sharing;

    const language = scope?.language ?? null;
    const quickOk = categoryQuestions(category, language) >= START_FAST_MIN;
    const subjects = subjectRows(tree);
    const subjectsLoading = isStudent && !!scope && treeQuery.isPending;

    const quickLink = category ? ctRoutes.builder({ step: "setup", quick: "quick10", category: category.key }) : null;
    // "Which exam?" is asked once. A student who has already said (the chip below,
    // or the builder's own exam screen, which remembers its answer for the hub)
    // goes straight to topics for that exam; the builder's header chip changes it.
    const examKnown = !several || [chosen, stored].some((key) => !!key && categories.some((c) => c.key === key));
    const buildLink = ctRoutes.builder({ step: examKnown ? "choose" : "exam", category: category?.key });

    const startFast = category && (
        <StartFast
            groups={bank?.groups ?? []}
            category={category}
            several={several}
            onCategory={(key) => {
                setChosen(key);
                writeHubCategory(key);
            }}
            quickHref={quickOk && quickLink ? (isStudent ? quickLink : loginTo(quickLink)) : null}
            subjects={isStudent && tree ? subjects.rows : null}
            subjectHref={(key) => ctRoutes.builder({ step: "setup", quick: `subject:${key}`, category: category.key })}
            subjectLine={(n) => subjectTestLine(n, paceFor(bank, [category.key]).seconds, limits)}
            moreCount={subjects.more}
            moreHref={ctRoutes.builder({ step: "choose", category: category.key })}
            subjectsLoading={subjectsLoading}
            subjectsError={isStudent && treeFailed && !tree}
            onRetrySubjects={() => void treeQuery.refetch()}
            disabled={!!blockedLine}
        />
    );

    const primary = isStudent ? { label: "Build a test", href: buildLink } : { label: "Log in to build a test", href: loginTo(buildLink) };

    const continuing = continueTest(list);
    const mistakes = pickMistakesCard(list);
    const factText = factLine(bank);
    const fact = factText ? holdUnits(holdName(factText, category?.name)) : null;
    const goToMyTests = () => {
        const heading = document.getElementById("ct-my-tests");
        heading?.scrollIntoView({ block: "start", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
        heading?.focus({ preventScroll: true });
    };

    let body;
    if (isStudent && listQuery.isPending) {
        body = (
            <div className="space-y-4">
                <HubSkeleton />
                <SlowHint loading onRetry={() => void listQuery.refetch()} />
            </div>
        );
    } else {
        body = (
            <div className="space-y-10">
                {(continuing || mistakes) && (
                    <div className="grid gap-4 md:grid-cols-2">
                        {continuing && (
                            <ContinueCard
                                test={continuing}
                                busy={startingId === continuing.id}
                                onResume={() => startTest(continuing, "resume")}
                                wide={!mistakes}
                                className={mistakes ? undefined : "md:col-span-2"}
                            />
                        )}
                        {mistakes && <MistakesCard card={mistakes} wide={!continuing} className={continuing ? undefined : "md:col-span-2"} />}
                    </div>
                )}

                <HubStartBlock
                    fact={fact}
                    primary={primary}
                    // One filled purple button: Resume when there is a sitting to resume.
                    emphasis={continuing ? "outline" : "filled"}
                    blockedLine={blockedLine}
                    onBlockedAction={list && list.tests.length > 0 ? goToMyTests : null}
                    startFast={startFast}
                />

                {isStudent && (listQuery.isError || (listQuery.data && isRefused(listQuery.data) && !listOff)) && (
                    <Notice tone="error" text={UNEXPECTED} actions={[{ label: "Try again", onClick: () => void listQuery.refetch() }]} />
                )}
                {list && <MyTests list={list} newTestsBlocked={!!blockedLine} sharing={sharing} onStart={startTest} starting={starting} />}
            </div>
        );
    }

    // Paused, or a creator account: the library frame stays, the message takes the content's place.
    const gateState = listOff ? "off" : state;
    const known = gateState !== "absent" && gateState !== "loading" && role !== null;
    if (known && (gateState === "off" || role === "creator")) {
        const paused = gateState === "off";
        return (
            <PageShell title={PAGE_TITLE} library>
                <LibraryHeader />
                {tabs}
                {paused ? (
                    <HubMessage
                        icon={<PauseCircle aria-hidden="true" className="h-5 w-5" />}
                        title="Custom tests are paused right now."
                        line="Your saved tests and results are safe and will be back."
                    >
                        <Button asChild className="h-11 rounded-xl bg-[#6C3EF4] px-5 font-semibold text-white shadow-md shadow-[#6C3EF4]/20 hover:bg-[#5B2FE3]">
                            <Link to="/marketplace">Back to the Exam Library</Link>
                        </Button>
                    </HubMessage>
                ) : (
                    <HubMessage
                        icon={<Lock aria-hidden="true" className="h-5 w-5" />}
                        title="Custom tests are for student accounts."
                        line="Your creator account can't take tests."
                    >
                        <Button asChild variant="outline" className="h-11 rounded-xl px-5 font-semibold hover:bg-background hover:text-foreground [@media(hover:hover)]:hover:bg-muted">
                            <Link to="/dashboard">Back to Dashboard</Link>
                        </Button>
                    </HubMessage>
                )}
                <LazyDialogHost open={joinOpen}>
                    <JoinLiveExamDialog open={joinOpen} onOpenChange={setJoinOpen} />
                </LazyDialogHost>
            </PageShell>
        );
    }

    return (
        <StudentOnly gate={{ state: gateState }} role={role} allowGuest fallback={waiting}>
            <PageShell title={PAGE_TITLE} library>
                <LibraryHeader />
                {tabs}
                {body}
            </PageShell>
            <LazyDialogHost open={joinOpen}>
                <JoinLiveExamDialog open={joinOpen} onOpenChange={setJoinOpen} />
            </LazyDialogHost>
        </StudentOnly>
    );
};

export default CustomTests;
