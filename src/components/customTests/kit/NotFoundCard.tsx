/**
 * NotFoundCard — "We couldn't find it", the one card every custom-test page
 * shows when it is asked for a test, a sitting or a result that is not there
 * (a mistyped link, someone else's, deleted, not submitted yet). The first
 * pictures had four designs for this; a student who follows a dead link should
 * meet the same calm card wherever they land.
 *
 *   [icon]
 *   We couldn't find this test              h1, Plus Jakarta 20, balanced
 *   It may have been deleted, or the link   muted reason, one line or two
 *   is from another account.
 *   [ Go to my tests ]                      the one way forward, purple
 *
 * It draws the card only (StateCard), left-aligned and at most 28rem wide, and
 * never centres itself: a page with the site chrome puts it in PageShell,
 * where its left edge meets the back link's; the runner, which has no chrome,
 * centres it on the screen. Its button is the screen's one filled purple
 * button.
 */
import { Link } from "react-router-dom";
import { SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { NotFoundCardProps } from "@/components/customTests/shared";
import { StateCard } from "./StateCard";
import { STATE_PRIMARY } from "./targets";

export type { NotFoundCardProps };

const DEFAULT_ACTION = { label: "Go to my tests", to: "/custom-tests" };

export const NotFoundCard = ({ title, line, action = DEFAULT_ACTION }: NotFoundCardProps) => (
    <StateCard icon={<SearchX className="h-5 w-5" />} title={title} text={line}>
        <Button asChild className={STATE_PRIMARY}>
            <Link to={action.to}>{action.label}</Link>
        </Button>
    </StateCard>
);

export default NotFoundCard;
