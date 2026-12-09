/**
 * StudentOnly — the gate every /custom-tests* screen sits behind (UX 5).
 *
 *   feature absent (migration not pasted)  → /marketplace, replace, silently
 *   still finding out                      → `fallback` (the screen's skeleton)
 *   switched off by the admin              → "Custom tests are paused right now…"
 *   a creator account                      → "Custom tests are for student accounts…"
 *   signed out                             → "Log in to build a test", returning here
 *   a student                              → the screen
 *
 * Absent comes first: with no SQL there is no feature to explain, whoever is
 * asking. A screen that has a guest view of its own (the hub, the share
 * landing) passes `allowGuest` and handles the guest itself.
 *
 * The three pages it draws itself sit in the site's own chrome (PageShell: the
 * Navbar, the page container), with the kit's StateCard where the content
 * goes. The first version floated one card on a blank page, which a student
 * meeting a paused feature without warning read as a crash.
 *
 * The login round trip is StudentAuth's ?returnTo=, checked with the same
 * same-origin rule the OAuth return uses (safeReturnTo), so a crafted path
 * can never turn this page into an open redirect.
 */
import type { ReactNode } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { Lock, PauseCircle, ListChecks } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageShell } from "@/components/customTests/hub/PageShell";
import { safeReturnTo } from "@/lib/authReturnIntent";
import type { CtGate, CtRole } from "@/lib/customTests/types";
import { StateCard } from "./StateCard";
import { STATE_PRIMARY } from "./targets";

export type StudentOnlyProps = {
    gate: Pick<CtGate, "state">;
    /** Null while the session is still being read. */
    role: CtRole | null;
    children: ReactNode;
    /** The screen draws its own guest view. */
    allowGuest?: boolean;
    /** Shown while the gate or the role is unknown. */
    fallback?: ReactNode;
    /** Where login returns to; defaults to this page. */
    returnTo?: string;
};

const StatePage = ({ pageTitle, icon, title, text, children }: { pageTitle: string; icon: ReactNode; title: string; text: string; children: ReactNode }) => (
    <PageShell title={pageTitle}>
        <StateCard icon={icon} title={title} text={text}>
            {children}
        </StateCard>
    </PageShell>
);

const StudentOnly = ({ gate, role, children, allowGuest = false, fallback = null, returnTo }: StudentOnlyProps) => {
    const location = useLocation();

    if (gate.state === "absent") return <Navigate to="/marketplace" replace />;
    if (gate.state === "loading" || role === null) return <>{fallback}</>;

    if (gate.state === "off") {
        return (
            <StatePage
                pageTitle="Custom tests"
                icon={<PauseCircle className="h-5 w-5" />}
                title="Custom tests are paused right now."
                text="Your saved tests and results are safe and will be back."
            >
                <Button asChild className={STATE_PRIMARY}>
                    <Link to="/marketplace">Back to the Exam Library</Link>
                </Button>
            </StatePage>
        );
    }

    if (role === "creator") {
        return (
            <StatePage
                pageTitle="Custom tests"
                icon={<Lock className="h-5 w-5" />}
                title="Custom tests are for student accounts."
                text="Your creator account can't take tests."
            >
                <Button asChild className={STATE_PRIMARY}>
                    <Link to="/dashboard">Back to Dashboard</Link>
                </Button>
            </StatePage>
        );
    }

    if (role === "guest" && !allowGuest) {
        const back = safeReturnTo(returnTo ?? `${location.pathname}${location.search}`) ?? "/custom-tests";
        return (
            <StatePage
                pageTitle="Custom tests"
                icon={<ListChecks className="h-5 w-5" />}
                title="Practise exactly what you need"
                text="Pick topics from real exam papers, choose how many and how long."
            >
                <Button asChild className={STATE_PRIMARY}>
                    <Link to={`/student-auth?returnTo=${encodeURIComponent(back)}`}>Log in to build a test</Link>
                </Button>
            </StatePage>
        );
    }

    return <>{children}</>;
};

export default StudentOnly;
