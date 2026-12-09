/* eslint-disable react-refresh/only-export-components -- src/components/customTests/shared.ts fixes this file as the home of both the hooks and the dialogs the hub and the test page share. */
/**
 * TestActions — what can be done to a saved test from more than one screen
 * (props in src/components/customTests/shared.ts):
 *
 *   useStartTest      Start, Resume and "Same questions again": custom_test_start,
 *                     the payload handed to the runner, then the runner's URL.
 *                     A refusal is said in a toast, never thrown.
 *   RenameTestDialog  1–80 characters, through custom_test_update.
 *   DeleteTestDialog  "Delete this test? Its results go too."
 *   useShareLink      The share link: switches sharing on for the test the
 *                     first time, or says why it cannot.
 *
 * The hub's cards and the test page both use these, so a test is never
 * started, renamed, deleted or shared in two different ways.
 */
import { useCallback, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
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
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
// By file: the 44 px close the shadcn one lacks.
import CtDialogContent from "@/components/customTests/kit/CtDialogContent";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToastAction } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import { ctKeys, seedStart, useCtDelete, useCtShare, useCtUpdate } from "@/hooks/use-custom-tests";
import { ctStart, isCtApiError, isRefused } from "@/lib/customTests/api";
import { fmtTaken } from "@/lib/customTests/format";
import { TEST_NAME_MAX } from "@/lib/customTests/names";
import { ctRoutes, ctShareUrl } from "@/lib/customTests/routes";
import type {
    DeleteTestDialogProps,
    PrepareShareLink,
    RenameTestDialogProps,
    UseShareLink,
    UseStartTest,
} from "@/components/customTests/shared";
import { ALL_GONE_LINE, NETWORK, NOT_FOUND_TITLE, PAUSED_LINE, SHARING_PAUSED, UNEXPECTED } from "./testModel";
import { OUTLINE_HOVER } from "@/components/customTests/kit/targets";
import { cn } from "@/lib/utils";

const failureLine = (e: unknown) => (isCtApiError(e) && e.kind === "network" ? NETWORK : UNEXPECTED);

// ── Starting ─────────────────────────────────────────────────────────────────

/** How a start ended: in the runner, refused (and said), or failed (and said, with Try again). */
export type StartOutcome = "started" | "refused" | "failed";

/**
 * useStartTest with the outcome: the share landing needs to know whether the
 * new copy opened, so it can show the copy's own page when it did not.
 */
export function useStartTestOutcome() {
    const navigate = useNavigate();
    const qc = useQueryClient();
    const { toast } = useToast();
    const [startingId, setStartingId] = useState<string | null>(null);
    // A second press while the first is on its way would race it to the runner.
    const busy = useRef<string | null>(null);
    const startRef = useRef<(testId: string) => Promise<StartOutcome>>();

    const start = useCallback(
        async (testId: string): Promise<StartOutcome> => {
            if (busy.current) return "refused";
            busy.current = testId;
            setStartingId(testId);
            const retry = (
                <ToastAction altText="Try again" onClick={() => void startRef.current?.(testId)}>
                    Try again
                </ToastAction>
            );
            try {
                const result = await ctStart(testId, null);
                if (isRefused(result)) {
                    // The page behind the toast should show the reason too: refetch what it reads.
                    qc.invalidateQueries({ queryKey: ctKeys.test(testId) });
                    qc.invalidateQueries({ queryKey: ctKeys.list() });
                    if (result.reason === "too_few") toast({ description: ALL_GONE_LINE });
                    else if (result.reason === "not_enabled") toast({ description: PAUSED_LINE });
                    else if (result.reason === "not_found") toast({ description: `${NOT_FOUND_TITLE}.` });
                    else toast({ variant: "destructive", description: UNEXPECTED, action: retry });
                    return "refused";
                }
                seedStart(qc, result);
                // The list's "Continue" card and the page's Resume now have a sitting to show.
                qc.invalidateQueries({ queryKey: ctKeys.list() });
                qc.invalidateQueries({ queryKey: ctKeys.test(testId) });
                navigate(ctRoutes.attempt(testId, result.attempt.id));
                return "started";
            } catch (e) {
                toast({ variant: "destructive", description: failureLine(e), action: retry });
                return "failed";
            } finally {
                busy.current = null;
                setStartingId(null);
            }
        },
        [navigate, qc, toast],
    );
    startRef.current = start;

    return { start, startingId };
}

export const useStartTest: UseStartTest = () => {
    const { start, startingId } = useStartTestOutcome();
    const startVoid = useCallback(async (testId: string) => {
        await start(testId);
    }, [start]);
    return { start: startVoid, startingId };
};

// ── Slow settings ────────────────────────────────────────────────────────────

/**
 * The slow line's Try again while the settings are still being read (UX 5,
 * "Slow"). A first read that hangs has no data to keep, and a refetch would
 * only wait on it again: it is cancelled, then asked for afresh.
 */
export function useRetryGate() {
    const qc = useQueryClient();
    return useCallback(async () => {
        await qc.cancelQueries({ queryKey: ctKeys.gate() });
        await qc.refetchQueries({ queryKey: ctKeys.gate() });
    }, [qc]);
}

// ── Rename ───────────────────────────────────────────────────────────────────

// The name as the database will keep it (custom_test__clean_name): control
// characters become spaces, invisible marks (zero-width spaces, direction
// overrides, soft hyphens) go, runs of space become one.
const INVISIBLE = /[\u00AD\u061C\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/g;
// eslint-disable-next-line no-control-regex -- the control characters are what is being replaced
const CONTROL = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g;
const cleanName = (raw: string) => raw.replace(CONTROL, " ").replace(INVISIBLE, "").replace(/\s+/g, " ").trim();
// A name of nothing but blank-looking characters is refused by the database;
// Save stays off for it rather than ending in "Something went wrong".
const looksBlank = (name: string) => name.replace(/\s|\u200C|\u200D|[\u115F\u1160\u3164\uFFA0\u2800]/g, "") === "";
// Characters as the database counts them (code points): an emoji is one, not
// the two UTF-16 units `.length` and the input's maxLength would count.
const nameLength = (name: string) => Array.from(name).length;

/** A dialog's onCloseAutoFocus that gives focus to the ⋯ it was opened from, when that is still on the page. */
export function focusBack(returnFocus?: () => HTMLElement | null) {
    return (e: Event) => {
        const el = returnFocus?.();
        if (!el || !el.isConnected) return;
        e.preventDefault();
        el.focus();
    };
}

export function RenameTestDialog({ test, onClose, returnFocus }: RenameTestDialogProps) {
    const update = useCtUpdate();
    const [value, setValue] = useState("");
    const [error, setError] = useState<string | null>(null);

    // Every opening starts from the name as saved — set while rendering, so
    // the field never paints once empty.
    const opened = test ? test.id : null;
    const [shown, setShown] = useState<string | null>(null);
    if (opened !== shown) {
        setShown(opened);
        setValue(test?.name ?? "");
        setError(null);
    }

    const busy = update.isPending;
    const name = cleanName(value);
    const length = nameLength(name);
    const valid = !looksBlank(name) && length <= TEST_NAME_MAX;

    const save = async (e?: FormEvent) => {
        e?.preventDefault();
        if (!test || busy || !valid) return;
        if (name === test.name) {
            onClose();
            return;
        }
        setError(null);
        try {
            const result = await update.mutateAsync({ testId: test.id, patch: { name } });
            if (isRefused(result)) {
                setError(result.reason === "not_enabled" ? PAUSED_LINE : UNEXPECTED);
                return;
            }
            onClose();
        } catch (err) {
            setError(failureLine(err));
        }
    };

    return (
        <Dialog
            open={!!test}
            onOpenChange={(open) => {
                if (!open && !busy) onClose();
            }}
        >
            <CtDialogContent className="w-[calc(100vw-2rem)] max-w-md gap-5 rounded-2xl" onCloseAutoFocus={focusBack(returnFocus)}>
                <form onSubmit={save} className="space-y-5">
                    <DialogHeader className="text-left">
                        <DialogTitle className="font-display text-lg">Rename</DialogTitle>
                        <DialogDescription className="sr-only">Give this test a name of up to {TEST_NAME_MAX} characters.</DialogDescription>
                    </DialogHeader>
                    <div className="space-y-2">
                        <div className="flex items-baseline justify-between gap-3">
                            <Label htmlFor="ct-rename" className="text-sm font-semibold">
                                Name
                            </Label>
                            <span aria-hidden="true" className="text-xs tabular-nums text-muted-foreground">
                                {length}/{TEST_NAME_MAX}
                            </span>
                        </div>
                        <Input
                            id="ct-rename"
                            value={value}
                            // Room for 80 emoji (two units each); the count above is what holds it to 80.
                            maxLength={TEST_NAME_MAX * 2}
                            autoComplete="off"
                            disabled={busy}
                            onChange={(e) => setValue(e.target.value)}
                            className="h-11 rounded-xl text-base"
                        />
                    </div>
                    {error && (
                        <p role="alert" className="text-sm font-medium text-[hsl(0_72%_38%)]">
                            {error}
                        </p>
                    )}
                    <DialogFooter className="gap-2 sm:gap-0">
                        <Button type="button" variant="outline" className={cn("h-11 rounded-xl", OUTLINE_HOVER)} onClick={onClose} disabled={busy}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            disabled={!valid}
                            aria-disabled={busy || undefined}
                            className="h-11 min-w-[7rem] rounded-xl bg-[#6C3EF4] font-semibold text-white hover:bg-[#5B2FE3]"
                        >
                            {busy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" />}
                            Save
                        </Button>
                    </DialogFooter>
                </form>
            </CtDialogContent>
        </Dialog>
    );
}

// ── Delete ───────────────────────────────────────────────────────────────────

export function DeleteTestDialog({ test, onClose, onDeleted, returnFocus }: DeleteTestDialogProps) {
    const remove = useCtDelete();
    const cancel = useRef<HTMLButtonElement>(null);
    const [error, setError] = useState<string | null>(null);
    const opened = test ? test.id : null;
    const [shown, setShown] = useState<string | null>(null);
    if (opened !== shown) {
        setShown(opened);
        setError(null);
    }
    const busy = remove.isPending;

    const confirm = async () => {
        if (!test || busy) return;
        setError(null);
        try {
            const result = await remove.mutateAsync(test.id);
            if (isRefused(result)) {
                setError(result.reason === "not_enabled" ? PAUSED_LINE : UNEXPECTED);
                return;
            }
            // `deleted: 0` means it was already gone: the student's wish holds either way.
            onDeleted?.();
            onClose();
        } catch (e) {
            setError(failureLine(e));
        }
    };

    return (
        <AlertDialog
            open={!!test}
            onOpenChange={(open) => {
                if (!open && !busy) onClose();
            }}
        >
            <AlertDialogContent
                className="w-[calc(100vw-2rem)] max-w-md gap-5 rounded-2xl sm:w-full"
                // Focus starts on Cancel (a plain Button, so Radix would focus nothing and leave it behind the dialog).
                onOpenAutoFocus={(e) => {
                    e.preventDefault();
                    cancel.current?.focus({ preventScroll: true });
                }}
                onCloseAutoFocus={focusBack(returnFocus)}
            >
                <AlertDialogHeader className="text-left">
                    <AlertDialogTitle className="font-display text-lg leading-snug">Delete this test? Its results go too.</AlertDialogTitle>
                    <AlertDialogDescription className="break-words leading-relaxed">
                        {test ? `${test.name} · ${fmtTaken(test.attempts)}` : ""}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                {error && (
                    <p role="alert" className="text-sm font-medium text-[hsl(0_72%_38%)]">
                        {error}
                    </p>
                )}
                <AlertDialogFooter className="gap-2 sm:gap-0">
                    <Button ref={cancel} type="button" variant="outline" className={cn("h-11 rounded-xl", OUTLINE_HOVER)} onClick={onClose} disabled={busy}>
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        variant="destructive"
                        className="h-11 min-w-[7rem] rounded-xl font-semibold"
                        onClick={confirm}
                        aria-disabled={busy || undefined}
                    >
                        {busy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" />}
                        Delete
                    </Button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

// ── Share ────────────────────────────────────────────────────────────────────

export const useShareLink: UseShareLink = () => {
    const share = useCtShare();
    const { toast } = useToast();
    const { mutateAsync } = share;

    const prepare: PrepareShareLink = useCallback(
        async (test) => {
            if (test.share_code) return ctShareUrl(test.share_code);
            try {
                const result = await mutateAsync({ testId: test.id, enable: true });
                if (isRefused(result)) {
                    toast({ description: result.reason === "sharing_off" ? SHARING_PAUSED : result.reason === "not_enabled" ? PAUSED_LINE : UNEXPECTED });
                    return null;
                }
                if (!result.share_code) {
                    toast({ variant: "destructive", description: UNEXPECTED });
                    return null;
                }
                return ctShareUrl(result.share_code);
            } catch (e) {
                toast({ variant: "destructive", description: failureLine(e) });
                return null;
            }
        },
        [mutateAsync, toast],
    );

    return { prepare };
};
