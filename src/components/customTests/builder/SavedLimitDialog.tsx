/**
 * SavedLimitDialog — "You have 100 saved tests, the most you can keep"
 * (docs/custom-tests-ux.md section 5, Saved limit).
 *
 * The server refused a create or an accept with `saved_limit` and offered up
 * to five tests to let go: never-taken ones first, then auto-named ones by
 * oldest activity, never one that is open or shared. They come pre-ticked, each
 * saying how much it has been used, and one button deletes the ticked ones and
 * hands back to the caller, which repeats what was refused (same token, so
 * nothing is built twice).
 *
 * Mounted by the builder's Start, the mistakes drawer and the share landing;
 * props in src/components/customTests/shared.ts.
 */
import { useState } from "react";
import { Loader2 } from "lucide-react";
import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
// By file, not the kit's index: the hub reaches this dialog (through the
// mistakes drawer), and the index would bring the maths renderer with it.
import ChoiceMark from "@/components/customTests/kit/ChoiceMark";
import { useCtDeleteMany } from "@/hooks/use-custom-tests";
import { isCtApiError, isRefused } from "@/lib/customTests/api";
import { fmtDayMonth, fmtInt } from "@/lib/customTests/format";
import type { CtDeleteCandidate } from "@/lib/customTests/types";
import { cn } from "@/lib/utils";
import type { SavedLimitDialogProps } from "../shared";

/**
 * How much a candidate has been used: "never taken" / "taken 3 times, last 2 Oct".
 * It sits under the name on its own quieter line (the copy deck's "{name} — …"
 * ran the status into the name and broke it across lines at 360).
 */
function usageLine(c: CtDeleteCandidate): string {
    if (!c.attempts || !c.last_at) return "never taken";
    const times = c.attempts === 1 ? "taken once" : `taken ${fmtInt(c.attempts)} times`;
    return `${times}, last ${fmtDayMonth(c.last_at)}`.replace(/(\d) /g, "$1\u00a0");
}

export function SavedLimitDialog({ open, limit, candidates, onCancel, onFreed }: SavedLimitDialogProps) {
    const remove = useCtDeleteMany();
    const [ticked, setTicked] = useState<string[]>([]);
    const [error, setError] = useState<string | null>(null);

    // Every opening starts from the server's offer, all ticked — set while
    // rendering, so the dialog never paints once with its boxes empty.
    const offer = open ? candidates.map((c) => c.id).join(",") : null;
    const [shownOffer, setShownOffer] = useState<string | null>(null);
    if (offer !== shownOffer) {
        setShownOffer(offer);
        setTicked(offer ? offer.split(",") : []);
        setError(null);
    }

    const busy = remove.isPending;
    const k = ticked.length;

    const toggle = (id: string) => setTicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));

    const confirm = async () => {
        if (busy || k === 0) return;
        setError(null);
        try {
            const result = await remove.mutateAsync(ticked);
            if (isRefused(result)) {
                setError("Something went wrong. Your choices are kept.");
                return;
            }
            onFreed();
        } catch (e) {
            setError(
                isCtApiError(e) && e.kind === "network"
                    ? "Couldn't reach the server. Your choices are kept."
                    : "Something went wrong. Your choices are kept.",
            );
        }
    };

    return (
        <AlertDialog
            open={open}
            onOpenChange={(next) => {
                if (!next && !busy) onCancel();
            }}
        >
            <AlertDialogContent className="w-[calc(100vw-2rem)] max-w-md gap-5 rounded-2xl sm:w-full">
                <AlertDialogHeader className="text-left">
                    <AlertDialogTitle className="font-display text-lg leading-snug [text-wrap:balance]">
                        You have {fmtInt(limit)} saved tests, the most you can keep.
                    </AlertDialogTitle>
                    <AlertDialogDescription className="leading-relaxed [text-wrap:pretty]">
                        To make room, delete the ticked tests: the ones you have used least. Their results are deleted too.
                    </AlertDialogDescription>
                </AlertDialogHeader>

                {candidates.length > 0 && (
                    <ul aria-label="Tests to delete" className="divide-y divide-border/60 rounded-xl border border-border/60">
                        {candidates.map((c) => {
                            const on = ticked.includes(c.id);
                            return (
                                <li key={c.id}>
                                    <label
                                        className={cn(
                                            "flex min-h-12 cursor-pointer items-start gap-3 px-3 py-3 text-sm leading-snug transition-colors",
                                            "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-inset has-[:focus-visible]:ring-ring",
                                            busy && "cursor-not-allowed opacity-60",
                                        )}
                                    >
                                        <input
                                            type="checkbox"
                                            className="sr-only"
                                            checked={on}
                                            disabled={busy}
                                            onChange={() => toggle(c.id)}
                                        />
                                        <ChoiceMark kind="check" checked={on} className="mt-px shrink-0" />
                                        <span className="min-w-0 flex-1">
                                            <span className="block break-words text-foreground [text-wrap:pretty]">{c.name}</span>
                                            <span className="mt-0.5 block text-xs tabular-nums text-muted-foreground">{usageLine(c)}</span>
                                        </span>
                                    </label>
                                </li>
                            );
                        })}
                    </ul>
                )}

                {error && (
                    <p role="alert" className="text-sm font-medium text-[hsl(0_72%_38%)]">
                        {error}
                    </p>
                )}

                <AlertDialogFooter className="gap-2 sm:gap-0">
                    <Button type="button" variant="outline" className="h-11 rounded-xl hover:bg-background hover:text-foreground [@media(hover:hover)]:hover:bg-muted" onClick={onCancel} disabled={busy}>
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        variant="destructive"
                        className="h-11 min-w-[11rem] rounded-xl font-semibold"
                        onClick={confirm}
                        disabled={k === 0}
                        aria-disabled={busy || undefined}
                    >
                        {busy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" />}
                        Delete {k === 1 ? "1 test" : `${fmtInt(k)} tests`} and continue
                    </Button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
