/**
 * useTapGuard — a control that appears under the finger must not act on the
 * tap that made it appear (lead ruling R3; docs/custom-tests-ux.md 11.8).
 *
 * A double tap on a slow phone: the first tap opens a surface (the Move
 * drawer rising from the bottom, a confirmation centred on the screen) or
 * turns a row into its stub, and the second lands on whatever is now under
 * the finger — a section to move into, "Remove section", Undo. A pointer
 * press that starts within SETTLE_MS of the surface appearing does nothing.
 *
 *   const guard = useTapGuard(open ? key : null);   // re-armed when the key changes
 *   <button {...guard} onClick={act}>…</button>     // or on the list that holds them
 *
 * It is judged by when the finger went DOWN, not when it lifted: a tap that
 * began while the surface was still rising is the double tap's second half,
 * however long the finger stayed on the glass.
 *
 * "Appeared" is when the guarded element is on the screen: the clock starts
 * when it is put in the page (the ref) and again at the first frame after,
 * not when the state that opens it changed — a drawer's choices are drawn a
 * frame or more later on a slow phone. A surface that slides in (the Move
 * drawer, vaul's 500 ms) holds pointer input until it stops moving, if that
 * is later: a choice still rising is still under the finger.
 *
 * Only a pointer is held back: a click from the keyboard or a screen reader
 * (detail 0) always goes through, and nothing is held back past SETTLE_MS
 * after the surface came to rest. This is the one guard of its kind — no
 * other timers for this in the screens.
 */
import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";

export const SETTLE_MS = 400;
/** The longest a sliding surface is waited for (vaul's slide is 500 ms). */
const SLIDE_CAP_MS = 1000;

export type TapGuard = {
    /** Put on the guarded element (or the list that holds them): the clock starts when it is drawn. */
    ref: (el: HTMLElement | null) => void;
    onPointerDownCapture: () => void;
    onClickCapture: (e: ReactMouseEvent) => void;
};

/** The surface around the guarded element that slides or fades in: a drawer or a dialog. */
const SURFACE = "[data-vaul-drawer], [role=dialog], [role=alertdialog]";

export function useTapGuard(shownKey: unknown, ms: number = SETTLE_MS): TapGuard {
    const since = useRef(0);
    // A surface still moving holds pointer input until this time (0: not moving).
    const until = useRef(0);
    const down = useRef(0);
    const node = useRef<HTMLElement | null>(null);

    const arm = useCallback(() => {
        const at = Date.now();
        since.current = at;
        until.current = 0;
        const el = node.current;
        if (!el) return;
        // Drawn: the first frame after it went into the page.
        if (typeof requestAnimationFrame === "function") {
            requestAnimationFrame(() => {
                if (since.current === at) since.current = Date.now();
            });
        }
        const surface = el.closest?.(SURFACE) as HTMLElement | null;
        const moving = (surface?.getAnimations?.() ?? []).filter((a) => a.playState === "running");
        if (moving.length === 0) return;
        until.current = at + SLIDE_CAP_MS;
        void Promise.all(moving.map((a) => a.finished.catch(() => undefined))).then(() => {
            if (since.current >= at && until.current === at + SLIDE_CAP_MS) until.current = Date.now();
        });
    }, []);

    const ref = useCallback(
        (el: HTMLElement | null) => {
            node.current = el;
            if (el) arm();
        },
        [arm],
    );

    // Also armed when what it shows changes while the element stays in the page.
    useLayoutEffect(() => {
        arm();
    }, [shownKey, arm]);

    return useMemo(
        () => ({
            ref,
            onPointerDownCapture: () => {
                down.current = Date.now();
            },
            onClickCapture: (e: ReactMouseEvent) => {
                if (e.detail === 0) return;
                // When this press began: its pointerdown, or now if none was seen on the surface.
                const began = down.current >= since.current ? down.current : Date.now();
                if (began - since.current < ms || began < until.current) {
                    e.preventDefault();
                    e.stopPropagation();
                }
            },
        }),
        [ms, ref],
    );
}

export default useTapGuard;
