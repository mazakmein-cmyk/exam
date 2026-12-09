/**
 * LeaveGuard — the browser's Back (or any link) out of a timed sitting asks
 * first (UX 3.14 "Leaving"). The clock is the server's and keeps running
 * whether or not the page is open, so the question is worth one tap.
 *
 * useBlocker only works under a data router; the app has one
 * (createBrowserRouter), a test's MemoryRouter does not, so the guard only
 * mounts where it can work. `shouldBlock` is read at the moment of leaving,
 * so the step to the result after a submit is never stopped.
 */
import { useCallback, useContext, useRef } from "react";
import { UNSAFE_DataRouterContext, useBlocker } from "react-router-dom";
import type { BlockerFunction } from "react-router-dom";
import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { OUTLINE_HOVER } from "@/components/customTests/kit/targets";
import { cn } from "@/lib/utils";

export type LeaveGuardProps = {
    shouldBlock: () => boolean;
    /** Answers the server has not acknowledged: they are on this phone, not "saved". */
    unsaved?: boolean;
};

const Blocking = ({ shouldBlock, unsaved = false }: LeaveGuardProps) => {
    const block = useCallback<BlockerFunction>(
        ({ currentLocation, nextLocation }) => currentLocation.pathname !== nextLocation.pathname && shouldBlock(),
        [shouldBlock],
    );
    const blocker = useBlocker(block);
    const open = blocker.state === "blocked";
    // Opened by the browser's Back, not a trigger: Stay gives focus back to
    // where it was (Radix would hand it to a trigger there is none of).
    const before = useRef<HTMLElement | null>(null);
    if (open && !before.current && document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
        before.current = document.activeElement;
    }
    const restore = (event: Event) => {
        event.preventDefault();
        const el = before.current;
        before.current = null;
        if (el?.isConnected) el.focus({ preventScroll: true });
    };
    return (
        <AlertDialog open={open} onOpenChange={(next) => !next && blocker.state === "blocked" && blocker.reset()}>
            <AlertDialogContent className="w-[calc(100vw-2rem)] max-w-md rounded-2xl sm:w-full" onCloseAutoFocus={restore}>
                <AlertDialogHeader>
                    <AlertDialogTitle>Leave this test?</AlertDialogTitle>
                    <AlertDialogDescription>
                        {unsaved ? "Your answers are kept on this phone, and the timer keeps running." : "Your answers are saved, and the timer keeps running."}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className="gap-2 sm:gap-0">
                    <AlertDialogCancel className={cn("h-11 rounded-xl", OUTLINE_HOVER)}>Stay</AlertDialogCancel>
                    <Button
                        type="button"
                        variant="outline"
                        onClick={() => blocker.state === "blocked" && blocker.proceed()}
                        className={cn("h-11 rounded-xl", OUTLINE_HOVER)}
                    >
                        Leave
                    </Button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
};

const LeaveGuard = (props: LeaveGuardProps) => {
    const dataRouter = useContext(UNSAFE_DataRouterContext);
    return dataRouter ? <Blocking {...props} /> : null;
};

export default LeaveGuard;
