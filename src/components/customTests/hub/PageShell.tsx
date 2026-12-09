/**
 * PageShell — the Exam Library's own chrome for the custom-test pages that are
 * read rather than taken: the hub, a test, a result, a share landing. The
 * builder and the runner have frames of their own.
 *
 * Same Navbar as the library (Marketplace.tsx), so moving between the Mock tab
 * and the Custom tab never changes the top of the screen. Every page here is
 * private to one student, so the SEO tag is always noindex (and SEO.tsx then
 * writes no canonical, no OpenGraph card, nothing that names the URL).
 *
 * The container is the library's own (Marketplace.tsx: max-w-7xl, 24 px
 * gutter), so at 1280 the back link, a title and the library's tabs start on
 * the same line. Phones keep a 16 px gutter (UX 3): they are the main device
 * and these pages are dense.
 *
 * "narrow" is a reading column for the pages with one thing to say (a link
 * that does not work, a test that is not there): 720 px, left-aligned with
 * the back link above it rather than floating in the middle of the window.
 *
 * `library` is the hub's: the library's container class for class
 * (LIBRARY_MAIN, 24 px gutter and 32 px on top at every width) under the
 * library's own header, so the tab row does not move by a pixel between the
 * Mock tab and the Custom tab. The hub draws LibraryHeader itself (its back
 * link included), so `back` is not used with it.
 */
import { Link, useLocation } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import Navbar from "@/components/Navbar";
import SEO from "@/components/SEO";
import { cn } from "@/lib/utils";
import type { PageShellProps } from "@/components/customTests/shared";
import { LIBRARY_MAIN } from "./LibraryHeader";

const DESCRIPTION = "Build your own practice test from real exam papers on MockSetu.";

export const PageShell = ({ title, back, width = "wide", library = false, children }: PageShellProps) => {
    const { pathname } = useLocation();

    return (
        <div className="min-h-screen bg-background">
            <SEO title={`${title} | MockSetu`} description={DESCRIPTION} path={pathname} noindex />
            <Navbar navButtonLabel="Analytics" navButtonLink="/analytics?from=marketplace" />
            <main className={library ? cn(LIBRARY_MAIN, "pb-12") : "mx-auto w-full max-w-7xl px-4 pb-12 pt-6 md:px-6 md:pt-8"}>
                {back && (
                    // min-h-11 makes the line a full 44 px target without moving the text.
                    <Link
                        to={back.to}
                        className="-ml-1 mb-3 flex min-h-11 w-fit items-center gap-2 rounded-lg px-1 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
                        {back.label}
                    </Link>
                )}
                {width === "narrow" ? <div className="max-w-[720px]">{children}</div> : children}
            </main>
        </div>
    );
};

export default PageShell;
