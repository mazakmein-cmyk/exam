/**
 * AskBody — the lazily loaded part of "Create custom test with AI" (contract
 * 9.2, 14; plan 9.2). Loaded the first time the window opens; the frame
 * (AskWindow.tsx) shows "Loading…" until then.
 *
 * AskHost holds the conversation: one turn.ts session for as long as the frame
 * is mounted (the hub keeps it while it is on screen), so closing and opening
 * the window again shows the thread. It draws nothing. It follows the frame's
 * props into the session — `open` (open / close: the status on open and the
 * note on close are the session's), the library (setLibrary), the hub's
 * exam (setHubExam) and what its My tests shows (setMyTests) — and wires
 * the session out: an exam tap goes through the hub's onCategory, "Log in"
 * through onLogin, the hand-off replaces the address with "Your test"
 * (/custom-tests/new?step=setup&ask=1). Trees go through the query client
 * under the builder's own cache key (ctKeys.tree), so the hub's tree and
 * the window's are one cache entry.
 *
 * AskBody (the default export) draws one open window: the thread, the answers
 * of the open question, the summary card, the box and the line under it. It
 * calls nothing but the session.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ctKeys, useCustomTestsGate } from "@/hooks/use-custom-tests";
import { ctTree } from "@/lib/customTests/api";
import { ctRoutes } from "@/lib/customTests/routes";
import { askSettings } from "@/lib/customTests/ask/settings";
import { askLiveIo, createAskSession } from "@/lib/customTests/ask/turn";
import type { AskSession } from "@/lib/customTests/ask/turn";
import type { AskLink, AskOffer } from "@/lib/customTests/ask/types";
import type { CtScope } from "@/lib/customTests/types";
import type { AskWindowProps } from "./AskWindow";
import AskThread from "./AskThread";
import AskAnswers from "./AskAnswers";
import AskBox from "./AskBox";
import type { AskDraft } from "./AskBox";

/** What the host hands the frame once the conversation can be drawn. */
export type AskHandle = {
    session: AskSession;
    /** What is typed in the box, kept while the window is closed (and the unsent message already put back). */
    draft: AskDraft;
};

export type AskHostProps = AskWindowProps & { onReady: (handle: AskHandle) => void };

/** The builder's own staleness for a tree (use-custom-tests.ts: five minutes). */
const TREE_STALE_MS = 5 * 60_000;

/** The longest the first open waits for ct_ask_status() before the body is drawn anyway. */
const FIRST_STATUS_WAIT_MS = 1500;

/** Room left above the newest item when it is scrolled into view. */
const NEWEST_GAP_PX = 12;

/** The id of the hub's "My custom tests" heading (MyTests.tsx): "Open My tests" lands there. */
const MY_TESTS_ID = "ct-my-tests";

export function AskHost(props: AskHostProps) {
    const qc = useQueryClient();
    const navigate = useNavigate();
    const gate = useCustomTestsGate();
    const latest = useRef(props);
    const nav = useRef(navigate);
    useLayoutEffect(() => {
        latest.current = props;
        nav.current = navigate;
    });

    // The signed-in account, read synchronously by the session.
    const account = useRef<string | null>(null);
    const [authKnown, setAuthKnown] = useState(false);
    useEffect(() => {
        let live = true;
        let heard = false;
        let unsubscribe: (() => void) | null = null;
        const known = () => {
            if (live) setAuthKnown(true);
        };
        try {
            const { data } = supabase.auth.onAuthStateChange((_event, session) => {
                heard = true;
                account.current = session?.user?.id ?? null;
                known();
            });
            unsubscribe = () => data?.subscription?.unsubscribe();
        } catch {
            /* no auth on this client */
        }
        try {
            supabase.auth.getSession().then(
                ({ data }) => {
                    if (!heard) account.current = data?.session?.user?.id ?? null;
                    known();
                },
                () => known(),
            );
        } catch {
            known();
        }
        return () => {
            live = false;
            unsubscribe?.();
        };
    }, []);

    const [handle] = useState<AskHandle>(() => {
        const tree = (scope: CtScope) =>
            qc.fetchQuery({ queryKey: ctKeys.tree(scope), queryFn: () => ctTree(scope), staleTime: TREE_STALE_MS });
        const session = createAskSession({
            bank: props.bank,
            limits: props.limits,
            category: props.category,
            myTests: props.myTests,
            perStudent: askSettings(gate)?.per_student ?? null,
            io: askLiveIo({ tree, account: () => account.current }),
            onExam: (category) => latest.current.onCategory(category),
            onHandoff: () => nav.current(ctRoutes.builder({ step: "setup", ask: true }), { replace: true }),
            onLogin: () => latest.current.onLogin(),
        });
        return { session, draft: { text: "" } };
    });
    const { session } = handle;

    useEffect(() => {
        session.setLibrary(props.bank, props.limits);
    }, [session, props.bank, props.limits]);
    useEffect(() => {
        session.setHubExam(props.category);
    }, [session, props.category]);
    // (final review, F-1) What the hub's My tests shows, for the next message ("Open My tests" only where it leads).
    useEffect(() => {
        session.setMyTests(props.myTests);
    }, [session, props.myTests]);

    // Open and close follow the frame; open waits for auth, so the status is asked for the right account.
    // The first time, "Loading…" stays until the status has answered (at most FIRST_STATUS_WAIT_MS), so
    // the line under the box is never first drawn as "AI may read" for a student the status says no to.
    const ready = useRef(false);
    /** The first open's wait for the status: cleared when the hub leaves, so no timer outlives the window. */
    const firstWait = useRef<{ timer: ReturnType<typeof setTimeout> | null; gone: boolean }>({ timer: null, gone: false });
    useEffect(() => {
        if (!authKnown) return;
        if (!props.open) {
            session.close();
            return;
        }
        const run = session.open();
        if (ready.current) return;
        ready.current = true;
        const wait = firstWait.current;
        let done = false;
        const go = () => {
            if (done || wait.gone) return;
            done = true;
            if (wait.timer != null) clearTimeout(wait.timer);
            wait.timer = null;
            latest.current.onReady(handle);
        };
        void run.then(go, go);
        wait.timer = setTimeout(go, FIRST_STATUS_WAIT_MS);
    }, [session, handle, props.open, authKnown]);
    // Leaving the hub: the note goes, any reading is stopped, the first open's wait ends.
    useEffect(() => {
        const wait = firstWait.current;
        wait.gone = false;
        return () => {
            wait.gone = true;
            if (wait.timer != null) clearTimeout(wait.timer);
            wait.timer = null;
            session.close();
        };
    }, [session]);
    return null;
}

export type AskBodyProps = {
    handle: AskHandle;
    /** The on-screen keyboard is open: the summary card is its one line. */
    keyboard: boolean;
    /** The visible height in px while the keyboard is open, else null: the thread follows each change of it. */
    visibleHeight?: number | null;
    onClose: () => void;
    /** Close, then put focus on this element of the hub. */
    closeTo: (elementId: string) => void;
};

function reducedMotion(): boolean {
    try {
        return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    } catch {
        return false;
    }
}

const AskBody = ({ handle, keyboard, visibleHeight = null, closeTo }: AskBodyProps) => {
    const { session } = handle;
    const snap = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
    const navigate = useNavigate();
    const scrollRef = useRef<HTMLDivElement>(null);
    const logRef = useRef<HTMLDivElement>(null);

    // After every change of the thread or the answers, the newest item is brought in view FROM ITS TOP:
    // the opening's first line, a reply's lines and its question, then the answers under it. Scrolling to
    // the very bottom would show a 360 px screen (less with the keyboard up) the last answers alone, the
    // question that asks them above the fold. A short tail ends at the bottom (the browser clamps).
    // (integration) Also when the on-screen keyboard opens, rises or closes: the scrolling area gets shorter
    // from its bottom edge and a browser keeps the scroll offset, so the reply just read was left under the
    // keyboard the moment the box was tapped to answer it (seen on the keyboard screenshot).
    useEffect(() => {
        const el = scrollRef.current;
        if (!el) return;
        const log = logRef.current;
        const items = log ? [...log.children].filter((c) => !c.hasAttribute("data-ask-reading")) : [];
        const newest = items[items.length - 1] as HTMLElement | undefined;
        let top = el.scrollHeight;
        if (newest) {
            const at = newest.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - NEWEST_GAP_PX;
            if (Number.isFinite(at)) top = Math.max(0, Math.round(at));
        }
        if (typeof el.scrollTo === "function") el.scrollTo({ top, behavior: reducedMotion() ? "auto" : "smooth" });
        else el.scrollTop = top;
    }, [snap.thread, snap.view, snap.busy, snap.slow, keyboard, visibleHeight]);

    /** After a tap the answers it came from are gone: focus stays in the window, on the conversation. */
    const keepFocus = useCallback(() => {
        const a = document.activeElement as HTMLElement | null;
        const lost = !a || a === document.body || !a.isConnected || a.getAttribute("role") === "dialog";
        if (lost) logRef.current?.focus({ preventScroll: true });
    }, []);
    const after = useCallback(
        (p: Promise<void>) => {
            void p.then(() => requestAnimationFrame(keepFocus), () => undefined);
            requestAnimationFrame(keepFocus);
        },
        [keepFocus],
    );

    const onTap = (offers: AskOffer[]) => after(session.tap(offers));
    const onLink = (link: AskLink) => {
        if (link === "login") session.login();
        else if (link === "library") {
            session.close();
            navigate(ctRoutes.library("mock"), { replace: true });
        } else closeTo(MY_TESTS_ID);
    };

    const live = !snap.busy && snap.view ? snap.view : null;
    // "The test so far" rides on the last reply, after a message or a tap; the summary card says it itself.
    const lastItem = snap.thread[snap.thread.length - 1];
    const soFarOn =
        !snap.busy && snap.soFar && snap.view && !snap.view.summary && !snap.view.ending && lastItem?.kind === "reply" ? lastItem.id : null;
    // The card and the question's note stand under the thread, outside the live region: the newest reply says
    // their words too (hidden from sight), only while they are on screen, so nothing stale stays in an older reply.
    const newestReply = live && lastItem?.kind === "reply" ? lastItem.id : null;
    const summarySaid = newestReply != null && live?.summary ? { id: newestReply, line: live.summary } : null;
    const noteSaid = newestReply != null && live?.question?.note ? { id: newestReply, line: live.question.note } : null;
    // The extra answers stand under the lines of the latest reply, the one they came with (the same list: a
    // step with nothing to show keeps the view it had), and are taken when a tap is: while nothing is being
    // read. A past reply never shows them.
    const latestReply = live && live.extras.length > 0 ? [...snap.thread].reverse().find((x) => x.kind === "reply") : undefined;
    const extrasOn = live && latestReply?.kind === "reply" && latestReply.view.extras === live.extras ? latestReply.id : null;

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            {/* No bottom padding on the scrolling area itself: a browser keeps a sticky element out of its
                scroll container's padding, so the "Practise these N" button (AskAnswers) would stop 16 px
                short of the bottom edge with the answers showing through under it. The 16 px under the
                thread are an ::after block instead. */}
            <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-4 after:block after:h-4 after:content-['']">
                <AskThread
                    ref={logRef}
                    thread={snap.thread}
                    busy={snap.busy}
                    slow={snap.slow}
                    canSend={snap.canSend}
                    exam={snap.exam?.category ?? null}
                    soFar={soFarOn != null ? { id: soFarOn, line: snap.soFar as string } : null}
                    summary={summarySaid}
                    note={noteSaid}
                    extras={live && extrasOn != null ? { id: extrasOn, offers: live.extras } : null}
                    onExample={(text) => after(session.send(text))}
                    onTap={onTap}
                />
                {live && (
                    <AskAnswers
                        view={live}
                        keyboard={keyboard}
                        onTap={onTap}
                        onUndo={() => after(session.undo())}
                        onSkip={() => after(session.skip())}
                        onSee={() => after(session.see())}
                        onLink={onLink}
                    />
                )}
            </div>
            <AskBox
                draft={handle.draft}
                canSend={snap.canSend}
                blocked={!!snap.view && !snap.view.canSend}
                unsent={snap.unsent}
                under={snap.under}
                keyboard={keyboard}
                onSend={(text) => session.send(text)}
            />
        </div>
    );
};

export default AskBody;
