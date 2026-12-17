/**
 * AskWindow — the frame of "Create custom test with AI": the window over the
 * hub (docs/custom-tests-ask.md 9.2, 14; plan 9.2).
 *
 * The frame is all the hub's own chunk carries: a Radix Dialog in both sizes
 * (the whole screen on a phone, a panel about 440 px wide from 768 px; never a
 * Drawer: a sheet that can be dragged away fights with the text box and the
 * keyboard), the title, Close (the kit's 44 px target) and "Loading…". The
 * rest — the conversation (turn.ts and the reader under it), the thread and
 * the box — is in ./AskBody, loaded the first time the window opens. This
 * file may import React, the dialog pieces, copy.ts and types only (a test
 * pins the import graph).
 *
 * Two pieces come from that chunk:
 *  - AskHost, mounted beside the dialog from the first open on and kept while
 *    this frame is mounted: it holds the conversation, so the thread is there
 *    on the next open and leaving the hub ends it. It draws nothing.
 *  - AskBody, inside the dialog: draws the conversation while the window is
 *    open. Closed, the dialog renders nothing at all.
 *
 * Focus goes to the title on open, not to the box, so the keyboard does not
 * cover the opening before it is read; on close it goes back to the button
 * that opened the window (else the hub's AI button; "Open My tests" sends it
 * to My tests). Escape and Close call onClose and nothing else: the hub owns
 * the address. The panel follows the visible part of the screen
 * (window.visualViewport) on a phone, so the box stays above the on-screen
 * keyboard; under three quarters of the screen the keyboard counts as open and
 * the body draws the summary card as its one line. A pinch zoom also shrinks
 * the visible part: while the page is zoomed (scale over 1.01) the panel does
 * not follow it at all (the whole screen by its CSS, panned like any zoomed
 * page) and nothing counts as the keyboard.
 *
 * The lazy part can fail to arrive (a weak network; a deploy since the hub was
 * loaded, so the old chunk is gone). That never takes the hub down: each lazy
 * part sits in a boundary, the window then says so in one line beside Close,
 * and the next open tries again (React.lazy keeps a failed import, so the next
 * try makes new lazy parts).
 */
import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import CtDialogContent from "@/components/customTests/kit/CtDialogContent";
import { windowLoadFailed, windowLoading, windowTitle } from "@/lib/customTests/ask/copy";
import type { CtBank, CtLimits } from "@/lib/customTests/types";
import type { AskHandle } from "./AskBody";

export type AskWindowProps = {
    /** Whether the window is on screen. The hub derives it from the address (?ask=1). */
    open: boolean;
    /**
     * Close and Escape. The hub owns the address: it goes back one entry when
     * it pushed ?ask=1 itself, else replaces the address with the hub's.
     * (The hand-off does not call this: the window navigates to the builder
     * with `replace` itself.)
     */
    onClose: () => void;
    /** The library as the hub holds it: the exams, their paces and languages. */
    bank: CtBank;
    /** The limits the hub itself goes by (the list's, else the bank's, else the gate's). */
    limits: CtLimits;
    /**
     * The hub's exam (its category key) when the student has said which one,
     * or the library has only one; null when no exam is settled, and the
     * window then asks "Which exam?".
     */
    category: string | null;
    /** The window's exam tap, through the hub's own choice (so ct-hub-cat follows). */
    onCategory: (key: string) => void;
    /**
     * The "login" link (signed out mid-window): the hub first ends the session this phone holds, then leaves the
     * ct-ask-open note and goes to the login page.
     */
    onLogin: () => void;
    /**
     * (final review, F-1) What the hub's "My custom tests" shows (it draws nothing on an empty list): true =
     * saved tests, false = the list is loaded and empty, null = the hub cannot say (loading, or the read failed);
     * absent = as true. "Same test again" offers "Open My tests" only on true or absent; on false it says there
     * are none yet. A change reaches the next message, never what the thread already shows.
     */
    myTests?: boolean | null;
};

const lazyHost = () => lazy(() => import("./AskBody").then((m) => ({ default: m.AskHost })));
const lazyBody = () => lazy(() => import("./AskBody"));
type Parts = { Host: ReturnType<typeof lazyHost>; Body: ReturnType<typeof lazyBody>; hostTry: number; bodyTry: number };

/** Catches a lazy part that did not load (or broke): nothing of it is drawn, and the frame is told. */
class LoadGuard extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
    state = { failed: false };
    static getDerivedStateFromError() {
        return { failed: true };
    }
    componentDidCatch() {
        this.props.onFail();
    }
    render() {
        return this.state.failed ? null : this.props.children;
    }
}

/** From this width the window is a panel, not the whole screen (plan 9.2). */
const WIDE = "(min-width: 768px)";
/** The keyboard is open when the visible height is under this share of the screen (plan 9.2). */
const KEYBOARD_SHARE = 0.75;
/** Over this visualViewport.scale the page is pinch-zoomed: a smaller visible part is the zoom, not a keyboard. */
const ZOOMED_SCALE = 1.01;

const PANEL = [
    "flex flex-col gap-0 overflow-hidden p-0",
    // A phone: the whole screen, appearing at once (no slide from the middle of a full-screen page).
    "left-0 top-0 h-[100dvh] max-h-[100dvh] w-full max-w-none translate-x-0 translate-y-0 rounded-none border-0 sm:rounded-none",
    "max-md:!animate-none",
    // The keyboard: the panel takes the visible height at once. shadcn's `duration-200` alone slides height
    // and top over 200 ms (a transition's property is `all` unless said), and the thread, which scrolls to
    // its newest item in the same commit, was measured against the old height and stayed where it was.
    "transition-none",
    // From 768 px: a panel about 440 px wide in the middle of the screen.
    "md:left-[50%] md:top-[50%] md:h-[min(720px,calc(100dvh-4rem))] md:w-[440px] md:max-w-[440px]",
    "md:translate-x-[-50%] md:translate-y-[-50%] md:rounded-2xl md:border",
    // Reduced motion: it appears and goes at once (UX 8).
    "motion-reduce:!animate-none",
].join(" ");

type Visible = { wide: boolean; height: number | null; top: number; keyboard: boolean };

function readVisible(): Visible {
    if (typeof window === "undefined") return { wide: false, height: null, top: 0, keyboard: false };
    const wide = typeof window.matchMedia === "function" && window.matchMedia(WIDE).matches;
    const vv = window.visualViewport;
    if (!vv || !(vv.height > 0)) return { wide, height: null, top: 0, keyboard: false };
    // Pinch-zoomed (a low-vision student reading the 14 px text): followed, the panel was squeezed into the
    // zoomed area and the card lost "See your test →". The window then does not follow at all. (A missing scale is 1.)
    if ((vv.scale || 1) > ZOOMED_SCALE) return { wide, height: null, top: 0, keyboard: false };
    const screen = Math.max(window.innerHeight || 0, document.documentElement?.clientHeight || 0);
    const keyboard = !wide && screen > 0 && vv.height < screen * KEYBOARD_SHARE;
    return { wide, height: Math.round(vv.height), top: Math.max(0, Math.round(vv.offsetTop || 0)), keyboard };
}

const same = (a: Visible, b: Visible) => a.wide === b.wide && a.height === b.height && a.top === b.top && a.keyboard === b.keyboard;

/** The visible part of the screen while the window is open (window.visualViewport; nothing to follow without it). */
function useVisible(active: boolean): Visible {
    const [visible, setVisible] = useState(readVisible);
    useEffect(() => {
        if (!active || typeof window === "undefined") return;
        const update = () => setVisible((prev) => {
            const next = readVisible();
            return same(prev, next) ? prev : next;
        });
        update();
        const vv = window.visualViewport;
        const mql = typeof window.matchMedia === "function" ? window.matchMedia(WIDE) : null;
        vv?.addEventListener("resize", update);
        vv?.addEventListener("scroll", update);
        mql?.addEventListener?.("change", update);
        window.addEventListener("resize", update);
        return () => {
            vv?.removeEventListener("resize", update);
            vv?.removeEventListener("scroll", update);
            mql?.removeEventListener?.("change", update);
            window.removeEventListener("resize", update);
        };
    }, [active]);
    return visible;
}

/** The hub's "Create custom test with AI" button (AskButton's slot), when it is on the page and can take focus. */
function askButton(): HTMLElement | null {
    const el = document.querySelector<HTMLButtonElement>("[data-ask-button] button");
    return el && !el.disabled ? el : null;
}

const Loading = () => (
    <p role="status" className="px-4 py-6 text-sm text-muted-foreground">
        {windowLoading}
    </p>
);

const AskWindow = (props: AskWindowProps) => {
    const { open, onClose } = props;
    // Loaded on the first open, then kept: the conversation lives in the host.
    const [loaded, setLoaded] = useState(open);
    useEffect(() => {
        if (open) setLoaded(true);
    }, [open]);
    const [handle, setHandle] = useState<AskHandle | null>(null);
    const [parts, setParts] = useState<Parts>(() => ({ Host: lazyHost(), Body: lazyBody(), hostTry: 0, bodyTry: 0 }));
    /** What did not load: the host (the conversation) or the body (the drawing); null = nothing failed. */
    const [failed, setFailed] = useState<"host" | "body" | null>(null);
    const failedRef = useRef(failed);
    failedRef.current = failed;
    // Opened again after a failure: new lazy parts, so the import is tried again. A body that failed keeps
    // the conversation (the host is fine); a host that failed starts it afresh.
    useEffect(() => {
        const what = failedRef.current;
        if (!open || !what) return;
        if (what === "host") setHandle(null);
        setParts((p) =>
            what === "host"
                ? { Host: lazyHost(), Body: lazyBody(), hostTry: p.hostTry + 1, bodyTry: p.bodyTry + 1 }
                : { ...p, Body: lazyBody(), bodyTry: p.bodyTry + 1 },
        );
        setFailed(null);
    }, [open]);
    const hostFailed = useCallback(() => setFailed("host"), []);
    const bodyFailed = useCallback(() => setFailed((f) => f ?? "body"), []);
    const visible = useVisible(open);
    const titleRef = useRef<HTMLHeadingElement>(null);
    /** Where focus goes when the window closes for a link (My tests), instead of the button that opened it. */
    const focusAfter = useRef<string | null>(null);
    /**
     * What had focus when the window opened (the hub's AI button, tapped or pressed). The dialog has no Radix
     * trigger, so Radix's own return of focus goes nowhere: the window puts it back itself (UX 13.12).
     */
    const opener = useRef<HTMLElement | null>(null);
    const closeTo = useCallback(
        (elementId: string) => {
            focusAfter.current = elementId;
            onClose();
        },
        [onClose],
    );

    const style: CSSProperties | undefined =
        !visible.wide && visible.height != null ? { height: `${visible.height}px`, top: `${visible.top}px` } : undefined;

    return (
        <>
            {(loaded || open) && (
                <LoadGuard key={`host-${parts.hostTry}`} onFail={hostFailed}>
                    <Suspense fallback={null}>
                        <parts.Host {...props} onReady={setHandle} />
                    </Suspense>
                </LoadGuard>
            )}
            <Dialog
                open={open}
                onOpenChange={(next) => {
                    if (!next) onClose();
                }}
            >
                <CtDialogContent
                    aria-describedby={undefined}
                    data-ask-window=""
                    className={PANEL}
                    style={style}
                    onOpenAutoFocus={(e) => {
                        const had = document.activeElement as HTMLElement | null;
                        opener.current = had && had !== document.body && typeof had.focus === "function" ? had : null;
                        e.preventDefault();
                        titleRef.current?.focus({ preventScroll: true });
                    }}
                    onCloseAutoFocus={(e) => {
                        const id = focusAfter.current;
                        focusAfter.current = null;
                        const back = opener.current;
                        opener.current = null;
                        const target = id ? document.getElementById(id) : null;
                        if (target) {
                            e.preventDefault();
                            target.scrollIntoView?.({ block: "start" });
                            target.focus({ preventScroll: true });
                            return;
                        }
                        // Back to the button that opened the window; one that has left the page is never used. Opened
                        // from the address (Back / Forward, a link), nothing had focus: the hub's AI button, if drawn.
                        const button = back?.isConnected && back !== document.body ? back : askButton();
                        if (!button) return;
                        e.preventDefault();
                        button.focus({ preventScroll: true });
                    }}
                >
                    <div className="flex min-h-12 shrink-0 items-center border-b border-border/60 py-2.5 pl-4 pr-14">
                        <DialogTitle ref={titleRef} tabIndex={-1} className="text-base font-semibold leading-snug [text-wrap:balance] focus:outline-none">
                            {windowTitle}
                        </DialogTitle>
                    </div>
                    {failed ? (
                        <p role="alert" className="px-4 py-6 text-sm leading-relaxed text-foreground" data-ask-load-failed="">
                            {windowLoadFailed}
                        </p>
                    ) : handle ? (
                        <LoadGuard key={`body-${parts.bodyTry}`} onFail={bodyFailed}>
                            <Suspense fallback={<Loading />}>
                                <parts.Body
                                    handle={handle}
                                    keyboard={visible.keyboard}
                                    visibleHeight={visible.keyboard ? visible.height : null}
                                    onClose={onClose}
                                    closeTo={closeTo}
                                />
                            </Suspense>
                        </LoadGuard>
                    ) : (
                        <Loading />
                    )}
                </CtDialogContent>
            </Dialog>
        </>
    );
};

export default AskWindow;
