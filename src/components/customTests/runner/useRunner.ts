/**
 * useRunner.ts — the runner's hooks: the sitting (one RunnerEngine for the
 * screen's lifetime, read through useSyncExternalStore), the ticking clock
 * the timers read, and the palette's breakpoint.
 *
 * The clock is a hook of its own so only what prints a time re-renders each
 * second; the question, with its maths and figures, does not.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { browserStorage } from "@/lib/customTests/draft";
import { remainingSeconds } from "@/lib/customTests/runnerState";
import type { CtRunnerState } from "@/lib/customTests/runnerState";
import type { CtStartPayload } from "@/lib/customTests/types";
import { RunnerEngine } from "./runnerEngine";
import type { RunnerExit } from "./runnerEngine";

/** `receivedAt`: the client time the payload's server_now describes (see RunnerEngineOptions). */
export function useRunner(payload: CtStartPayload, testId: string, onExit: (exit: RunnerExit) => void, receivedAt?: number) {
    const [engine] = useState(() => new RunnerEngine(payload, { testId, storage: browserStorage(), onExit, receivedAt }));
    useEffect(() => engine.setOnExit(onExit), [engine, onExit]);
    useEffect(() => engine.attach(), [engine]);
    const view = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
    return { engine, view };
}

/** Date.now(), once a second while `active`, and again the moment the page is shown. */
export function useNow(active = true): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!active) return;
        const read = () => setNow(Date.now());
        read();
        const timer = setInterval(read, 1000);
        document.addEventListener("visibilitychange", read);
        return () => {
            clearInterval(timer);
            document.removeEventListener("visibilitychange", read);
        };
    }, [active]);
    return now;
}

/**
 * Seconds left on the server's clock, read again every second while `active`;
 * null with no timer. The tick only asks for the render: the time is read at
 * the render itself, so a render for another reason (a new section's
 * deadline, an answer) never prints a clock up to a second old.
 */
export function useRemaining(state: CtRunnerState, active = true): number | null {
    useNow(active);
    return remainingSeconds(state, Date.now());
}

/** True from `px` wide: the palette is a column from 1024 px, a bottom sheet below. */
export function useMinWidth(px: number): boolean {
    const query = `(min-width: ${px}px)`;
    const read = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches;
    const [on, setOn] = useState(read);
    useEffect(() => {
        if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
        const mql = window.matchMedia(query);
        const change = () => setOn(mql.matches);
        change();
        mql.addEventListener?.("change", change);
        window.addEventListener("resize", change);
        return () => {
            mql.removeEventListener?.("change", change);
            window.removeEventListener("resize", change);
        };
    }, [query]);
    return on;
}
