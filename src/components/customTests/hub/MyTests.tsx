/**
 * MyTests — "My custom tests · n" (UX 3.2): the saved tests, most recent
 * activity first, ten shown and the rest one tap away ("Show all {n} tests", on the
 * client: the list already holds them).
 *
 * Every card action lands here and goes where the spec sends it: open the test
 * page; start, resume and "Same questions again" through the page's
 * useStartTest (shared with Continue, so one press shows on both); "New
 * questions" (on a taken card, and on one whose questions are all gone) to the builder on Set up
 * with the recipe; Share, Rename and Delete through the test page's own
 * dialogs, so the hub and the test page cannot word them differently.
 */
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
// By file, not the kit's index (which drags in the maths renderer): see CustomTests.tsx.
import TestCard from "@/components/customTests/kit/TestCard";
import type { TestCardAction } from "@/components/customTests/kit/TestCard";
import { DeleteTestDialog, RenameTestDialog } from "@/components/customTests/test/TestActions";
import { ctRoutes } from "@/lib/customTests/routes";
import { fmtInt } from "@/lib/customTests/format";
import type { CtList, CtTestSummary } from "@/lib/customTests/types";
import { CARDS_SHOWN, CARDS_SHOWN_THREE_UP, myTestsHeading } from "./hubModel";
import ShareTestDialog from "./ShareTestDialog";

export type MyTestsProps = {
    list: CtList;
    /** No new tests left today. */
    newTestsBlocked: boolean;
    /** Sharing is on (the admin's switch and the list's own word). */
    sharing: boolean;
    /** Start, resume or sit again (the page's one useStartTest, shared with Continue). */
    onStart: (test: CtTestSummary, action: TestCardAction) => void;
    /** The test being started and the button that started it. */
    starting: { id: string; action: TestCardAction } | null;
};

/** Three cards a row from 1024 px (lg). */
function useThreeUp(): boolean {
    const query = "(min-width: 1024px)";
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

const MyTests = ({ list, newTestsBlocked, sharing, onStart, starting }: MyTestsProps) => {
    const navigate = useNavigate();
    const [showAll, setShowAll] = useState(false);
    const [renaming, setRenaming] = useState<CtTestSummary | null>(null);
    const [deleting, setDeleting] = useState<CtTestSummary | null>(null);
    const [sharingTest, setSharingTest] = useState<CtTestSummary | null>(null);

    const tests = list.tests;
    const count = Math.max(list.count, tests.length);
    // Ten before "Show all", or nine in three columns: never one card alone on the last row.
    const first = useThreeUp() ? CARDS_SHOWN_THREE_UP : CARDS_SHOWN;
    const shown = showAll ? tests : tests.slice(0, first);

    // The card whose ⋯ opened a dialog: focus goes back to that ⋯ when it closes (or, once the
    // test is deleted, to the heading of the list).
    const menuOf = useRef<string | null>(null);
    const backToMenu = () => {
        const id = menuOf.current;
        const menu = id ? document.querySelector<HTMLElement>(`[data-test-menu="${CSS.escape(id)}"]`) : null;
        return menu ?? document.getElementById("ct-my-tests");
    };

    const onAction = (action: TestCardAction, test: CtTestSummary) => {
        if (action === "share" || action === "rename" || action === "delete") menuOf.current = test.id;
        switch (action) {
            case "open":
                navigate(ctRoutes.test(test.id));
                return;
            case "start":
            case "resume":
            case "again":
                onStart(test, action);
                return;
            case "recipe":
            case "buildLike":
                navigate(ctRoutes.builder({ step: "setup", from: test.id }));
                return;
            case "share":
                setSharingTest(test);
                return;
            case "rename":
                setRenaming(test);
                return;
            case "delete":
                setDeleting(test);
                return;
        }
    };

    if (tests.length === 0) return null;

    return (
        <section aria-labelledby="ct-my-tests" className="space-y-4">
            <h2 id="ct-my-tests" tabIndex={-1} className="scroll-mt-20 text-lg font-bold tracking-tight text-foreground tabular-nums focus:outline-none">
                {myTestsHeading(count, list.limits.max_saved)}
            </h2>
            <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {shown.map((test) => (
                    <li key={test.id} className="flex min-w-0">
                        <TestCard
                            test={test}
                            onAction={onAction}
                            sharing={sharing}
                            newTestsBlocked={newTestsBlocked}
                            busy={starting?.id === test.id ? starting.action : null}
                            className="w-full"
                        />
                    </li>
                ))}
            </ul>
            {!showAll && tests.length > first && (
                <Button type="button" variant="outline" onClick={() => setShowAll(true)} className="h-11 w-full rounded-xl font-semibold sm:w-auto hover:bg-background hover:text-foreground [@media(hover:hover)]:hover:bg-muted">
                    Show all {fmtInt(count)} tests
                </Button>
            )}

            <RenameTestDialog test={renaming} onClose={() => setRenaming(null)} returnFocus={backToMenu} />
            <DeleteTestDialog test={deleting} onClose={() => setDeleting(null)} returnFocus={backToMenu} />
            <ShareTestDialog test={sharingTest} onClose={() => setSharingTest(null)} returnFocus={backToMenu} />
        </section>
    );
};

export default MyTests;
