/**
 * shared.ts — the props of the few custom-test pieces that one screen owns and
 * another screen mounts.
 *
 * Each screen of the feature lives in its own folder (hub, builder, test,
 * runner, result) and is built from the kit. A handful of pieces cross those
 * folders: the hub opens the result's "practise my mistakes" drawer, the hub
 * and the result both start a saved test, three places can hit the saved-tests
 * limit. Their props are written down here, once, so the piece and its callers
 * cannot drift apart: the owner implements `(props: XProps)`, the caller is
 * checked against the same type.
 *
 * Types only.
 */
import type { ReactNode } from "react";
import type { CtDeleteCandidate, CtTestSummary } from "@/lib/customTests/types";

/**
 * The page chrome every custom-test page except the builder and the runner
 * sits in: the site Navbar, a noindex SEO tag, the 16 px gutter and the
 * content width.
 *
 * Owner: `@/components/customTests/hub/PageShell` (named export `PageShell`).
 */
export type PageShellProps = {
    /** The browser tab title, without the site name. */
    title: string;
    /** A back link above the content, e.g. { to: "/custom-tests", label: "My custom tests" }. */
    back?: { to: string; label: string };
    /** "wide" = the library's max-w-7xl; "narrow" = a 720 px reading column. */
    width?: "wide" | "narrow";
    /**
     * The hub's frame: the library's own container (LIBRARY_MAIN) under the
     * library's header, so the tab row never moves between the Mock tab and
     * the Custom tab. The hub draws its own back link with that header.
     */
    library?: boolean;
    children: ReactNode;
};

/**
 * "We couldn't find it": one card for every custom-test page that is asked for
 * a test, a sitting or a result that is not there (a wrong link, someone
 * else's, deleted, not submitted yet). The first time these were seen in a
 * browser there were four of them, each with its own words and layout; a
 * student who mistypes a link should meet the same calm card wherever they are.
 *
 * It draws the card only. A page with the site chrome puts it inside PageShell;
 * the runner, which has no chrome, centres it on the screen.
 *
 * Owner: `@/components/customTests/kit/NotFoundCard` (named export `NotFoundCard`).
 */
export type NotFoundCardProps = {
    /** What is missing, as a sentence: "We couldn't find that test." */
    title: string;
    /** Why that might be, in one line. Optional. */
    line?: string;
    /** The one way forward. Defaults to "Go to my tests" -> the hub. */
    action?: { label: string; to: string };
};

/**
 * "Practise your mistakes" (UX 3.15): which answers, which mode, a name, Start.
 * Creates the test from the attempt and goes straight into it.
 *
 * Owner: `@/components/customTests/result/MistakesDrawer` (named export `MistakesDrawer`).
 * Mounted by the result page and by the hub's "Your mistakes" card.
 */
export type MistakesDrawerProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    attemptId: string;
    /** The name of the test the attempt belongs to; the new test is named after it. */
    testName: string;
    wrong: number;
    skipped: number;
};

/**
 * Starting a saved test from anywhere: "Start", "Resume" and "Same questions
 * again". Calls `custom_test_start`, hands the payload to the runner and
 * navigates to it; shows the refusal itself when there is one (none of the
 * test's questions are left, the feature is off).
 *
 * Owner: `@/components/customTests/test/TestActions` (named export `useStartTest`),
 * which returns `{ start, startingId }`.
 */
export type StartTest = (testId: string) => Promise<void>;
export type UseStartTest = () => { start: StartTest; startingId: string | null };

/**
 * Rename and delete, as the hub's card menu and the test page both offer them.
 * A null `test` means closed.
 *
 * Owner: `@/components/customTests/test/TestActions`
 * (named exports `RenameTestDialog`, `DeleteTestDialog`).
 */
export type RenameTestDialogProps = {
    test: Pick<CtTestSummary, "id" | "name"> | null;
    onClose: () => void;
    /**
     * Where focus goes when the dialog closes: the ⋯ that opened it. A dialog
     * opened from a menu item would otherwise give focus back to that item,
     * which is gone, so it fell to the page body.
     */
    returnFocus?: () => HTMLElement | null;
};

export type DeleteTestDialogProps = {
    test: Pick<CtTestSummary, "id" | "name" | "attempts"> | null;
    onClose: () => void;
    /** After the delete has gone through (the test page then leaves for the hub). */
    onDeleted?: () => void;
    /** As RenameTestDialogProps.returnFocus. */
    returnFocus?: () => HTMLElement | null;
};

/**
 * Making the link a test is shared by. Turns sharing on for the test if it is
 * not already, and resolves the full URL — or null after telling the student
 * why not (sharing is paused).
 *
 * Owner: `@/components/customTests/test/TestActions` (named export `useShareLink`),
 * which returns `prepare`. Pair it with the kit's ShareButton (`onPrepare`).
 */
export type PrepareShareLink = (test: Pick<CtTestSummary, "id" | "share_code">) => Promise<string | null>;
export type UseShareLink = () => { prepare: PrepareShareLink };

/**
 * The builder's Start (UX 4.10): create and start in one call, with everything
 * that can come back from it — the short-draw dialog, the daily and saved
 * limits, a network failure that keeps the choices.
 *
 * The purple button itself lives in the builder's pinned bar, which the
 * builder page owns; the flow behind it lives with the set-up step. So the
 * step exposes a hook and the page wires it to the bar: `start` on the
 * primary, `pending` for "Building your test…", `overlays` rendered once
 * anywhere in the page, `errorLine` under the bar.
 *
 * Owner: `@/components/customTests/builder/StartButton` (named export `useStartFlow`).
 * It must be called inside <BuilderProvider>.
 */
export type StartFlow = {
    start: () => void;
    pending: boolean;
    /** The dialogs this flow can raise. Render exactly once. */
    overlays: ReactNode;
    /** "Couldn't reach the server. Your choices are kept." — or null. */
    errorLine: string | null;
    /** Try the same create again (same token). */
    retry: () => void;
};
export type UseStartFlow = () => StartFlow;

/**
 * "You have 100 saved tests" (UX section 5, Saved limit): the candidates the
 * server offered, pre-ticked, and one button that deletes them and carries on.
 *
 * Owner: `@/components/customTests/builder/SavedLimitDialog` (named export `SavedLimitDialog`).
 * Mounted wherever a create or an accept can be refused `saved_limit`: the
 * builder's Start, the mistakes drawer, the share landing.
 */
export type SavedLimitDialogProps = {
    open: boolean;
    limit: number;
    candidates: CtDeleteCandidate[];
    onCancel: () => void;
    /** Called once the ticked tests are deleted: the caller repeats what was refused. */
    onFreed: () => void;
};
