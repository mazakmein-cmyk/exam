/**
 * RunnerMessage — the calm end of a sitting that cannot be taken: the test was
 * deleted (or the link is wrong), or none of its questions are left. One
 * sentence and the way back to the student's tests; nothing to retry.
 *
 * It is the kit's NotFoundCard — the one "we couldn't find it" card every
 * custom-test page shows — centred on the screen, because the runner has no
 * site chrome (no PageShell) to place it in.
 */
import { NotFoundCard } from "@/components/customTests/kit";
import { ctRoutes } from "@/lib/customTests/routes";

export type RunnerMessageProps = { reason: "not_found" | "too_few" };

const COPY = {
    not_found: {
        title: "We couldn't find this test.",
        line: "It may have been deleted, or the link is not complete.",
    },
    too_few: {
        title: "No questions left",
        line: "None of this test's questions are available any more — their papers were removed.",
    },
} as const;

const RunnerMessage = ({ reason }: RunnerMessageProps) => {
    const copy = COPY[reason];
    return (
        <main className="flex min-h-[100dvh] items-center justify-center bg-background px-4 py-10">
            <NotFoundCard title={copy.title} line={copy.line} action={{ label: "Go to my tests", to: ctRoutes.hub() }} />
        </main>
    );
};

export default RunnerMessage;
