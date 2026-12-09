/**
 * BodyNotices — the thin-bank and nothing-matches notices (UX 4.5), in the
 * step's body at the top of what the student is editing.
 *
 * They used to be pinned above the bar, where the thin notice took 38 % of a
 * phone screen away from the tree it was about, and the zero notice could sit
 * below the fold behind the bar with only its amber edge showing. The bar now
 * holds the receipt and the buttons only; these live in the flow of the page
 * and bring themselves into view when they first appear (once, never on every
 * render), so the student sees what changed and what to do about it.
 */
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { Notice } from "@/components/customTests/kit";
import { useBuilder } from "./BuilderProvider";

function reducedMotion(): boolean {
    try {
        return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    } catch {
        return false;
    }
}

/** Brings its content into view once, when it mounts. */
const ShowOnAppear = ({ children, testId }: { children: ReactNode; testId: string }) => {
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const el = ref.current;
        if (!el || typeof el.scrollIntoView !== "function") return;
        const frame = requestAnimationFrame(() => el.scrollIntoView({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" }));
        return () => cancelAnimationFrame(frame);
    }, []);
    return (
        // scroll-mt clears the sticky search strip (60 px) on step 1.
        <div ref={ref} data-testid={testId} className="scroll-mb-4 scroll-mt-20">
            {children}
        </div>
    );
};

/** "Only 4 questions on Mirror Images so far. Add its chapter…" with at most two ways to widen. */
export const ThinNotice = () => {
    const b = useBuilder();
    if (!b.derived.thin || b.widenings.length === 0) return null;
    return (
        <ShowOnAppear testId="thin-notice">
            <Notice
                tone="amber"
                text={b.widenings.map((w) => w.text).join(" ")}
                actions={b.widenings.map((w) => ({
                    label: w.action,
                    onClick: () => (w.kind === "drop-filter" ? b.dropFilter(w.facet) : b.addRow(w.mkey)),
                }))}
            />
        </ShowOnAppear>
    );
};

/** "No questions match. Your last change — Year 2024 — left nothing." (Undo that) (Clear filters) */
export const ZeroNotice = () => {
    const b = useBuilder();
    if (!b.derived.zero) return null;
    return (
        <ShowOnAppear testId="zero-notice">
            <Notice
                tone="amber"
                text={b.zeroNotice.text}
                actions={[...(b.zeroNotice.canUndo ? [{ label: "Undo that", onClick: b.undo }] : []), { label: "Clear filters", onClick: b.clearFilters }]}
            />
        </ShowOnAppear>
    );
};
