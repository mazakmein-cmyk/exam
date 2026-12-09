/**
 * MistakesDrawer — "Practise your mistakes" (docs/custom-tests-ux.md 3.15,
 * 4.11): a new test made of the questions a student got wrong, started at once.
 *
 *   Practise your mistakes                      ✕
 *   (●) The 5 I got wrong
 *   (○) The 8 I got wrong or skipped             hidden with nothing skipped
 *   Mode   (● Practice) (○ Exam)
 *   See the answer right after each question.    what the chosen mode does
 *   [               Start test                ]
 *
 * It asks only what it must (UX 12 rule 6): which questions and how to take
 * them. The name is the sensible default ("Mistakes · SSC MTS · Reasoning ·
 * 4 Dec") and can be changed later with Rename, one step away on the test.
 *
 * Start is custom_test_create_from_attempt with start: the test and its first
 * sitting in one call, the sitting handed to the runner through the query
 * cache (use-custom-tests seeds it), then straight to the runner. One client
 * token per opening, so a retry after a dropped connection — or after making
 * room under the saved-tests limit — can never build the test twice.
 *
 * Every refusal is answered in the drawer, with the student's choices kept:
 * the daily limit (with the way to their saved tests), the saved limit (the
 * shared dialog, then the same call again), nothing left to practise, the
 * feature paused, a network failure (Try again).
 *
 * A bottom sheet on a phone; from 768 px the same content in a centred dialog.
 *
 * Mounted by the result page and by the hub's "Your mistakes" card; props in
 * src/components/customTests/shared.ts.
 */
import { useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { Loader2, X } from "lucide-react";
import { Dialog, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import CtDialogContent from "@/components/customTests/kit/CtDialogContent";
// By file, not the kit's index: the hub's "Your mistakes" card loads this
// drawer on its own, and the index would bring the question renderer and
// KaTeX (77 kB gzipped) to a drawer that never shows a question.
import ChoiceMark from "@/components/customTests/kit/ChoiceMark";
import Notice from "@/components/customTests/kit/Notice";
import { SavedLimitDialog } from "@/components/customTests/builder/SavedLimitDialog";
import { ctKeys, useCtCreateFromAttempt } from "@/hooks/use-custom-tests";
import { ctResult, isCtApiError, isRefused } from "@/lib/customTests/api";
import type { CtMistakesWhich } from "@/lib/customTests/api";
import { makeClientToken } from "@/lib/customTests/draft";
import { fmtDayMonth, fmtInt, plural } from "@/lib/customTests/format";
import { mistakesName } from "@/lib/customTests/names";
import { ctRoutes } from "@/lib/customTests/routes";
import type { CtDeleteCandidate, CtList, CtMode, CtRefused, CtResult } from "@/lib/customTests/types";
import { cn } from "@/lib/utils";
import type { MistakesDrawerProps } from "../shared";

export type MistakesDrawerOwnProps = MistakesDrawerProps & {
    /** The test the attempt belongs to, when the caller knows it (the result page does). */
    testId?: string | null;
};

/**
 * The test the mistakes come from. Deleting it to make room would delete this
 * very attempt (sittings go with their test), and the new test could then
 * never be built: it is kept out of the saved-limit offer, whatever the server
 * offers. Known from the caller, else from what is already cached (the result
 * page's result, the hub's list), else asked once.
 */
async function sourceTestOf(qc: QueryClient, attemptId: string, known: string | null | undefined): Promise<string | null> {
    if (known) return known;
    const cached = qc.getQueryData<CtResult | CtRefused>(ctKeys.result(attemptId));
    if (cached && !isRefused(cached)) return cached.attempt.test_id;
    const list = qc.getQueryData<CtList | CtRefused>(ctKeys.list());
    if (list && !isRefused(list)) {
        const owner = list.tests.find((t) => t.last?.attempt_id === attemptId);
        if (owner) return owner.id;
    }
    try {
        const result = await qc.fetchQuery({ queryKey: ctKeys.result(attemptId), queryFn: () => ctResult(attemptId), staleTime: Infinity });
        return result && !isRefused(result) ? result.attempt.test_id : null;
    } catch {
        return null;
    }
}

type Problem =
    | { kind: "network" }
    | { kind: "unexpected" }
    | { kind: "too_few" }
    | { kind: "paused" }
    | { kind: "daily"; limit: number };

type Choice = { which: CtMistakesWhich; label: string };

const NETWORK = "Couldn't reach the server. Your choices are kept.";
const UNEXPECTED = "Something went wrong. Your choices are kept.";
const TOO_FEW = "None of those questions are available any more.";
const PAUSED = "Custom tests are paused right now. Your saved tests and results are safe and will be back.";

/** The questions on offer: the wrong ones, and wrong plus skipped when anything was skipped. */
function choicesFor(wrong: number, skipped: number): Choice[] {
    if (wrong <= 0) return skipped > 0 ? [{ which: "wrong_or_skipped", label: `The ${fmtInt(skipped)} I skipped` }] : [];
    const list: Choice[] = [{ which: "wrong", label: `The ${fmtInt(wrong)} I got wrong` }];
    if (skipped > 0) list.push({ which: "wrong_or_skipped", label: `The ${fmtInt(wrong + skipped)} I got wrong or skipped` });
    return list;
}

/** Each mode with the line the builder and the test page say for it (UX 12 rule 8: the chosen one is said under the switch). */
const MODES: { mode: CtMode; label: string; line: string }[] = [
    { mode: "practice", label: "Practice", line: "See the answer right after each question." },
    { mode: "exam", label: "Exam", line: "Answers at the end, like the real exam." },
];

const LABEL = "text-sm font-semibold text-foreground";
const DESCRIPTION = "A new test of the questions you got wrong, started straight away.";

/** True from 768 px: the dialog rather than the bottom sheet. */
function useDialogWidth(): boolean {
    const query = "(min-width: 768px)";
    const read = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches;
    const [on, setOn] = useState(read);
    useEffect(() => {
        if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
        const mql = window.matchMedia(query);
        const change = () => setOn(mql.matches);
        change();
        mql.addEventListener?.("change", change);
        return () => mql.removeEventListener?.("change", change);
    }, []);
    return on;
}

export function MistakesDrawer({ open, onOpenChange, attemptId, testName, wrong, skipped, testId }: MistakesDrawerOwnProps) {
    const navigate = useNavigate();
    const qc = useQueryClient();
    const create = useCtCreateFromAttempt();
    const dialog = useDialogWidth();
    const whichName = useId();
    const modeName = useId();

    const choices = choicesFor(wrong, skipped);
    // A test deleted since has no name to carry; the date alone still tells tests apart.
    const defaultName = testName.trim() ? mistakesName(testName) : `Mistakes · ${fmtDayMonth(Date.now())}`;

    const token = useRef(makeClientToken());
    // True while the last try may have built the test without our hearing so
    // (the connection dropped): the token is then kept even across closing
    // and reopening the drawer, so the next Start returns that test instead
    // of building a second one.
    const unanswered = useRef(false);
    const inFlight = useRef(false);
    const [which, setWhich] = useState<CtMistakesWhich>(choices[0]?.which ?? "wrong");
    const [mode, setMode] = useState<CtMode>("practice");
    const [problem, setProblem] = useState<Problem | null>(null);
    const [saved, setSaved] = useState<{ limit: number; candidates: CtDeleteCandidate[] } | null>(null);

    // Every opening is a fresh start: the sensible defaults and, unless the
    // last try went unanswered, a new token. Set while rendering, so the
    // drawer never paints once with the last opening's leftovers.
    const [wasOpen, setWasOpen] = useState(open);
    if (open !== wasOpen) {
        setWasOpen(open);
        if (open && !inFlight.current) {
            if (!unanswered.current) token.current = makeClientToken();
            setWhich(choices[0]?.which ?? "wrong");
            setMode("practice");
            setProblem(null);
            setSaved(null);
        }
    }

    const pending = create.isPending;
    const blocked = problem?.kind === "daily" || problem?.kind === "paused" || choices.length === 0;

    const start = async () => {
        if (inFlight.current || blocked) return;
        inFlight.current = true;
        setProblem(null);
        try {
            const result = await create.mutateAsync({
                attemptId,
                which,
                name: defaultName,
                mode,
                clientToken: token.current,
                start: true,
            });
            unanswered.current = false;
            if (!isRefused(result)) {
                onOpenChange(false);
                const sitting = result.attempt?.attempt.id;
                navigate(sitting ? ctRoutes.attempt(result.id, sitting) : ctRoutes.test(result.id));
                return;
            }
            switch (result.reason) {
                case "daily_limit":
                    setProblem({ kind: "daily", limit: result.limit ?? 20 });
                    break;
                case "saved_limit": {
                    const source = await sourceTestOf(qc, attemptId, testId);
                    const offered = (result.candidates ?? []).filter((c) => c.id !== source);
                    setSaved({ limit: result.limit ?? 100, candidates: offered });
                    break;
                }
                case "too_few":
                    setProblem({ kind: "too_few" });
                    break;
                case "not_enabled":
                    setProblem({ kind: "paused" });
                    break;
                default:
                    setProblem({ kind: "unexpected" });
            }
        } catch (e) {
            const network = !isCtApiError(e) || e.kind === "network";
            if (network) unanswered.current = true;
            setProblem({ kind: network ? "network" : "unexpected" });
        } finally {
            inFlight.current = false;
        }
    };

    // A new choice may have room the old one had not; a limit or a pause stays said.
    const changed = () => {
        if (problem && problem.kind !== "daily" && problem.kind !== "paused") setProblem(null);
    };

    const goToMyTests = () => {
        onOpenChange(false);
        navigate(ctRoutes.hub());
    };

    let notice = null;
    if (problem?.kind === "network" || problem?.kind === "unexpected") {
        notice = (
            <Notice
                tone="error"
                text={problem.kind === "network" ? NETWORK : UNEXPECTED}
                actions={[{ label: "Try again", onClick: () => void start(), disabled: pending }]}
            />
        );
    } else if (problem?.kind === "too_few") {
        notice = <Notice tone="amber" text={TOO_FEW} />;
    } else if (problem?.kind === "paused") {
        notice = <Notice tone="amber" text={PAUSED} />;
    } else if (problem?.kind === "daily") {
        notice = (
            <Notice
                tone="amber"
                text={`You've built ${plural(problem.limit, "test", "tests")} today, the daily limit. You can still take any saved test again. New tests open again at midnight.`}
                actions={[{ label: "Go to my tests", onClick: goToMyTests }]}
            />
        );
    }

    const guard = (next: boolean) => {
        // A start on its way finishes in the drawer that asked for it.
        if (!next && pending) return;
        onOpenChange(next);
    };

    const body = (
        <>
                    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
                        {choices.length > 1 ? (
                            <fieldset className="space-y-2">
                                <legend className="sr-only">Which questions</legend>
                                {choices.map((c) => {
                                    const on = which === c.which;
                                    return (
                                        <label
                                            key={c.which}
                                            className={cn(
                                                "flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-[15px] font-medium tabular-nums transition-colors",
                                                "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2",
                                                on ? "border-[#6C3EF4] bg-[#6C3EF4]/[0.06] text-foreground" : "border-border bg-card text-foreground hover:bg-muted/50",
                                            )}
                                        >
                                            <input
                                                type="radio"
                                                name={whichName}
                                                className="sr-only"
                                                checked={on}
                                                disabled={pending}
                                                onChange={() => {
                                                    setWhich(c.which);
                                                    changed();
                                                }}
                                            />
                                            <ChoiceMark kind="radio" checked={on} />
                                            {c.label}
                                        </label>
                                    );
                                })}
                            </fieldset>
                        ) : (
                            choices[0] && <p className="text-[15px] font-medium tabular-nums text-foreground">{choices[0].label}</p>
                        )}

                        <fieldset className="space-y-2">
                            <legend className={LABEL}>Mode</legend>
                            <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
                                {MODES.map((m) => {
                                    const on = mode === m.mode;
                                    return (
                                        <label
                                            key={m.mode}
                                            className={cn(
                                                "flex h-11 cursor-pointer items-center justify-center rounded-lg text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none",
                                                "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                                                on ? "bg-card text-[#5B2FE3] shadow-sm" : "text-muted-foreground hover:text-foreground",
                                            )}
                                        >
                                            <input
                                                type="radio"
                                                name={modeName}
                                                className="sr-only"
                                                checked={on}
                                                disabled={pending}
                                                onChange={() => setMode(m.mode)}
                                            />
                                            {m.label}
                                        </label>
                                    );
                                })}
                            </div>
                            <p className="text-sm text-muted-foreground">{MODES.find((m) => m.mode === mode)?.line}</p>
                        </fieldset>

                        {notice}
                    </div>

                    <div className="border-t border-border/60 bg-card px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3">
                        <button
                            type="button"
                            onClick={() => void start()}
                            disabled={blocked}
                            aria-disabled={pending || undefined}
                            aria-busy={pending || undefined}
                            className={cn(
                                "flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#6C3EF4] text-base font-semibold text-white shadow-lg shadow-[#6C3EF4]/30 transition-colors hover:bg-[#5B2FE3]",
                                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                                "disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none",
                                pending && "cursor-wait",
                            )}
                        >
                            {pending && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" />}
                            Start test
                        </button>
                    </div>
        </>
    );

    return (
        <>
            {dialog ? (
                // From 768 px a centred dialog, the house pattern (Change mode or
                // time): a phone's bottom sheet rising up a laptop screen read as
                // a different product from the dialog one click away.
                <Dialog open={open} onOpenChange={guard}>
                    <CtDialogContent className="flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-lg flex-col gap-0 overflow-hidden rounded-2xl bg-card p-0">
                        <div className="border-b border-border/60 px-5 pb-3 pt-4 pr-14">
                            <DialogTitle className="font-display text-lg font-bold text-foreground">Practise your mistakes</DialogTitle>
                        </div>
                        <DialogDescription className="sr-only">{DESCRIPTION}</DialogDescription>
                        {body}
                    </CtDialogContent>
                </Dialog>
            ) : (
                <Drawer open={open} onOpenChange={guard} shouldScaleBackground={false}>
                    <DrawerContent className="flex max-h-[92vh] flex-col bg-card">
                        <div className="flex items-center justify-between gap-2 border-b border-border/60 px-4 pb-3 pt-3">
                            <DrawerTitle className="font-display text-lg font-bold text-foreground">Practise your mistakes</DrawerTitle>
                            <button
                                type="button"
                                onClick={() => !pending && onOpenChange(false)}
                                aria-label="Close"
                                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                <X aria-hidden="true" className="h-5 w-5" />
                            </button>
                        </div>
                        <DrawerDescription className="sr-only">{DESCRIPTION}</DrawerDescription>
                        {body}
                    </DrawerContent>
                </Drawer>
            )}

            <SavedLimitDialog
                open={!!saved}
                limit={saved?.limit ?? 0}
                candidates={saved?.candidates ?? []}
                onCancel={() => setSaved(null)}
                onFreed={() => {
                    setSaved(null);
                    // Room has been made: the very same request, token and all.
                    void start();
                }}
            />
        </>
    );
}

export default MistakesDrawer;
