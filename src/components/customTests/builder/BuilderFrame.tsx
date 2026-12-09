/**
 * BuilderFrame — the builder's full-height frame (docs/custom-tests-ux.md 3.3),
 * in ExamIntro's look: the brand gradient strip, a header that stays put, a
 * scrolling body, and the pinned bar.
 *
 *   ✕  (SSC MTS ▾)            Step 1 of 3 · Choose
 *   ▬▬▬▬▬▬▬▬▬▬▬  ▭▭▭▭▭▭▭▭▭▭▭  ▭▭▭▭▭▭▭▭▭▭▭        progress, a nav
 *   … the step …                                 scrolls
 *   ▓ receipt / Back / primary ▓                 pinned (TestBar)
 *
 * The bar is outside the scrolling body (a flex column, as ExamIntro does it),
 * so the body always ends exactly where the bar begins and nothing hides
 * behind it. From 1280 px the bar gives way to a 360 px rail on the right,
 * "Your test", holding the recipe, Back and the primary.
 *
 * A step change slides the new body in 24 px and fades it, 200 ms (from the
 * right going forward, from the left going back; an opacity swap under
 * reduced motion), scrolls the body to the top and moves focus to the step's
 * heading, which each step marks with `data-step-heading`.
 *
 * ✕ leaves for the hub; with choices on the phone it asks first (UX 4.9).
 *
 * A text field the student is typing in (the test's name, a section's name, a
 * number) is kept clear of the bar: on focus, and again when the phone's
 * keyboard changes the visible height, the body scrolls so the field and
 * whatever it marks `data-keep-visible` (its hint line) sit inside the body
 * with room to spare, never against or behind the bar.
 */
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ChevronDown, X } from "lucide-react";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { ReceiptAnnouncer } from "@/components/customTests/builder/TestBar";
import type { CtStep } from "@/lib/customTests/routes";

const STEP_NAMES = ["Choose", "Questions", "Set up"] as const;

/** Exam and Choose are both step 1: the exam step is the first screen of "Choose". */
function stepNumber(step: CtStep): 1 | 2 | 3 {
    return step === "questions" ? 2 : step === "setup" ? 3 : 1;
}

export type BuilderFrameProps = {
    step: CtStep;
    direction: "forward" | "back";
    /** The exam(s) being built from. `onChange` only when the bank has several exams to choose between. */
    examChip: { label: string; onChange: (() => void) | null };
    /** The draft holds choices worth asking about before leaving. */
    dirty: boolean;
    onLeave: () => void;
    /** From 1280 px: the rail replaces the bar. */
    wide: boolean;
    /** Above the step: the restored-draft line, notices about what changed. */
    top?: ReactNode;
    children: ReactNode;
    /** The pinned area below 1280 px: notices above the bar, then the bar. */
    footer: ReactNode;
    /** The 1280 rail's content. */
    rail: ReactNode;
    /** What the receipt says, announced 600 ms after it settles. */
    receipt: string;
};

const BuilderFrame = ({ step, direction, examChip, dirty, onLeave, wide, top, children, footer, rail, receipt }: BuilderFrameProps) => {
    const [asking, setAsking] = useState(false);
    const bodyRef = useRef<HTMLDivElement>(null);
    const firstStep = useRef(true);
    const n = stepNumber(step);

    useEffect(() => {
        if (firstStep.current) {
            firstStep.current = false;
            return;
        }
        const body = bodyRef.current;
        if (!body) return;
        body.scrollTop = 0;
        body.querySelector<HTMLElement>("[data-step-heading]")?.focus({ preventScroll: true });
    }, [step]);

    useEffect(() => {
        const body = bodyRef.current;
        if (!body) return;
        const MARGIN = 24;
        let target: HTMLElement | null = null;
        const keepClear = () => {
            if (!target || !body.contains(target) || document.activeElement !== target) return;
            const box = (target.closest<HTMLElement>("[data-keep-visible]") ?? target).getBoundingClientRect();
            const frame = body.getBoundingClientRect();
            // With a keyboard open, the bottom of what can be seen is the visual viewport's.
            const viewBottom = Math.min(frame.bottom, window.visualViewport ? window.visualViewport.offsetTop + window.visualViewport.height : frame.bottom);
            if (box.bottom > viewBottom - MARGIN) body.scrollTop += box.bottom - (viewBottom - MARGIN);
            else if (box.top < frame.top + MARGIN) body.scrollTop -= frame.top + MARGIN - box.top;
        };
        const onFocusIn = (e: FocusEvent) => {
            const el = e.target as HTMLElement | null;
            const typing = el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && ["text", "number", ""].includes(el.type));
            target = typing ? el : null;
            if (target) requestAnimationFrame(keepClear);
        };
        const onFocusOut = () => {
            target = null;
        };
        body.addEventListener("focusin", onFocusIn);
        body.addEventListener("focusout", onFocusOut);
        window.visualViewport?.addEventListener("resize", keepClear);
        return () => {
            body.removeEventListener("focusin", onFocusIn);
            body.removeEventListener("focusout", onFocusOut);
            window.visualViewport?.removeEventListener("resize", keepClear);
        };
    }, []);

    const close = () => (dirty ? setAsking(true) : onLeave());

    return (
        <div className="exam-frame relative flex flex-col bg-card">
            <div className="h-1 w-full shrink-0 bg-gradient-to-r from-[#6C3EF4] via-[#8B5CF6] to-[#A855F7]" />

            <header className="shrink-0 border-b border-border/60 bg-card px-4">
                <div className="mx-auto flex min-h-14 w-full max-w-7xl flex-wrap items-center gap-x-2 py-1.5">
                    <button
                        type="button"
                        onClick={close}
                        aria-label="Close"
                        className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        <X aria-hidden="true" className="h-5 w-5" />
                    </button>
                    {examChip.onChange ? (
                        <button
                            type="button"
                            onClick={examChip.onChange}
                            className="inline-flex min-h-11 min-w-0 items-center gap-1 rounded-[1.375rem] border border-[#6C3EF4]/25 bg-[#6C3EF4]/[0.06] px-3.5 py-1 text-left text-sm font-semibold leading-tight text-[#5B2FE3] transition-colors hover:bg-[#6C3EF4]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            <span className="min-w-0">{examChip.label}</span>
                            <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0" />
                        </button>
                    ) : (
                        <span className="min-w-0 px-1 text-sm font-semibold text-foreground">{examChip.label}</span>
                    )}
                    <span className="ml-auto shrink-0 text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
                        Step {n} of 3<span className="hidden min-[400px]:inline"> · {STEP_NAMES[n - 1]}</span>
                    </span>
                </div>
                <nav aria-label="Steps" className="mx-auto w-full max-w-7xl pb-3">
                    <ol className="flex gap-1.5">
                        {STEP_NAMES.map((name, i) => (
                            <li key={name} aria-current={i + 1 === n ? "step" : undefined} className="flex-1">
                                <span className="sr-only">
                                    {name}
                                    {i + 1 < n ? ", done" : ""}
                                </span>
                                <span
                                    aria-hidden="true"
                                    className={cn("block h-1 rounded-full transition-colors duration-200", i + 1 <= n ? "bg-[#6C3EF4]" : "bg-border")}
                                />
                            </li>
                        ))}
                    </ol>
                </nav>
            </header>

            <div className="flex min-h-0 flex-1">
                <div ref={bodyRef} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
                    <div className="mx-auto w-full max-w-[720px] px-4 pb-8 pt-5 md:max-w-[640px] xl:max-w-[720px]">
                        {top && <div className="mb-4 space-y-2">{top}</div>}
                        <div
                            key={step}
                            className={cn(
                                "duration-200 ease-out animate-in fade-in motion-reduce:duration-100",
                                direction === "forward" ? "slide-in-from-right-6" : "slide-in-from-left-6",
                                "motion-reduce:slide-in-from-left-0 motion-reduce:slide-in-from-right-0",
                            )}
                        >
                            {children}
                        </div>
                    </div>
                </div>
                {wide && (
                    <aside aria-label="Your test" className="flex w-[360px] shrink-0 flex-col border-l border-border/60 bg-background/60">
                        {rail}
                    </aside>
                )}
            </div>

            {!wide && footer}

            <ReceiptAnnouncer text={receipt} />

            <AlertDialog open={asking} onOpenChange={setAsking}>
                <AlertDialogContent className="w-[calc(100%-2rem)] rounded-2xl">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Leave without building?</AlertDialogTitle>
                        <AlertDialogDescription>Your choices are kept on this phone for today.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel className="h-11 rounded-xl hover:bg-background hover:text-foreground [@media(hover:hover)]:hover:bg-muted">Stay</AlertDialogCancel>
                        <AlertDialogAction className="h-11 rounded-xl bg-[#6C3EF4] text-white hover:bg-[#5B2FE3]" onClick={onLeave}>
                            Leave
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
};

export default BuilderFrame;
