/**
 * RunnerFrame — the runner's full-height exam frame, built the way the mock
 * simulator builds its own: a definite height (.exam-frame, 100dvh), a header
 * that never scrolls, the question column with its thumb bar under it, and
 * from 1024 px the palette as a column on the right. No site Navbar: taking a
 * test is the whole screen.
 *
 *   ┌ header: name · clock ─────────────────────────────┐
 *   │ section tabs (more than one section only)         │
 *   ├───────────────────────────────────┬───────────────┤
 *   │ the question (scrolls)            │ palette        │ ≥ 1024
 *   ├───────────────────────────────────┤ (320 px)       │
 *   │ thumb bar                         │                │
 *   └───────────────────────────────────┴───────────────┘
 */
import type { ReactNode } from "react";

export type RunnerFrameProps = {
    header: ReactNode;
    tabs?: ReactNode;
    /** The question column's body; it scrolls itself. */
    children: ReactNode;
    bar?: ReactNode;
    aside?: ReactNode;
};

const RunnerFrame = ({ header, tabs, children, bar, aside }: RunnerFrameProps) => (
    <div className="exam-frame flex flex-col bg-background">
        <header className="relative z-10 shrink-0 border-b border-border bg-card">
            {header}
            {tabs}
        </header>
        <div className="flex min-h-0 flex-1">
            <div className="flex min-w-0 flex-1 flex-col">
                {children}
                {bar}
            </div>
            {aside}
        </div>
    </div>
);

export default RunnerFrame;
