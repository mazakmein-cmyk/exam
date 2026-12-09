/**
 * /custom-tests/s/:code — where a share link lands (docs/custom-tests-ux.md
 * 3.11 and the share rows of section 5).
 *
 *                 MockSetu
 *   Rahul shared a test with you
 *   ┌ SSC MTS · Mixed · 50 Q ─────────────┐
 *   │ 50 questions · 50 min · Exam mode   │
 *   │ Answers at the end, like the real exam. │
 *   │ Maths 13 · Reasoning 12 · …         │
 *   │ From real SSC MTS papers            │
 *   └─────────────────────────────────────┘
 *   Rahul won't see your answers or your result.
 *   [ Add to my tests & start → ]      guest: "Log in to take it"
 *   ( Build your own test instead )
 *
 * It works signed out: custom_test_shared answers anyone, and never with a
 * question. A guest is sent to log in and brought back here with the button
 * in view; nothing is accepted on their behalf. The same link twice opens the
 * same copy ("Open my copy"); the owner is told "This is your test." A creator
 * gets the kit's student-accounts page; a stopped or mistyped link, and
 * sharing switched off, each say so and offer to build a test instead.
 *
 * Centred, 480 px at every width.
 */
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import MockSetuLogo from "@/components/MockSetuLogo";
import SEO from "@/components/SEO";
// The kit by file, never through its index: the index also carries the
// question renderer, and with it KaTeX (77 kB gzipped). This page never shows
// a question, and is often the first page a friend ever opens.
import NotFoundCard from "@/components/customTests/kit/NotFoundCard";
import Notice from "@/components/customTests/kit/Notice";
import SlowHint from "@/components/customTests/kit/SlowHint";
import StudentOnly from "@/components/customTests/kit/StudentOnly";
import ShareCard from "@/components/customTests/test/ShareCard";
import { ShareSkeleton } from "@/components/customTests/test/TestSkeletons";
import { useRetryGate, useStartTestOutcome } from "@/components/customTests/test/TestActions";
import {
    NETWORK,
    PAUSED_LINE,
    SHARING_PAUSED,
    SHARING_PAUSED_LINE,
    UNEXPECTED,
    DEAD_LINK_TITLE,
    deadLinkReason,
    ownCopyLine,
    sharedHeading,
} from "@/components/customTests/test/testModel";
import { ctKeys, useCtAccept, useCtShared, useCustomTestsGate } from "@/hooks/use-custom-tests";
import { useUserRole } from "@/hooks/use-user-role";
import { ctList, isCtApiError, isRefused } from "@/lib/customTests/api";
import { safeReturnTo } from "@/lib/authReturnIntent";
import { ctRoutes } from "@/lib/customTests/routes";
import type { CtGate, CtRefused, CtRole, CtShared } from "@/lib/customTests/types";
import { OUTLINE_HOVER } from "@/components/customTests/kit/targets";
import { cn } from "@/lib/utils";

// Only a student at the saved-tests limit ever sees this dialog, so it is
// fetched when needed rather than with the page a friend opens first.
const SavedLimitDialog = lazy(() =>
    import("@/components/customTests/builder/SavedLimitDialog").then((m) => ({ default: m.SavedLimitDialog })),
);

/** The code as custom_test_shared reads it. */
const cleanCode = (code: string) => code.trim().toLowerCase();

const PRIMARY =
    "h-12 w-full rounded-xl bg-[#6C3EF4] px-5 text-base font-semibold text-white shadow-lg shadow-[#6C3EF4]/30 transition-colors hover:bg-[#5B2FE3] motion-reduce:transition-none";
const OUTLINE = cn("h-11 w-full rounded-xl font-semibold", OUTLINE_HOVER);
/** The anchor login returns to, so the button is in view (and focused) on the way back. */
const TAKE_HASH = "#take";

const Frame = ({ children }: { children: ReactNode }) => {
    const { pathname } = useLocation();
    return (
        <div className="min-h-screen bg-background">
            <SEO
                title="A test shared with you | MockSetu"
                description="Take a practice test built from real exam papers on MockSetu."
                path={pathname}
                noindex
            />
            <main className="mx-auto w-full max-w-[480px] px-4 pb-12 pt-8">
                <Link
                    to="/"
                    aria-label="MockSetu Home"
                    className="mx-auto mb-8 flex min-h-11 w-fit items-center gap-2.5 rounded-lg px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    <MockSetuLogo />
                    <span className="text-[17px] font-bold tracking-[-0.02em] text-foreground">
                        Mock<span className="text-gradient">Setu</span>
                    </span>
                </Link>
                {children}
            </main>
        </div>
    );
};

/**
 * A link that cannot be taken: the kit's one "couldn't find it" card — what
 * happened as the heading, why as the line under it, and a way to build one
 * instead.
 */
const Dead = ({ title, line, buildHref }: { title: string; line?: string; buildHref: string }) => (
    <NotFoundCard title={title} line={line} action={{ label: "Build your own test", to: buildHref }} />
);

type BodyProps = { code: string; role: "guest" | "student"; gate: CtGate };

const ShareBody = ({ code, role, gate }: BodyProps) => {
    const navigate = useNavigate();
    const location = useLocation();
    const qc = useQueryClient();
    const query = useCtShared(code);
    const accept = useCtAccept();
    const { start } = useStartTestOutcome();
    const [taking, setTaking] = useState(false);
    const [limit, setLimit] = useState<CtRefused | null>(null);
    const [error, setError] = useState<string | null>(null);
    const takeRef = useRef<HTMLDivElement>(null);

    const shared: CtShared | null = query.data && !isRefused(query.data) ? query.data : null;
    const buildHref = role === "student" ? ctRoutes.builder() : ctRoutes.hub();
    // Login comes back to this very link, at the button (#take), and presses nothing.
    const back = safeReturnTo(`${location.pathname}${location.search}${TAKE_HASH}`) ?? ctRoutes.share(code);
    const loginHref = `/student-auth?returnTo=${encodeURIComponent(back)}`;

    // Back from login: the button in view and focused, never pressed for them.
    const ready = !!shared?.alive;
    useEffect(() => {
        if (!ready || role !== "student" || location.hash !== TAKE_HASH) return;
        const box = takeRef.current;
        box?.scrollIntoView?.({ block: "center" });
        box?.querySelector<HTMLElement>("a, button")?.focus();
    }, [ready, role, location.hash]);

    if (query.isPending) {
        return (
            <div className="space-y-4">
                <ShareSkeleton />
                <SlowHint loading onRetry={() => void query.refetch()} />
            </div>
        );
    }
    if (!shared) {
        return <Notice tone="error" text={UNEXPECTED} actions={[{ label: "Try again", onClick: () => void query.refetch() }]} />;
    }
    if (!shared.sharing) return <Dead title={SHARING_PAUSED} line={SHARING_PAUSED_LINE} buildHref={buildHref} />;
    if (!shared.alive) return <Dead title={DEAD_LINK_TITLE} line={deadLinkReason(shared.shared_by)} buildHref={buildHref} />;

    const failed = (e: unknown) => {
        setTaking(false);
        // The session ran out while the page was open: the same way back as a
        // guest's, rather than "Something went wrong" and a Try again that can
        // only fail again.
        if (isCtApiError(e) && e.kind === "auth") {
            navigate(loginHref);
            return;
        }
        setError(isCtApiError(e) && e.kind === "network" ? NETWORK : UNEXPECTED);
    };

    const take = async () => {
        if (taking) return;
        setTaking(true);
        setError(null);
        try {
            const result = await accept.mutateAsync(code);
            if (isRefused(result)) {
                setTaking(false);
                if (result.reason === "saved_limit") setLimit(result);
                else if (result.reason === "not_enabled") setError(PAUSED_LINE);
                // The link died or sharing stopped while this page was open: read it again and say which.
                else if (result.reason === "sharing_off" || result.reason === "not_found") void query.refetch();
                else setError(UNEXPECTED);
                return;
            }
            const outcome = await start(result.id);
            // The copy exists either way; if it could not open (the toast says why), show its page.
            if (outcome !== "started") navigate(ctRoutes.test(result.id));
        } catch (e) {
            failed(e);
        }
    };

    const openOwn = async () => {
        if (taking) return;
        setTaking(true);
        setError(null);
        try {
            // The owner's own test is found in their own list, by its code —
            // never through custom_test_accept. Accept is refused while sharing
            // is paused, and if the account changed in another tab since this
            // page was read, it would quietly make a copy for that account and
            // count it against their saved tests. Reading the list writes nothing.
            const list = await qc.fetchQuery({ queryKey: ctKeys.list(), queryFn: ctList });
            if (isRefused(list)) {
                setTaking(false);
                setError(list.reason === "not_enabled" ? PAUSED_LINE : UNEXPECTED);
                return;
            }
            const own = list.tests.find((t) => t.share_code && cleanCode(t.share_code) === cleanCode(code));
            if (!own) {
                // Not this account's link any more (stopped, or another account):
                // read the link again and show what it is now.
                setTaking(false);
                void query.refetch();
                return;
            }
            navigate(ctRoutes.test(own.id));
        } catch (e) {
            failed(e);
        }
    };

    const spinner = taking && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" />;

    if (shared.is_owner) {
        return (
            <div className="space-y-5">
                <h1 className="font-display text-2xl font-bold leading-tight tracking-tight text-foreground [text-wrap:balance]">This is your test.</h1>
                <ShareCard shared={shared} />
                {error && <Notice tone="error" text={error} />}
                <Button type="button" onClick={openOwn} aria-disabled={taking || undefined} aria-busy={taking || undefined} className={PRIMARY}>
                    {spinner}
                    Open it
                </Button>
            </div>
        );
    }

    let primary: ReactNode;
    if (role === "guest") {
        primary = (
            <Button asChild className={PRIMARY}>
                <Link to={loginHref}>Log in to take it</Link>
            </Button>
        );
    } else if (shared.mine && !taking) {
        primary = (
            <Button asChild className={PRIMARY}>
                <Link to={ctRoutes.test(shared.mine)}>Open my copy</Link>
            </Button>
        );
    } else {
        primary = (
            <Button type="button" onClick={take} aria-disabled={taking || undefined} aria-busy={taking || undefined} className={PRIMARY}>
                {spinner}
                Add to my tests & start
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Button>
        );
    }

    return (
        <div className="space-y-5">
            <h1 className="font-display text-2xl font-bold leading-tight tracking-tight text-foreground [text-wrap:balance]">{sharedHeading(shared.shared_by)}</h1>
            <ShareCard shared={shared} />
            <p className="text-sm leading-relaxed text-muted-foreground [text-wrap:balance]">{ownCopyLine(shared.shared_by)}</p>
            {error && <Notice tone="error" text={error} actions={error === PAUSED_LINE ? [] : [{ label: "Try again", onClick: () => void take() }]} />}
            <div ref={takeRef} id="take" className="scroll-mt-24 space-y-3">
                {primary}
                <Button asChild variant="outline" className={OUTLINE}>
                    <Link to={buildHref}>Build your own test instead</Link>
                </Button>
            </div>

            {limit && (
                <Suspense fallback={null}>
                    <SavedLimitDialog
                        open
                        limit={limit.limit ?? gate.limits.max_saved}
                        candidates={limit.candidates ?? []}
                        onCancel={() => setLimit(null)}
                        onFreed={() => {
                            setLimit(null);
                            void take();
                        }}
                    />
                </Suspense>
            )}
        </div>
    );
};

const CustomTestShare = () => {
    const { code = "" } = useParams();
    const retryGate = useRetryGate();
    const gate = useCustomTestsGate();
    const { role, loading } = useUserRole();
    const ctRole: CtRole | null = loading ? null : role ?? "guest";

    // The link's own read has the last word on whether the feature is there at
    // all (the same rule as the hub's bank read). Shared by key with ShareBody.
    const probe = useCtShared(code, gate.state === "on" && (ctRole === "guest" || ctRole === "student"));
    const missing = isCtApiError(probe.error) && probe.error.kind === "missing";
    // The link's read also knows when the whole feature was switched off after
    // the settings were read: that is the feature-paused page, not "sharing is paused".
    const paused = !!probe.data && !isRefused(probe.data) && probe.data.enabled === false;
    const state: CtGate["state"] = missing ? "absent" : paused ? "off" : gate.state;

    // Until the settings and the account are known there is only the
    // skeleton; after 8 s it says the connection is slow (UX 5, "Slow"), and
    // Try again asks for the settings again.
    const waiting = (
        <Frame>
            <div className="space-y-4">
                <ShareSkeleton />
                <SlowHint loading onRetry={() => void retryGate()} />
            </div>
        </Frame>
    );

    return (
        <StudentOnly gate={{ state }} role={ctRole} allowGuest fallback={waiting}>
            <Frame>
                <ShareBody code={code} role={ctRole === "student" ? "student" : "guest"} gate={gate} />
            </Frame>
        </StudentOnly>
    );
};

export default CustomTestShare;
