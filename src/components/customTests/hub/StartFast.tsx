/**
 * StartFast — the hub's shortcuts into the builder (UX 3.1, 4.11), shown to
 * the student as "Ready-made tests" (section 12: their words, not ours; the
 * rows are tests to take, not a second set of choices).
 *
 *   READY-MADE TESTS · SSC MTS                (one exam)
 *   READY-MADE TESTS IN (SSC MTS ▾)           (several: the chip opens a picker)
 *   Quick 10                               ›
 *   10 mixed questions · see each answer as you go
 *   Numerical and Mathematical Ability     ›
 *   25 questions · 25 min                     the test the row opens, not the bank's count
 *   …three more subjects, then "Choose from all 6 subjects ›" when there are more
 *
 * Every row has the same shape: the name on the first line, what it holds as
 * a muted second line, the chevron at the right. From 768 px Quick 10 (a
 * different kind of thing: a mix, not a subject) spans the full width and the
 * subject rows pair up two by two beneath it, so the grid is even.
 *
 * Each row is one link to the builder on Set up with the shortcut in the URL;
 * the builder turns it into a filled-in draft. Rows never reorder and keep
 * their size: the tree arrives in the server's order and the hub never sorts.
 *
 * The exam picker is a bottom drawer on a phone and a centred dialog from
 * 768 px (a drawer rising into the middle of a desktop screen is a phone
 * gesture on the wrong device).
 *
 * A guest sees Quick 10 only (it leads to login); subject rows need the tree,
 * which only a signed-in student may ask for.
 */
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronRight, X } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Drawer, DrawerClose, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Skeleton } from "@/components/ui/skeleton";
// By file, not the kit's index (which drags in the maths renderer): see CustomTests.tsx.
import ExamPickerList from "@/components/customTests/kit/ExamPickerList";
import Notice from "@/components/customTests/kit/Notice";
import SlowHint from "@/components/customTests/kit/SlowHint";
import { cn } from "@/lib/utils";
import { fmtInt } from "@/lib/customTests/format";
import type { CtBankGroup } from "@/lib/customTests/types";
import { QUICK_LINE, holdName, holdUnits } from "./hubModel";
import type { HubSubjectRow } from "./hubModel";

export type StartFastProps = {
    groups: CtBankGroup[];
    category: { key: string; name: string };
    /** More than one exam in the bank: the label becomes a chip. */
    several: boolean;
    onCategory: (key: string) => void;
    /** Null when the exam has fewer than ten questions. */
    quickHref: string | null;
    /** Subject rows; null hides them (guests). */
    subjects: HubSubjectRow[] | null;
    subjectHref: (key: string) => string;
    /** The test a subject row opens, from the subject's question count: "25 questions · 25 min". */
    subjectLine: (n: number) => string;
    /** "All {n} subjects" when there are more than four. */
    moreCount: number | null;
    moreHref: string;
    subjectsLoading: boolean;
    subjectsError: boolean;
    onRetrySubjects: () => void;
    /** The daily limit is reached: every row is shown but cannot be used. */
    disabled: boolean;
    className?: string;
};

const ROW =
    "group flex min-h-[4.5rem] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
const NAME = "block text-[15px] font-semibold leading-snug text-foreground [text-wrap:balance]";
/** Balanced, so a two-line line never leaves its last words alone ("see each answer / as you go"). */
const SUB = "mt-0.5 block text-[13px] tabular-nums text-muted-foreground [text-wrap:balance]";

function useMinWidth(px: number): boolean {
    const query = `(min-width: ${px}px)`;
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

const Row = ({ href, disabled, children }: { href: string; disabled: boolean; children: ReactNode }) => {
    const inner = (
        <>
            <span className="min-w-0 flex-1">{children}</span>
            <ChevronRight
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none [@media(hover:hover)]:group-hover:translate-x-0.5"
            />
        </>
    );
    if (disabled) {
        return (
            <button type="button" disabled className={cn(ROW, "cursor-not-allowed [&>*]:opacity-50")}>
                {inner}
            </button>
        );
    }
    return (
        <Link to={href} className={cn(ROW, "[@media(hover:hover)]:hover:bg-muted/50")}>
            {inner}
        </Link>
    );
};

const StartFast = ({
    groups,
    category,
    several,
    onCategory,
    quickHref,
    subjects,
    subjectHref,
    subjectLine,
    moreCount,
    moreHref,
    subjectsLoading,
    subjectsError,
    onRetrySubjects,
    disabled,
    className,
}: StartFastProps) => {
    const [pickerOpen, setPickerOpen] = useState(false);
    const chip = useRef<HTMLButtonElement>(null);
    const labelId = useId();
    const wide = useMinWidth(768);
    const hasRows = !!quickHref || (subjects?.length ?? 0) > 0 || subjectsLoading;

    // One exam and nothing to offer for it: no heading over an empty card.
    if (!several && !hasRows && !subjectsError) return null;

    const picker = (
        <ExamPickerList
            groups={groups}
            mode="single"
            selected={[category.key]}
            onChange={(keys) => {
                if (keys[0]) onCategory(keys[0]);
                setPickerOpen(false);
            }}
        />
    );
    // No Radix trigger opened it: hand focus back to the chip, not the page body.
    const backToChip = (e: Event) => {
        e.preventDefault();
        chip.current?.focus({ preventScroll: true });
    };
    const CLOSE =
        "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

    return (
        <section aria-labelledby={labelId} className={cn("space-y-3", className)}>
            {several ? (
                <div className="flex flex-wrap items-center gap-2">
                    <h2 id={labelId} className="text-xs font-semibold tracking-wider text-muted-foreground">
                        READY-MADE TESTS IN
                    </h2>
                    <button
                        ref={chip}
                        type="button"
                        onClick={() => setPickerOpen(true)}
                        aria-haspopup="dialog"
                        aria-label={`Exam: ${category.name}. Change`}
                        className="inline-flex h-11 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-sm font-semibold text-foreground transition-colors hover:border-[#6C3EF4]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                        {category.name}
                        <ChevronDown aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
                    </button>
                </div>
            ) : (
                <h2 id={labelId} className="text-xs font-semibold tracking-wider text-muted-foreground">
                    READY-MADE TESTS · {holdName(category.name, category.name)}
                </h2>
            )}

            {hasRows && (
                <div className="overflow-hidden rounded-xl border border-border/60 bg-card">
                    {/* The 1 px gaps over a border-coloured list are the dividers, in one
                        column or two. Quick 10 spans both and the subjects pair up under
                        it; a row left over at the end (the "All 6 subjects" link) takes
                        the whole width rather than half of it. */}
                    <ul
                        className={cn(
                            "grid gap-px bg-border/60 md:grid-cols-2 [&>li]:bg-card",
                            quickHref ? "md:[&>li:last-child:nth-child(even)]:col-span-2" : "md:[&>li:last-child:nth-child(odd)]:col-span-2",
                        )}
                    >
                        {quickHref && (
                            <li className="md:col-span-2">
                                <Row href={quickHref} disabled={disabled}>
                                    <span className={NAME}>Quick 10</span>
                                    <span className={SUB}>{QUICK_LINE}</span>
                                </Row>
                            </li>
                        )}
                        {subjects?.map((s) => (
                            <li key={s.key}>
                                <Row href={subjectHref(s.key)} disabled={disabled}>
                                    <span className={NAME}>{s.name}</span>
                                    <span className={SUB}>{holdUnits(subjectLine(s.n))}</span>
                                </Row>
                            </li>
                        ))}
                        {subjects && moreCount !== null && (
                            <li>
                                <Row href={moreHref} disabled={disabled}>
                                    <span className={cn(NAME, "text-[#5B2FE3]")}>{holdUnits(`Choose from all ${fmtInt(moreCount)} subjects`)}</span>
                                </Row>
                            </li>
                        )}
                        {subjectsLoading &&
                            Array.from({ length: 4 }, (_, i) => (
                                <li key={`sk-${i}`} aria-hidden="true" className="flex min-h-[4.5rem] items-center gap-3 px-4 py-3">
                                    <span className="flex-1 space-y-2">
                                        <Skeleton className="h-4 w-3/5" />
                                        <Skeleton className="h-3 w-2/5" />
                                    </span>
                                    <Skeleton className="h-4 w-4 rounded-sm" />
                                </li>
                            ))}
                    </ul>
                </div>
            )}

            {subjectsLoading && <span className="sr-only" role="status">Loading…</span>}
            <SlowHint loading={subjectsLoading} onRetry={onRetrySubjects} />
            {subjectsError && (
                <Notice tone="error" text="Something went wrong. Your choices are kept." actions={[{ label: "Try again", onClick: onRetrySubjects }]} />
            )}

            {several &&
                (wide ? (
                    <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
                        <DialogContent
                            aria-describedby={undefined}
                            onCloseAutoFocus={backToChip}
                            className="flex max-h-[80vh] max-w-lg flex-col gap-0 rounded-2xl p-0 [&>button:last-child]:hidden"
                        >
                            <div className="flex items-center justify-between gap-3 border-b border-border/60 px-5 py-3">
                                <DialogTitle className="font-display text-lg font-bold">Which exam?</DialogTitle>
                                <button type="button" aria-label="Close" onClick={() => setPickerOpen(false)} className={CLOSE}>
                                    <X aria-hidden="true" className="h-5 w-5" />
                                </button>
                            </div>
                            <div className="min-h-0 overflow-y-auto px-5 py-4">{picker}</div>
                        </DialogContent>
                    </Dialog>
                ) : (
                    // autoFocus: without it vaul leaves focus on the page behind the overlay (UX 8).
                    <Drawer open={pickerOpen} onOpenChange={setPickerOpen} autoFocus>
                        <DrawerContent
                            aria-describedby={undefined}
                            onCloseAutoFocus={backToChip}
                            className="mx-auto max-h-[85vh] w-full max-w-xl pb-[env(safe-area-inset-bottom)]"
                        >
                            <DrawerHeader className="flex items-center justify-between gap-3 px-4 text-left">
                                <DrawerTitle>Which exam?</DrawerTitle>
                                <DrawerClose aria-label="Close" className={CLOSE}>
                                    <X aria-hidden="true" className="h-5 w-5" />
                                </DrawerClose>
                            </DrawerHeader>
                            <div className="overflow-y-auto px-4 pb-6">{picker}</div>
                        </DrawerContent>
                    </Drawer>
                ))}
        </section>
    );
};

export default StartFast;
