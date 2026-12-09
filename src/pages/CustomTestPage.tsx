/**
 * /custom-tests/:testId — one saved test (docs/custom-tests-ux.md 3.10).
 *
 *   ‹ My custom tests
 *   SSC MTS · Reasoning · 25 Q
 *   25 questions · 25 min · Exam mode
 *   Answers at the end, like the real exam.       what the mode means, once
 *   Reasoning Ability and Problem Solving
 *   Built Tue 2 Dec · English
 *   ⚠ 2 of 25 questions are no longer available…     only when some are gone
 *   [ Same questions again → ]   or Start test / Resume · 12 of 25 answered · 14:02 left
 *   ( New questions )  Same topics and settings, different questions.
 *   (Share) (Change mode or time) (⋯)             ⋯ = Rename, Stop sharing, Delete
 *   Your results · What's in it
 *
 * Section 12 of the UX spec: Rename is a named item in ⋯, as on the hub's
 * cards, not an unlabelled pencil beside the title; a test whose questions
 * are all gone offers "New questions" (the same link under the same name as
 * everywhere else), not "Build one like this".
 *
 * One 720 px column up to 1024 px; from there the library's container, the
 * details and actions on 5/12 and the results and contents on 7/12. One read (custom_test_get) draws the page; the bank is read for the
 * exam's pace and today's quota, from the cache the hub usually left.
 *
 * An id that is not a uuid never reaches the database (PostgREST would answer
 * 400 before the function could say "not found"): it gets the same calm
 * "We couldn't find that test" as an id that is not the student's.
 */
import { useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Loader2, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { useUserRole } from "@/hooks/use-user-role";
// The kit by file, never through its index: the index also carries the
// question renderer, and with it KaTeX (77 kB gzipped), which a page that
// never shows a question has no use for.
import NotFoundCard from "@/components/customTests/kit/NotFoundCard";
import Notice from "@/components/customTests/kit/Notice";
import ShareButton from "@/components/customTests/kit/ShareButton";
import SlowHint from "@/components/customTests/kit/SlowHint";
import StudentOnly from "@/components/customTests/kit/StudentOnly";
import { PageShell } from "@/components/customTests/hub/PageShell";
import { DeleteTestDialog, RenameTestDialog, useRetryGate, useShareLink, useStartTest } from "@/components/customTests/test/TestActions";
import ChangeRunDialog from "@/components/customTests/test/ChangeRunDialog";
import { TestContents, TestResults } from "@/components/customTests/test/TestHistory";
import { TestPageSkeleton } from "@/components/customTests/test/TestSkeletons";
import {
    ALL_GONE_LINE,
    NETWORK,
    NOT_FOUND_LINE,
    NOT_FOUND_TITLE,
    PAUSED_LINE,
    RECIPE_LINE,
    UNEXPECTED,
    activeDeadline,
    againLine,
    allGone,
    availableCount,
    builtLine,
    keepUnits,
    metaLine,
    missingNotice,
    modeMeaning,
    partsLine,
    resumeProgress,
    secondsUntil,
    testMinutes,
} from "@/components/customTests/test/testModel";
import { ctKeys, useCtBank, useCtShare, useCtTest, useCustomTestsGate } from "@/hooks/use-custom-tests";
import { ctServerNow, isCtApiError, isRefused } from "@/lib/customTests/api";
import { categoriesLabel, displayName, shareText } from "@/lib/customTests/names";
import { dailyLimitLine } from "@/lib/customTests/quick";
import { ctRoutes, ctShareUrl, isCtId } from "@/lib/customTests/routes";
import { limitsOf, paceFor, suggestedMinutes, timeReason } from "@/lib/customTests/setup";
import type { CtActiveAttempt, CtGate, CtRole, CtTestDetail } from "@/lib/customTests/types";
import { cn } from "@/lib/utils";
import { OUTLINE_HOVER } from "@/components/customTests/kit/targets";
import { openTry } from "@/components/customTests/kit/helpers";

const BACK = { to: ctRoutes.hub(), label: "My custom tests" };
const PRIMARY =
    "h-12 w-full rounded-xl bg-[#6C3EF4] px-5 text-base font-semibold text-white shadow-lg shadow-[#6C3EF4]/30 transition-colors hover:bg-[#5B2FE3] motion-reduce:transition-none";
const OUTLINE = cn("h-11 w-full rounded-xl font-semibold", OUTLINE_HOVER);
const HINT = "mt-1.5 text-[13px] leading-snug text-muted-foreground";
const DANGER = "text-[hsl(0_72%_42%)]";

// ── The states that are not the test ────────────────────────────────────────

const NotFound = () => (
    <PageShell title="Test not found" back={BACK} width="narrow">
        <NotFoundCard title={NOT_FOUND_TITLE} line={NOT_FOUND_LINE} action={{ label: "Go to my tests", to: ctRoutes.hub() }} />
    </PageShell>
);

const Loading = ({ onRetry }: { onRetry?: () => void }) => (
    <PageShell title="Custom test" back={BACK}>
        <div className="space-y-4">
            <TestPageSkeleton />
            {onRetry && <SlowHint loading onRetry={onRetry} />}
        </div>
    </PageShell>
);

// ── The primary, with its live clock ─────────────────────────────────────────

/**
 * "Resume", and under it "12 of 25 answered · 14:02 left", ticking. The tick
 * re-renders this block only. When the clock reaches 0 the sitting has run out: the
 * page reads the test again, and custom_test_get files the sitting, so the
 * button becomes "Same questions again" rather than resuming a dead clock.
 */
const ResumeButton = ({
    active,
    deadline,
    busy,
    onResume,
    onExpired,
}: {
    active: CtActiveAttempt;
    deadline: string | null;
    busy: boolean;
    onResume: () => void;
    onExpired: () => void;
}) => {
    const progressId = useId();
    // The server's clock (UX 4.13): the phone's own may be minutes out.
    const [left, setLeft] = useState(() => secondsUntil(deadline, ctServerNow()));
    const expiredRef = useRef(onExpired);
    expiredRef.current = onExpired;

    useEffect(() => {
        setLeft(secondsUntil(deadline, ctServerNow()));
        if (!deadline) return;
        const timer = window.setInterval(() => setLeft(secondsUntil(deadline, ctServerNow())), 1000);
        return () => window.clearInterval(timer);
    }, [deadline]);

    // Once per deadline: read the test now (a section clock has moved on), and
    // again after the 15 s the server allows a late save before it files a
    // whole-test sitting.
    const expired = left === 0;
    useEffect(() => {
        if (!expired) return;
        expiredRef.current();
        const again = window.setTimeout(() => expiredRef.current(), 16_000);
        return () => window.clearTimeout(again);
    }, [expired, deadline]);

    // "Resume", one line that never changes; where the sitting stands and the
    // ticking clock are the line under it, as "Same questions again" has its own.
    return (
        <div>
            <Button
                type="button"
                onClick={onResume}
                disabled={busy}
                aria-busy={busy || undefined}
                aria-describedby={progressId}
                className={PRIMARY}
            >
                {busy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" />}
                Resume
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Button>
            <p id={progressId} className={cn(HINT, "tabular-nums")}>
                {resumeProgress(active, left)}
            </p>
        </div>
    );
};

// ── The test ─────────────────────────────────────────────────────────────────

const TestView = ({ test, gate }: { test: CtTestDetail; gate: CtGate }) => {
    const navigate = useNavigate();
    const qc = useQueryClient();
    const { toast } = useToast();
    const { start, startingId } = useStartTest();
    const { prepare } = useShareLink();
    const share = useCtShare();
    const bankQuery = useCtBank();
    const bank = bankQuery.data && !isRefused(bankQuery.data) ? bankQuery.data : null;

    const [renaming, setRenaming] = useState(false);
    // The ⋯ the Rename and Delete dialogs were opened from: focus goes back to it when they close.
    const moreButton = useRef<HTMLButtonElement>(null);
    const [deleting, setDeleting] = useState(false);
    const [changing, setChanging] = useState(false);

    const limits = bank ? limitsOf(bank) : gate.limits;
    const pace = paceFor(bank, test.recipe?.scope?.categories ?? []);
    const suggest = (count: number) => suggestedMinutes(count, pace.seconds, limits.max_minutes);

    const gone = allGone(test);
    const notice = missingNotice(test);
    const available = availableCount(test);
    const parts = partsLine(test.sections, test.categories);
    const sharing = test.sharing && gate.sharing && (bank?.sharing ?? true);
    const blockedLine = dailyLimitLine(bank?.today, limits.max_tests_per_day);
    const busy = startingId === test.id;
    const recipeHref = ctRoutes.builder({ step: "setup", from: test.id });
    const message = shareText({ category: categoriesLabel(test.categories), n: test.question_count, minutes: testMinutes(test), link: "" }).trim();

    const refresh = () => qc.invalidateQueries({ queryKey: ctKeys.test(test.id) });

    const stopSharing = async () => {
        try {
            const result = await share.mutateAsync({ testId: test.id, enable: false });
            // Paused since the page was read: say so, as every other action
            // here does, rather than "Something went wrong" over a link that
            // stays exactly as it was.
            if (isRefused(result)) toast({ variant: "destructive", description: result.reason === "not_enabled" ? PAUSED_LINE : UNEXPECTED });
        } catch (e) {
            toast({ variant: "destructive", description: isCtApiError(e) && e.kind === "network" ? NETWORK : UNEXPECTED });
        }
    };

    // A destination, so a link (Cmd+click, copy, preview); at the daily limit
    // there is nowhere to go, so a disabled button instead.
    const recipeButton = (label: string, className?: string) =>
        blockedLine ? (
            <Button type="button" variant="outline" disabled className={cn(OUTLINE, className)}>
                {label}
            </Button>
        ) : (
            <Button asChild variant="outline" className={cn(OUTLINE, className)}>
                <Link to={recipeHref}>{label}</Link>
            </Button>
        );

    let actions;
    if (gone) {
        // Nothing here can be taken any more: building one like it is the
        // thing to do (the purple button), deleting it the quiet way out.
        actions = (
            <div className="space-y-3">
                <Notice tone="amber" text={ALL_GONE_LINE} />
                <div>
                    {blockedLine ? (
                        <Button type="button" disabled className={PRIMARY}>
                            New questions
                        </Button>
                    ) : (
                        <Button asChild className={PRIMARY}>
                            <Link to={recipeHref}>New questions</Link>
                        </Button>
                    )}
                    <p className={HINT}>{blockedLine ?? RECIPE_LINE}</p>
                </div>
                <Button type="button" variant="ghost" onClick={() => setDeleting(true)} className={cn(OUTLINE, DANGER, "hover:bg-[hsl(0_84%_60%/0.08)] hover:text-[hsl(0_72%_38%)]")}>
                    Delete
                </Button>
            </div>
        );
    } else {
        let primary;
        if (test.active) {
            primary = (
                <ResumeButton
                    active={{ ...test.active, ...openTry(test) }}
                    deadline={activeDeadline(test.timing, test.active)}
                    busy={busy}
                    onResume={() => void start(test.id)}
                    onExpired={refresh}
                />
            );
        } else if (test.last) {
            primary = (
                <div>
                    <Button type="button" onClick={() => void start(test.id)} disabled={busy} aria-busy={busy || undefined} className={PRIMARY}>
                        {busy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" />}
                        Same questions again
                        <ArrowRight aria-hidden="true" className="h-4 w-4" />
                    </Button>
                    <p className={HINT}>{againLine(available, !!notice)}</p>
                </div>
            );
        } else {
            primary = (
                <Button type="button" onClick={() => void start(test.id)} disabled={busy} aria-busy={busy || undefined} className={PRIMARY}>
                    {busy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" />}
                    Start test
                </Button>
            );
        }

        actions = (
            <div className="space-y-4">
                {notice && <Notice tone="amber" text={notice} />}
                {primary}
                {test.last && (
                    <div>
                        {recipeButton("New questions")}
                        <p className={HINT}>{blockedLine ?? RECIPE_LINE}</p>
                    </div>
                )}
                {/* One row at every width, every label on one line: below 360 px Share is its icon alone, so "Change mode or time" never wraps and ⋯ never drops to a line of its own. */}
                <div className="flex items-stretch gap-2">
                    {sharing && (
                        <ShareButton
                            url={test.share_code ? ctShareUrl(test.share_code) : null}
                            text={message}
                            title={test.name}
                            onPrepare={() => prepare(test)}
                            iconOnlyBelow={360}
                        />
                    )}
                    <Button
                        type="button"
                        variant="outline"
                        onClick={() => setChanging(true)}
                        className={cn("h-11 min-w-0 flex-1 whitespace-nowrap rounded-xl px-3", OUTLINE_HOVER)}
                    >
                        Change mode or time
                    </Button>
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button ref={moreButton} type="button" variant="outline" size="icon" aria-label="More actions" className={cn("h-11 w-11 shrink-0 rounded-xl", OUTLINE_HOVER)}>
                                <MoreHorizontal aria-hidden="true" />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="min-w-[11rem]">
                            <DropdownMenuItem className="min-h-11" onSelect={() => setRenaming(true)}>
                                Rename
                            </DropdownMenuItem>
                            {test.share_code && (
                                <DropdownMenuItem className="min-h-11" onSelect={() => void stopSharing()}>
                                    Stop sharing
                                </DropdownMenuItem>
                            )}
                            <DropdownMenuItem className={cn("min-h-11", DANGER, "focus:text-[hsl(0_72%_42%)]")} onSelect={() => setDeleting(true)}>
                                Delete
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </div>
        );
    }

    return (
        <PageShell title={test.name} back={BACK}>
            {/* One column, 720 px, up to 1024; from there what it is and what to do on the left, results and contents on the right. */}
            <div className="grid max-w-[720px] gap-8 lg:max-w-none lg:grid-cols-12 lg:gap-10">
                <div className="min-w-0 space-y-5 lg:col-span-5">
                    <header className="space-y-2">
                        <h1 className="break-words font-display text-2xl font-bold leading-tight tracking-tight text-foreground [text-wrap:balance]">
                            {test.shared_by && <span className="text-muted-foreground">From {test.shared_by} · </span>}
                            {displayName(test.name, test.categories)}
                        </h1>
                        <div className="space-y-0.5 text-sm text-muted-foreground [font-variant-numeric:tabular-nums]">
                            <p className="font-medium text-foreground/80">{keepUnits(metaLine(test))}</p>
                            <p>{modeMeaning(test.mode)}</p>
                            {parts && <p>{keepUnits(parts)}</p>}
                            <p>{keepUnits(builtLine(test))}</p>
                        </div>
                    </header>
                    {actions}
                </div>

                <div className="min-w-0 space-y-8 lg:col-span-7">
                    <TestResults attempts={test.attempt_list} />
                    {!gone && <TestContents contents={test.contents} />}
                </div>
            </div>

            {/* Opened from the ⋯ menu: focus goes back to the ⋯ when they close. */}
            <RenameTestDialog test={renaming ? test : null} onClose={() => setRenaming(false)} returnFocus={() => moreButton.current} />
            <DeleteTestDialog
                test={deleting ? test : null}
                onClose={() => setDeleting(false)}
                returnFocus={() => moreButton.current}
                onDeleted={() => navigate(ctRoutes.hub(), { replace: true })}
            />
            <ChangeRunDialog
                open={changing}
                onOpenChange={setChanging}
                test={test}
                available={available}
                suggest={suggest}
                paceText={timeReason(pace)}
                limits={limits}
            />
        </PageShell>
    );
};

// ── The page ─────────────────────────────────────────────────────────────────

const TestBody = ({ testId, gate }: { testId: string | undefined; gate: CtGate }) => {
    const valid = isCtId(testId);
    const query = useCtTest(valid ? testId : null, valid);

    if (!valid) return <NotFound />;
    if (query.isPending) return <Loading onRetry={() => void query.refetch()} />;
    const data = query.data;
    if (data && isRefused(data) && data.reason === "not_found") return <NotFound />;
    if (!data || isRefused(data)) {
        return (
            <PageShell title="Custom test" back={BACK} width="narrow">
                <Notice tone="error" text={UNEXPECTED} actions={[{ label: "Try again", onClick: () => void query.refetch() }]} />
            </PageShell>
        );
    }
    return <TestView test={data} gate={gate} />;
};

const CustomTestPage = () => {
    const { testId } = useParams();
    const retryGate = useRetryGate();
    const gate = useCustomTestsGate();
    const { role, loading } = useUserRole();
    const ctRole: CtRole | null = loading ? null : role ?? "guest";

    // The test read has the last word on the gate, like the hub's bank read:
    // a function that is not there means the migration is not either, and
    // not_enabled means paused even when the settings were read before the
    // admin flipped the switch. The query is shared with TestBody by its key.
    const valid = isCtId(testId);
    const probe = useCtTest(valid ? testId : null, valid && ctRole === "student" && gate.state === "on");
    const missing = isCtApiError(probe.error) && probe.error.kind === "missing";
    const refused = probe.data && isRefused(probe.data) ? probe.data.reason : null;
    const state: CtGate["state"] = missing ? "absent" : refused === "not_enabled" ? "off" : gate.state;
    const shownRole: CtRole | null = refused === "not_student" ? "creator" : ctRole;

    // Until the settings and the account are known there is only the
    // skeleton; after 8 s it says the connection is slow (UX 5, "Slow"), and
    // Try again asks for the settings again.
    return (
        <StudentOnly gate={{ state }} role={shownRole} fallback={<Loading onRetry={() => void retryGate()} />}>
            <TestBody testId={testId} gate={gate} />
        </StudentOnly>
    );
};

export default CustomTestPage;
