/**
 * LibraryTabs — the Exam Library's tab row, and the hub's (UX 3.1).
 *
 * The two existing tabs are copied class for class from Marketplace.tsx, so
 * with `showCustom` false (the migration not pasted, or the feature off) the
 * row is the one students see today, at every width.
 *
 * With the third tab there are two forms:
 *
 *   compact   the three share the row equally at 44 px tall, without icons, as
 *             "Mock Exams" | "Live Exams" | "Custom"; the Join with code button
 *             (`joinSlot`) takes its own right-aligned line under them.
 *   full      today's row plus "Custom Tests", icons, "My Live Exams" spelled
 *             out, Join on the same line.
 *
 * The full form is 465 px of tabs (measured in Chrome, Inter 14 px) and, with
 * Join, 465 + 12 + 155 = 632 px. With the library's 24 px gutters it fits from
 * 513 px without Join and from 680 px with it, so the compact form holds up to
 * 528 / 696 px (a little slack for font metrics). The first version switched at
 * 400 px, where 465 px of tabs met 364 px of room: the library and the hub
 * scrolled sideways on 412 px phones (India's commonest width) and "Custom
 * Tests" was cut to "Custor". Which breakpoint applies depends only on whether
 * the page passes a join button, so the row never wraps Join under a full row.
 *
 * The tabs move between pages (the library and the hub), so they are buttons
 * that say which one is current (aria-current), not an ARIA tablist.
 */
import type { ReactNode } from "react";
import { FileText, ListChecks, Radio } from "lucide-react";
import { cn } from "@/lib/utils";

export type LibraryTab = "mock" | "live" | "custom";

export type LibraryTabsProps = {
    active: LibraryTab;
    onSelect: (tab: LibraryTab) => void;
    /** False hides the third tab entirely. */
    showCustom: boolean;
    /** The "Join with code" button, when the page offers it. */
    joinSlot?: ReactNode;
    className?: string;
};

const tabClass = (on: boolean) =>
    `flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all duration-200 ${
        on ? "bg-background text-foreground shadow-sm border border-border/60" : "text-muted-foreground hover:text-foreground"
    }`;

/**
 * Every class that changes between the compact and the full form, once per
 * breakpoint. Spelled out in full (not built from a prefix) because Tailwind
 * only generates the classes it finds written in the source.
 */
type Form = { tab: string; icon: string; short: string; long: string; track: string; join: string };

const FORMS: Record<"plain" | "join", Form> = {
    // No join button: the full form fits from 513 px.
    plain: {
        tab: "h-11 flex-1 justify-center whitespace-nowrap px-1.5 text-[13px] min-[528px]:h-11 min-[528px]:flex-none min-[528px]:justify-start min-[528px]:px-4 min-[528px]:text-sm",
        icon: "hidden h-4 w-4 min-[528px]:block",
        short: "min-[528px]:hidden",
        long: "hidden min-[528px]:inline",
        track: "w-full min-[528px]:w-fit",
        join: "w-full justify-end min-[528px]:w-auto",
    },
    // With "Join with code" on the same line: from 680 px.
    join: {
        tab: "h-11 flex-1 justify-center whitespace-nowrap px-1.5 text-[13px] min-[696px]:h-11 min-[696px]:flex-none min-[696px]:justify-start min-[696px]:px-4 min-[696px]:text-sm",
        icon: "hidden h-4 w-4 min-[696px]:block",
        short: "min-[696px]:hidden",
        long: "hidden min-[696px]:inline",
        track: "w-full min-[696px]:w-fit",
        join: "w-full justify-end min-[696px]:w-auto",
    },
};

/**
 * Compact: equal thirds, 44 px, no icon, each label on one line (at 320 px a
 * third is about 90 px, which "Mock Exams" at 14 px overflows into two lines
 * that do not fit 44 px). Full: exactly tabClass.
 */
const tabClassThree = (on: boolean, form: Form) =>
    cn(tabClass(on), form.tab, "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring");

const LibraryTabs = ({ active, onSelect, showCustom, joinSlot, className }: LibraryTabsProps) => {
    if (!showCustom) {
        return (
            <div className={cn("flex flex-wrap items-center justify-between gap-3 mb-6", className)}>
                <div className="flex items-center gap-1 p-1 bg-muted/50 rounded-xl w-fit border border-border/50">
                    <button type="button" onClick={() => onSelect("mock")} aria-current={active === "mock" ? "page" : undefined} className={tabClass(active === "mock")}>
                        <FileText className="h-4 w-4" />
                        Mock Exams
                    </button>
                    <button type="button" onClick={() => onSelect("live")} aria-current={active === "live" ? "page" : undefined} className={tabClass(active === "live")}>
                        <Radio className="h-4 w-4" />
                        My Live Exams
                    </button>
                </div>
                {joinSlot}
            </div>
        );
    }

    const form = FORMS[joinSlot ? "join" : "plain"];
    return (
        <div className={cn("flex flex-wrap items-center justify-between gap-3 mb-6", className)}>
            <div className={cn("flex items-center gap-1 rounded-xl border border-border/50 bg-muted/50 p-1", form.track)}>
                <button type="button" onClick={() => onSelect("mock")} aria-current={active === "mock" ? "page" : undefined} className={tabClassThree(active === "mock", form)}>
                    <FileText aria-hidden="true" className={form.icon} />
                    Mock Exams
                </button>
                <button type="button" onClick={() => onSelect("live")} aria-current={active === "live" ? "page" : undefined} className={tabClassThree(active === "live", form)}>
                    <Radio aria-hidden="true" className={form.icon} />
                    <span className={form.short}>Live Exams</span>
                    <span className={form.long}>My Live Exams</span>
                </button>
                <button type="button" onClick={() => onSelect("custom")} aria-current={active === "custom" ? "page" : undefined} className={tabClassThree(active === "custom", form)}>
                    <ListChecks aria-hidden="true" className={form.icon} />
                    <span className={form.short}>Custom</span>
                    <span className={form.long}>Custom Tests</span>
                </button>
            </div>
            {joinSlot && <div className={cn("flex", form.join)}>{joinSlot}</div>}
        </div>
    );
};

export default LibraryTabs;
