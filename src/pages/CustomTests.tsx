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
 *
 * "Create custom test with AI" (docs/custom-tests-ask.md 9.1–9.3): its button
 * sits under Build a test when ask/settings.ts askButton says so, from the
 * settings row the hub already reads; the one new request, ct_ask_status(), is
 * made only in testers mode for a signed-in student. The window (AskWindow) is
 * mounted once for a signed-in student and its `open` follows the address:
 * /custom-tests?ask=1, pushed by the hub with the router state {ctAsk: true}
 * so the phone's Back closes it. A guest's tap goes to log in with the plain
 * hub as the return link and a one-time note (ct-ask-open) that opens the
 * window on the way back, if it is still allowed and under 15 minutes old.
 */
import { lazy, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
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
import AskWindow from "@/components/ctAsk/AskWindow";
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
import { supabase } from "@/integrations/supabase/client";
import { ctAskStatus, isCtApiError, isRefused } from "@/lib/customTests/api";
import { askButton } from "@/lib/customTests/ask/settings";
import type { AskButtonAnswer } from "@/lib/customTests/ask/settings";
import { takeOpenNote, writeOpenNote } from "@/lib/customTests/ask/handoff";
import type { AskStorage } from "@/lib/customTests/ask/handoff";
import { ASK_ROUTER_STATE_KEY, ASK_URL_PARAM } from "@/lib/customTests/ask/types";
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
 * Whether a session is present on this phone; null until auth has said. The
 * bank's role trails an account change by a moment (its cache is dropped just
 * after the auth event), so the AI button reads both: signed in with a bank
 * that still says "guest" is not known yet, and is waited for.
 */
function useSignedIn(): boolean | null {
    const [signedIn, setSignedIn] = useState<boolean | null>(null);
    useEffect(() => {
        let live = true;
        let heard = false;
        let unsubscribe: (() => void) | null = null;
        const set = (value: boolean) => {
            if (live) setSignedIn(value);
        };
        try {
            const { data } = supabase.auth.onAuthStateChange((_event, session) => {
                heard = true;
                set(!!session?.user);
            });
            unsubscribe = () => data?.subscription?.unsubscribe();
            // An event heard first is newer than what getSession read.
            supabase.auth.getSession().then(
                ({ data: read }) => {
                    if (!heard) set(!!read?.session?.user);
                },
                () => {
                    if (!heard) set(false);
                },
            );
        } catch {
            // No auth on this client: nobody is signed in.
            set(false);
        }
        return () => {
            live = false;
            unsubscribe?.();
        };
    }, []);
    return signedIn;
}

/** sessionStorage, or null where the browser blocks it. */
function sessionStore(): AskStorage | null {
    try {
        return typeof window !== "undefined" && window.sessionStorage ? window.sessionStorage : null;
    } catch {
        return null;
    }
}

/** The longest the window's "Log in" waits for this phone's sign-out before it goes to log in anyway. */
const SIGN_OUT_WAIT_MS = 3000;

/** The answer while auth has not said who is here: nothing shown, nothing decided. */
const ASK_NOT_KNOWN: AskButtonAnswer = { button: "hidden", callStatus: false, settled: false };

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
    const location = useLocation();
    const gate = useCustomTestsGate();
    const signedIn = useSignedIn();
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
    const gateState = listOff ? "off" : state;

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

    // ── Create custom test with AI (docs/custom-tests-ask.md 9.1–9.3) ─────────
    // The gate as this page knows it: the bank's "off" wins over a memoised "on".
    const askGate = useMemo(() => ({ ...gate, state: gateState }), [gate, gateState]);
    const askInput = { gate: askGate, signedIn: signedIn === true, role, atTestLimit: !!blockedLine };
    // Whether ct_ask_status() must be asked never depends on its own answer.
    const statusWanted = signedIn !== null && askButton({ ...askInput, tester: null }).callStatus;
    const statusQuery = useQuery({
        queryKey: ["custom-tests", "ask-status"],
        queryFn: ctAskStatus,
        enabled: statusWanted,
        staleTime: 5 * 60_000,
        retry: false,
    });
    // Testers mode: on the list only when the call said so. Failed, refused or
    // "cannot say" (the file not pasted) is not on the list.
    let tester: boolean | null = null;
    if (statusWanted && !statusQuery.isPending) {
        const status = statusQuery.data;
        tester = !!status && !isRefused(status) && status.on_for_me === true;
    }
    const askAnswer = signedIn === null ? ASK_NOT_KNOWN : askButton({ ...askInput, tester });
    // The day's test limit is the list's word for a student; wait for it.
    const askSettled = askAnswer.settled && !(isStudent && listQuery.isPending);
    // The window itself: a signed-in student whose button is on (not drawn off).
    const askAllowed = askSettled && askAnswer.button === "shown" && signedIn === true && role === "student";
    // A failed bank read decides too: the window cannot open on it.
    const askDecided = askSettled || (signedIn !== null && bankQuery.isError && !bank);
    const askInUrl = new URLSearchParams(location.search).get(ASK_URL_PARAM) === "1";
    const askMarked = (location.state as Record<string, unknown> | null)?.[ASK_ROUTER_STATE_KEY] === true;
    // Never open before everything is known, and only on an entry this page pushed.
    const askOpen = askInUrl && askMarked && askAllowed;
    const askPush = () => navigate(ctRoutes.hub({ ask: true }), { state: { [ASK_ROUTER_STATE_KEY]: true } });
    // A guest (or a student signed out mid-window) logs in first. The return
    // link is the plain hub: the login page sends a signed-in student on to it
    // on every visit, Back included, so a link with ?ask=1 would reopen the
    // window each time. The note opens it once, on the way back.
    const askLogin = () => {
        writeOpenNote(sessionStore());
        navigate(loginTo(ctRoutes.hub()));
    };
    // The window's "Log in" (the function or the gateway answered 401 while this phone still holds a session:
    // a clock far behind, a session ended on the server). The login page sends anyone it finds signed in straight
    // back, into an empty window, so this link alone first ends the session this phone holds; the guest's path
    // has none to end. The note is written once that has settled (after the hub's own SIGNED_OUT work: the window
    // goes, the address is the plain hub), and a sign-out that fails or never answers still goes to log in.
    const loggingOut = useRef(false);
    const askLoginAgain = () => {
        if (loggingOut.current) return;
        loggingOut.current = true;
        const ended = Promise.resolve()
            .then(() => supabase.auth.signOut({ scope: "local" }))
            .catch(() => undefined);
        let timer: ReturnType<typeof setTimeout> | undefined;
        const waited = new Promise<void>((done) => {
            timer = setTimeout(done, SIGN_OUT_WAIT_MS);
        });
        void Promise.race([ended, waited]).then(() => {
            clearTimeout(timer);
            loggingOut.current = false;
            askLogin();
        });
    };
    const openAsk = () => {
        // Open, or being decided: a second tap does nothing.
        if (askInUrl) return;
        if (signedIn !== true || role !== "student") askLogin();
        else askPush();
    };
    // Close and Escape: back one entry when this page pushed it, else the plain hub.
    // One Back per entry: in a browser the Back lands a moment later, and a
    // second Close (or Escape) before it must not go back past the hub. It
    // replaces the address instead, which ends on the hub either way. A new
    // entry (Back, Forward, a tap) clears the latch.
    const closedOn = useRef<string | null>(null);
    useEffect(() => {
        closedOn.current = null;
    }, [location.key]);
    const closeAsk = () => {
        if (askMarked && closedOn.current !== location.key) {
            closedOn.current = location.key;
            navigate(-1);
        } else navigate(ctRoutes.hub(), { replace: true });
    };

    // Arriving on ?ask=1: once everything is known, not allowed → the plain
    // hub; allowed and marked (a reload) → open; allowed by a link → the plain
    // hub, then ?ask=1 with the mark on top, so Back and Close land on the hub.
    // Absent is StudentOnly's (it replaces the entry with the library).
    const askHandled = useRef<string | null>(null);
    useEffect(() => {
        if (!askInUrl || gateState === "absent" || !askDecided) return;
        if (askAllowed && askMarked) return;
        if (askHandled.current === location.key) return;
        askHandled.current = location.key;
        navigate(ctRoutes.hub(), { replace: true });
        if (askAllowed) navigate(ctRoutes.hub({ ask: true }), { state: { [ASK_ROUTER_STATE_KEY]: true } });
    }, [askInUrl, askMarked, askAllowed, askDecided, gateState, location.key, navigate]);

    // The guest's note: taken (and so removed) once on every visit, whatever
    // happens next; acted on once everything is known.
    const noteTaken = useRef(false);
    const [noteWaiting, setNoteWaiting] = useState(false);
    useEffect(() => {
        if (noteTaken.current) return;
        noteTaken.current = true;
        if (takeOpenNote(sessionStore())) setNoteWaiting(true);
    }, []);
    useEffect(() => {
        if (!noteWaiting || gateState === "absent" || !askDecided) return;
        setNoteWaiting(false);
        if (askAllowed && !askInUrl) navigate(ctRoutes.hub({ ask: true }), { state: { [ASK_ROUTER_STATE_KEY]: true } });
    }, [noteWaiting, askDecided, askAllowed, askInUrl, gateState, navigate]);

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

    // The hub's exam choice: the chip's, and the AI window's exam tap.
    const chooseCategory = (key: string) => {
        setChosen(key);
        writeHubCategory(key);
    };

    const startFast = category && (
        <StartFast
            groups={bank?.groups ?? []}
            category={category}
            several={several}
            onCategory={chooseCategory}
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
                    ask={askAnswer.button === "hidden" ? null : { off: askAnswer.button === "drawn_off", onOpen: openAsk }}
                />

                {isStudent && (listQuery.isError || (listQuery.data && isRefused(listQuery.data) && !listOff)) && (
                    <Notice tone="error" text={UNEXPECTED} actions={[{ label: "Try again", onClick: () => void listQuery.refetch() }]} />
                )}
                {list && <MyTests list={list} newTestsBlocked={!!blockedLine} sharing={sharing} onStart={startTest} starting={starting} />}
            </div>
        );
    }

    // Paused, or a creator account: the library frame stays, the message takes the content's place.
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
            {/* Mounted once and kept while the hub is: the thread lives inside it. */}
            {signedIn === true && isStudent && bank && (
                <AskWindow
                    open={askOpen}
                    onClose={closeAsk}
                    bank={bank}
                    limits={limits}
                    category={examKnown && category ? category.key : null}
                    onCategory={chooseCategory}
                    onLogin={askLoginAgain}
                    // What "My custom tests" shows (MyTests draws nothing on an empty list): true = saved tests,
                    // false = the list is loaded and empty, null = loading or the read failed (the hub cannot say).
                    myTests={list ? list.tests.length > 0 : null}
                />
            )}
        </StudentOnly>
    );
};

export default CustomTests;
