/**
 * The builder's Start (docs/custom-tests-ux.md 4.10): build the test and start
 * it in one call, and deal with everything that can come back.
 *
 * The purple button lives in the builder page's pinned bar; this hook is what
 * it runs (StartFlow in src/components/customTests/shared.ts):
 *
 *   ok           the draft is done with; straight to the runner, which finds
 *                the start payload already in the query cache.
 *   too_few      a shortfall of at most 2 and at most 10 % is taken at once
 *                (same token, allow_short) with a toast; anything more asks
 *                first — "We could draw 22 of your 25." — and nothing exists
 *                until the student says "Start with 22".
 *   daily_limit  the limit dialog, with the way to the tests they have.
 *   saved_limit  the saved-limit dialog; once room is made the same create is
 *                sent again with the same token.
 *   not_enabled  the paused dialog. Choices are kept.
 *   a failure    "Couldn't reach the server. Your choices are kept." under the
 *                bar; Try again re-sends the very same request, token and all,
 *                so a create that did land the first time is not built twice.
 *
 * One create at a time: a second tap while one is out does nothing.
 */
import { useCallback, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import { ctKeys, useCtCreate } from "@/hooks/use-custom-tests";
import { isCtApiError, isRefused } from "@/lib/customTests/api";
import { fmtInt, plural } from "@/lib/customTests/format";
import { ctRoutes } from "@/lib/customTests/routes";
import { tooFewPlan } from "@/lib/customTests/setup";
import type { CtCreateInput, CtCreated, CtDeleteCandidate } from "@/lib/customTests/types";
import type { StartFlow } from "../shared";
import { useBuilder } from "./BuilderProvider";
import { SavedLimitDialog } from "./SavedLimitDialog";

const NETWORK = "Couldn't reach the server. Your choices are kept.";
const UNEXPECTED = "Something went wrong. Your choices are kept.";

type StartDialog =
    | { kind: "short"; input: CtCreateInput; title: string; detail: string; lines: string[]; confirm: string | null }
    | { kind: "daily"; limit: number }
    | { kind: "saved"; input: CtCreateInput; limit: number; candidates: CtDeleteCandidate[] }
    | { kind: "paused" };

/** "We could draw 22 of your 25. 3 questions left the bank…" → title and the sentence after it. */
function splitFirstSentence(text: string): [string, string] {
    const at = text.indexOf(". ");
    return at < 0 ? [text, ""] : [text.slice(0, at + 1), text.slice(at + 2)];
}

/**
 * An auto name ends with its size ("SSC MTS · Reasoning · 28 Q"). Taking a
 * shorter draw must not keep the old number on the hub card and the test page;
 * a name the student typed is theirs and stays as it is.
 */
function drawnName(input: CtCreateInput, asked: number, available: number): string {
    if (!input.name_auto) return input.name;
    const tail = ` · ${fmtInt(asked)} Q`;
    return input.name.endsWith(tail) ? `${input.name.slice(0, -tail.length)} · ${fmtInt(available)} Q` : input.name;
}

const DIALOG = "w-[calc(100vw-2rem)] max-w-md gap-5 rounded-2xl sm:w-full";
const TITLE = "font-display text-lg leading-snug";
const FOOTER = "gap-2 sm:gap-0";
const PRIMARY = "h-11 rounded-xl bg-[#6C3EF4] font-semibold text-white shadow-[0_8px_24px_-12px_rgba(108,62,244,0.7)] hover:bg-[#5B2FE3]";

export function useStartFlow(): StartFlow {
    const b = useBuilder();
    // The bar's tap can land in the same task as a number field's blur commit:
    // read the builder as it is now, not as it was when this render was made.
    const latest = useRef(b);
    latest.current = b;

    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const { toast } = useToast();
    const create = useCtCreate();

    const inFlight = useRef(false);
    const failed = useRef<CtCreateInput | null>(null);
    const [pending, setPending] = useState(false);
    const [errorLine, setErrorLine] = useState<string | null>(null);
    const [dialog, setDialog] = useState<StartDialog | null>(null);

    const finish = useCallback(
        (created: CtCreated, note: string | null) => {
            latest.current.markCreated();
            if (note) toast({ description: note });
            const attemptId = created.attempt?.attempt.id;
            navigate(attemptId ? ctRoutes.attempt(created.id, attemptId) : ctRoutes.test(created.id));
        },
        [navigate, toast],
    );

    const run = useCallback(
        async (input: CtCreateInput) => {
            if (inFlight.current) return;
            inFlight.current = true;
            setPending(true);
            latest.current.setCreating(true);
            setErrorLine(null);
            failed.current = null;

            let asked = input;
            let note: string | null = null;
            try {
                for (;;) {
                    const result = await create.mutateAsync(asked);
                    if (!isRefused(result)) {
                        finish(result, note);
                        return;
                    }
                    if (result.reason === "too_few") {
                        const n = asked.sections.reduce((t, s) => t + s.count, 0);
                        const plan = tooFewPlan(
                            result,
                            n,
                            asked.sections.map((s) => ({ name: s.name, count: s.count })),
                        );
                        if (plan.retryShort && !asked.allow_short) {
                            // A question or two left the bank a moment ago: not worth a question.
                            asked = { ...asked, allow_short: true, name: drawnName(asked, n, plan.available) };
                            note = plan.toast;
                            continue;
                        }
                        // The bank shrank under the student: the counts on screen are old.
                        // Ask again, so "Go back" lands on today's numbers instead of the
                        // same Start and the same refusal.
                        void queryClient.invalidateQueries({ queryKey: [...ctKeys.all, "tree"] });
                        void queryClient.invalidateQueries({ queryKey: [...ctKeys.all, "questions"] });
                        // Nothing at all left to draw: the exam itself may have left the
                        // bank (every paper taken down), so its counts are old too.
                        if (plan.available === 0) void queryClient.invalidateQueries({ queryKey: ctKeys.bank() });
                        if (plan.dialog) {
                            const [title, detail] = splitFirstSentence(plan.dialog.title);
                            // "Start with 22" sends this input: named for the 22 it will hold.
                            const shorter = { ...asked, name: drawnName(asked, n, plan.available) };
                            setDialog({ kind: "short", input: shorter, title, detail, lines: plan.dialog.lines, confirm: plan.dialog.confirm });
                        } else {
                            // Nothing at all is left to draw: only the way back.
                            setDialog({
                                kind: "short",
                                input: asked,
                                title: `We couldn't find any of your ${plural(n, "question", "questions")}.`,
                                detail: "Change your topics to build a new test.",
                                lines: [],
                                confirm: null,
                            });
                        }
                        return;
                    }
                    if (result.reason === "daily_limit") {
                        setDialog({ kind: "daily", limit: result.limit ?? latest.current.derived.limits.max_tests_per_day });
                    } else if (result.reason === "saved_limit") {
                        setDialog({
                            kind: "saved",
                            input: asked,
                            limit: result.limit ?? latest.current.derived.limits.max_saved,
                            candidates: result.candidates ?? [],
                        });
                    } else if (result.reason === "not_enabled") {
                        setDialog({ kind: "paused" });
                    } else {
                        failed.current = asked;
                        setErrorLine(UNEXPECTED);
                    }
                    return;
                }
            } catch (e) {
                failed.current = asked;
                setErrorLine(!isCtApiError(e) || e.kind === "network" ? NETWORK : UNEXPECTED);
            } finally {
                inFlight.current = false;
                setPending(false);
                latest.current.setCreating(false);
            }
        },
        [create, finish, queryClient],
    );

    const start = useCallback(() => {
        if (inFlight.current) return;
        void run(latest.current.createInput());
    }, [run]);

    const retry = useCallback(() => {
        if (inFlight.current) return;
        void run(failed.current ?? latest.current.createInput());
    }, [run]);

    const close = () => setDialog(null);
    const short = dialog?.kind === "short" ? dialog : null;
    const daily = dialog?.kind === "daily" ? dialog : null;
    const saved = dialog?.kind === "saved" ? dialog : null;

    const overlays = (
        <>
            <AlertDialog open={!!short} onOpenChange={(open) => !open && close()}>
                <AlertDialogContent className={DIALOG}>
                    <AlertDialogHeader className="text-left">
                        <AlertDialogTitle className={TITLE}>{short?.title}</AlertDialogTitle>
                        <AlertDialogDescription className="leading-relaxed">{short?.detail}</AlertDialogDescription>
                    </AlertDialogHeader>
                    {short && short.lines.length > 0 && (
                        <ul className="space-y-1 rounded-xl bg-muted/50 px-4 py-3 text-sm tabular-nums text-foreground">
                            {short.lines.map((line) => (
                                <li key={line}>{line}</li>
                            ))}
                        </ul>
                    )}
                    <AlertDialogFooter className={FOOTER}>
                        <Button type="button" variant="outline" className="h-11 rounded-xl hover:bg-background hover:text-foreground [@media(hover:hover)]:hover:bg-muted" onClick={close}>
                            Change my test
                        </Button>
                        {short?.confirm && (
                            <Button
                                type="button"
                                className={PRIMARY}
                                onClick={() => {
                                    const input = short.input;
                                    close();
                                    void run({ ...input, allow_short: true });
                                }}
                            >
                                {short.confirm}
                            </Button>
                        )}
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <AlertDialog open={!!daily} onOpenChange={(open) => !open && close()}>
                <AlertDialogContent className={DIALOG}>
                    <AlertDialogHeader className="text-left">
                        <AlertDialogTitle className={TITLE}>
                            You've built {plural(daily?.limit ?? 0, "test", "tests")} today, the daily limit.
                        </AlertDialogTitle>
                        <AlertDialogDescription className="leading-relaxed">
                            You can still take any saved test again. New tests open again at midnight.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter className={FOOTER}>
                        <Button type="button" variant="outline" className="h-11 rounded-xl hover:bg-background hover:text-foreground [@media(hover:hover)]:hover:bg-muted" onClick={close}>
                            Close
                        </Button>
                        <Button
                            type="button"
                            className={PRIMARY}
                            onClick={() => {
                                close();
                                navigate(ctRoutes.hub());
                            }}
                        >
                            Go to my tests
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <AlertDialog open={dialog?.kind === "paused"} onOpenChange={(open) => !open && close()}>
                <AlertDialogContent className={DIALOG}>
                    <AlertDialogHeader className="text-left">
                        <AlertDialogTitle className={TITLE}>Custom tests are paused right now.</AlertDialogTitle>
                        <AlertDialogDescription className="leading-relaxed">
                            Your saved tests and results are safe and will be back.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter className={FOOTER}>
                        <Button type="button" variant="outline" className="h-11 rounded-xl hover:bg-background hover:text-foreground [@media(hover:hover)]:hover:bg-muted" onClick={close}>
                            Close
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <SavedLimitDialog
                open={!!saved}
                limit={saved?.limit ?? 0}
                candidates={saved?.candidates ?? []}
                onCancel={close}
                onFreed={() => {
                    if (!saved) return;
                    const input = saved.input;
                    close();
                    void run(input);
                }}
            />
        </>
    );

    return { start, pending, overlays, errorLine, retry };
}
