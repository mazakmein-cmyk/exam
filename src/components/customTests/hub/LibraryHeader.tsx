/**
 * LibraryHeader — the top of the Exam Library: "Back to Home", the "Public
 * Library" pill, the h1 and its one line, exactly as the library has always
 * drawn them. The library (Marketplace.tsx) and the custom-test hub both render
 * this one component inside the same container (LIBRARY_MAIN), so the tab row
 * under it sits on the same pixel on either tab: switching from Mock Exams to
 * Custom Tests changes what is below the tabs and nothing above them.
 *
 * The back link draws 20 px of text, as it always has; an invisible strip
 * around it makes the target 44 px tall without moving anything (UX 8).
 */
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

/** The library's page container: the hub and PageShell use the same one. */
export const LIBRARY_MAIN = "container mx-auto max-w-7xl px-6 py-8";

/** The library's back link, with a 44 px hit area that takes no room. */
export const BACK_LINK =
    "relative mb-6 flex w-fit items-center gap-2 rounded-md text-sm text-muted-foreground transition-colors hover:text-foreground " +
    "after:absolute after:-inset-x-2 after:-inset-y-3 after:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export const BackLink = ({ to, label, className }: { to: string; label: string; className?: string }) => (
    <Link to={to} className={cn(BACK_LINK, className)}>
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        {label}
    </Link>
);

const LibraryHeader = () => (
    <>
        <BackLink to="/" label="Back to Home" />
        <div className="mb-8 flex items-center justify-between">
            <div>
                <div className="mb-2 flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#6C3EF4]/20 bg-[#6C3EF4]/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-[#A855F7]">
                        Public Library
                    </span>
                </div>
                <h1 className="text-3xl font-bold tracking-tight text-foreground">Exam Library</h1>
                <p className="mt-1 text-sm text-muted-foreground">
                    Browse and take free MockSetu mock tests shared by the community — the same Mockset exam simulator, now with thousands of
                    timed JEE, NEET, CAT, GATE &amp; UPSC papers.
                </p>
            </div>
        </div>
    </>
);

export default LibraryHeader;
