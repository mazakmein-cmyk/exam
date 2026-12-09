/**
 * CustomTestRunner — /custom-tests/:testId/attempt/:attemptId, where a student
 * takes a custom test (docs/custom-tests-ux.md 3.12–3.14, 4.13).
 *
 * Students only (StudentOnly). The sitting is loaded once:
 *   - the payload create + start left in the query cache (takeSeededStart),
 *     so a test opens without a second request; otherwise
 *   - custom_test_start(testId, attemptId), which resumes this sitting with
 *     the server's clock, or says it is already graded:
 *       expired          the clock filed it while the student was away
 *                        → the result, with "Your time ran out while you
 *                          were away. Here's your result."
 *       refused submitted → the result
 *       not_found / too_few → a calm message and the way back to the hub.
 * Whatever this phone had not had acknowledged is put back on top of the
 * server's answers and sent again (RunnerEngine).
 *
 * Ids from the URL are checked before anything is asked: a malformed one
 * would fail in PostgREST's cast, not come back as "not found".
 *
 * A start that got no answer (the line dropped; the browser often never says
 * "offline") is not "Something went wrong": the skeleton stays, the request
 * is tried again by itself (2, 4, 8, 15, 30 s) and at once on "online", and
 * after 8 s the slow-line hint offers Try again.
 *
 * The clock's offset is taken against the moment the payload's server_now
 * describes — the middle of the start request, or when create + start's
 * reply was put in the cache — never against when the runner got round to
 * showing it, which on a slow phone is seconds later.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import SEO from "@/components/SEO";
import { Skeleton } from "@/components/ui/skeleton";
import { Notice, RunnerSkeleton, SlowHint, StudentOnly } from "@/components/customTests/kit";
import RunnerFrame from "@/components/customTests/runner/RunnerFrame";
import RunnerMessage from "@/components/customTests/runner/RunnerMessage";
import RunnerScreen from "@/components/customTests/runner/RunnerScreen";
import type { RunnerExit } from "@/components/customTests/runner/runnerEngine";
import { RUNNER_COPY } from "@/components/customTests/runner/runnerText";
import { ctKeys, takeSeededStart, useCustomTestsGate } from "@/hooks/use-custom-tests";
import { useUserRole } from "@/hooks/use-user-role";
import { ctStart, isCtApiError, isRefused } from "@/lib/customTests/api";
import { browserStorage } from "@/lib/customTests/draft";
import { ctRoutes, isCtId } from "@/lib/customTests/routes";
import { clearRunner } from "@/lib/customTests/runnerState";
import type { CtRole, CtStartPayload } from "@/lib/customTests/types";

type Ending = "not_found" | "too_few" | "not_enabled" | "not_student";

type Load =
    | { kind: "loading" }
    | { kind: "error" }
    | { kind: "ready"; payload: CtStartPayload; receivedAt: number }
    | { kind: "ended"; reason: Ending };

/** A start with no answer is asked again by itself, this long after each failure. */
const START_RETRY_MS = [2000, 4000, 8000, 15000, 30000];

/** The frame with skeletons in it while the sitting is on its way. */
const LoadingFrame = ({ onRetry, failed = false }: { onRetry?: () => void; failed?: boolean }) => (
    <RunnerFrame
        header={
            <div className="mx-auto flex min-h-14 w-full max-w-7xl items-center gap-3 px-4 py-2" aria-hidden="true">
                <Skeleton className="h-5 w-48 max-w-[60%]" />
                <Skeleton className="ml-auto h-6 w-[5.75rem]" />
            </div>
        }
        bar={
            <div className="shrink-0 border-t border-border bg-card px-4 pb-[calc(0.5rem+env(safe-area-inset-bottom))] pt-2" aria-hidden="true">
                <div className="mx-auto flex w-full max-w-5xl items-center gap-2">
                    {/* The real bar's shapes: two 44 px icon buttons below 640 px (Clear, Palette), then the wide primary. */}
                    <Skeleton className="h-11 w-11 rounded-xl sm:w-20" />
                    <Skeleton className="h-11 w-11 rounded-xl sm:w-24 lg:hidden" />
                    <Skeleton className="ml-auto h-12 flex-1 rounded-xl sm:max-w-[16rem] lg:max-w-[18rem]" />
                </div>
            </div>
        }
    >
        <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-5xl space-y-4 px-4 pb-8 pt-5">
                {failed ? (
                    <Notice tone="error" text={RUNNER_COPY.unexpected} actions={onRetry ? [{ label: "Try again", onClick: onRetry }] : []} />
                ) : (
                    <>
                        <RunnerSkeleton />
                        {onRetry && <SlowHint loading onRetry={onRetry} />}
                    </>
                )}
            </div>
        </div>
    </RunnerFrame>
);

/** How a sitting that cannot go on ends. */
const Ended = ({ reason }: { reason: Ending }) => {
    if (reason === "not_enabled") return <StudentOnly gate={{ state: "off" }} role="student">{null}</StudentOnly>;
    if (reason === "not_student") return <StudentOnly gate={{ state: "on" }} role="creator">{null}</StudentOnly>;
    return <RunnerMessage reason={reason} />;
};

const RunnerLoader = ({ testId, attemptId }: { testId: string; attemptId: string }) => {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const [load, setLoad] = useState<Load>({ kind: "loading" });
    const [round, setRound] = useState(0);
    /** Starts in a row that got no answer; reset by one that did. */
    const misses = useRef(0);
    const waitingForLine = useRef(false);

    const toResult = useCallback(
        (id: string, expired: boolean) => navigate(ctRoutes.result(id), { replace: true, state: expired ? { ctExpired: true } : undefined }),
        [navigate],
    );

    // Back online while a start is waiting for the line: ask at once.
    useEffect(() => {
        const online = () => {
            if (waitingForLine.current) setRound((r) => r + 1);
        };
        window.addEventListener("online", online);
        return () => window.removeEventListener("online", online);
    }, []);

    useEffect(() => {
        let live = true;
        let again: ReturnType<typeof setTimeout> | undefined;
        waitingForLine.current = false;
        // When create + start's reply landed in the cache: its server_now describes that moment.
        const seededAt = queryClient.getQueryState(ctKeys.start(attemptId))?.dataUpdatedAt;
        const seeded = takeSeededStart(queryClient, attemptId);
        if (seeded && seeded.attempt.id === attemptId && seeded.attempt.test_id === testId) {
            setLoad({ kind: "ready", payload: seeded, receivedAt: seededAt || Date.now() });
            return;
        }
        setLoad({ kind: "loading" });
        const sentAt = Date.now();
        ctStart(testId, attemptId).then(
            (res) => {
                if (!live) return;
                misses.current = 0;
                const receivedAt = Math.round((sentAt + Date.now()) / 2);
                if (isRefused(res)) {
                    if (res.reason === "submitted" || res.reason === "time_up") {
                        clearRunner(browserStorage(), attemptId);
                        toResult(res.attempt_id ?? attemptId, res.reason === "time_up");
                        return;
                    }
                    const known: Ending[] = ["too_few", "not_enabled", "not_student"];
                    setLoad({ kind: "ended", reason: known.includes(res.reason as Ending) ? (res.reason as Ending) : "not_found" });
                    if (res.reason === "not_found") clearRunner(browserStorage(), attemptId);
                    return;
                }
                if (res.expired) {
                    clearRunner(browserStorage(), attemptId);
                    toResult(res.attempt.id, true);
                    return;
                }
                setLoad({ kind: "ready", payload: res, receivedAt });
            },
            (e) => {
                if (!live) return;
                // The migration is not there: no feature to show, as on every other route.
                if (isCtApiError(e) && e.kind === "missing") navigate("/marketplace", { replace: true });
                else if (isCtApiError(e) && e.kind === "network") {
                    // No answer is not an error: keep the skeleton and ask again.
                    waitingForLine.current = true;
                    const delay = START_RETRY_MS[Math.min(misses.current, START_RETRY_MS.length - 1)];
                    misses.current++;
                    again = setTimeout(() => setRound((r) => r + 1), delay);
                } else setLoad({ kind: "error" });
            },
        );
        return () => {
            live = false;
            if (again) clearTimeout(again);
        };
    }, [testId, attemptId, round, queryClient, navigate, toResult]);

    const onExit = useCallback(
        (exit: RunnerExit) => {
            if (exit.to === "result") toResult(exit.attemptId, exit.expired);
            else setLoad({ kind: "ended", reason: exit.reason });
        },
        [toResult],
    );

    const retry = () => setRound((r) => r + 1);

    if (load.kind === "ended") return <Ended reason={load.reason} />;
    if (load.kind === "error") return <LoadingFrame failed onRetry={retry} />;
    if (load.kind === "loading") return <LoadingFrame onRetry={retry} />;
    return <RunnerScreen key={load.payload.attempt.id} payload={load.payload} testId={testId} onExit={onExit} receivedAt={load.receivedAt} />;
};

const CustomTestRunner = () => {
    const { testId, attemptId } = useParams();
    const gate = useCustomTestsGate();
    const { role, loading } = useUserRole();
    const ctRole: CtRole | null = loading ? null : role ?? "guest";
    const valid = isCtId(testId) && isCtId(attemptId);

    return (
        <>
            <SEO
                title="Custom test | MockSetu"
                description="A test you built from real exam papers."
                path={valid ? ctRoutes.attempt(testId, attemptId) : ctRoutes.hub()}
                noindex
            />
            <StudentOnly gate={gate} role={ctRole} fallback={<LoadingFrame />}>
                {valid ? <RunnerLoader testId={testId} attemptId={attemptId} /> : <RunnerMessage reason="not_found" />}
            </StudentOnly>
        </>
    );
};

export default CustomTestRunner;
