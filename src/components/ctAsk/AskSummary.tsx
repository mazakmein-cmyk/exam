/**
 * AskSummary — the card shown when nothing is missing (plan 9.2): the test in
 * one line ("SSC MTS · Percentage · 5 questions · 7 min") and one button,
 * "See your test →", which hands over to "Your test". While the on-screen
 * keyboard is open the card is its one line, so the box and the line under it
 * stay in view; the button comes back when the keyboard closes.
 */
import { summarySee } from "@/lib/customTests/ask/copy";

export type AskSummaryProps = {
    line: string;
    keyboard: boolean;
    onSee: () => void;
};

const AskSummary = ({ line, keyboard, onSee }: AskSummaryProps) => (
    <div className="rounded-2xl border border-[#6C3EF4]/30 bg-[#6C3EF4]/5 p-3" data-ask-summary="" data-collapsed={keyboard ? "" : undefined}>
        <p className="break-words text-sm font-semibold leading-snug text-foreground [overflow-wrap:anywhere]">{line}</p>
        {!keyboard && (
            <button
                type="button"
                onClick={onSee}
                className="mt-3 flex h-12 w-full items-center justify-center rounded-xl bg-[#6C3EF4] px-4 font-semibold text-white shadow-md shadow-[#6C3EF4]/20 hover:bg-[#5B2FE3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
                {summarySee}
            </button>
        )}
    </div>
);

export default AskSummary;
