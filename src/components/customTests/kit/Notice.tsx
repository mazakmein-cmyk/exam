/**
 * Notice — an inline message in the flow of the page, with at most two actions
 * (UX 5, 6). Info for a fact, amber for "this is thin / this changed", error
 * for "this failed".
 *
 * Amber is hsl(38 92% 30%) on hsl(38 92% 95%), not the --warning token: the
 * token is a fill colour, and as text on its own tint it fails AA (UX 8). The
 * error text is a darker red than --destructive for the same reason.
 *
 * An error is role="alert" (said at once); amber and info are role="status"
 * (said when the reader is free), so a thin-bank notice that appears after a
 * tick does not cut across the tick's own announcement.
 */
import type { ReactNode } from "react";
import { AlertCircle, AlertTriangle, Info } from "lucide-react";
import { cn } from "@/lib/utils";

export type NoticeTone = "info" | "amber" | "error";

export type NoticeAction = {
    label: string;
    onClick: () => void;
    disabled?: boolean;
};

export type NoticeProps = {
    tone?: NoticeTone;
    /** The sentence. `children` may be given instead, for a line with markup. */
    text?: string;
    children?: ReactNode;
    /** At most two; more than two is a design that needs a dialog. */
    actions?: NoticeAction[];
    className?: string;
};

const TONES: Record<NoticeTone, { box: string; icon: string; button: string }> = {
    info: {
        box: "border-[#6C3EF4]/20 bg-[#6C3EF4]/[0.05] text-foreground",
        icon: "text-[#6C3EF4]",
        button: "border-[#6C3EF4]/30 text-[#5B2FE3] [@media(hover:hover)]:hover:bg-[#6C3EF4]/10",
    },
    // Alpha inside the colour: Tailwind writes no CSS for border-[hsl(…)]/40.
    amber: {
        box: "border-[hsl(38_92%_80%)] bg-[hsl(38_92%_95%)] text-[hsl(38_92%_30%)]",
        icon: "text-[hsl(38_92%_35%)]",
        button: "border-[hsl(38_92%_30%/0.4)] text-[hsl(38_92%_30%)] [@media(hover:hover)]:hover:bg-[hsl(38_92%_30%/0.1)]",
    },
    error: {
        box: "border-[hsl(0_84%_60%/0.3)] bg-[hsl(0_84%_60%/0.06)] text-[hsl(0_72%_38%)]",
        icon: "text-[hsl(0_72%_45%)]",
        button: "border-[hsl(0_72%_38%/0.4)] text-[hsl(0_72%_38%)] [@media(hover:hover)]:hover:bg-[hsl(0_72%_38%/0.1)]",
    },
};

const ICONS: Record<NoticeTone, typeof Info> = { info: Info, amber: AlertTriangle, error: AlertCircle };

const Notice = ({ tone = "info", text, children, actions = [], className }: NoticeProps) => {
    const look = TONES[tone];
    const Icon = ICONS[tone];
    const shown = actions.slice(0, 2);
    return (
        <div
            role={tone === "error" ? "alert" : "status"}
            className={cn("flex flex-col gap-3 rounded-xl border px-4 py-3 text-sm leading-relaxed", look.box, className)}
        >
            <div className="flex items-start gap-2.5">
                <Icon aria-hidden="true" className={cn("mt-0.5 h-4 w-4 shrink-0", look.icon)} />
                <div className="min-w-0 flex-1 break-words font-medium [text-wrap:pretty]">{children ?? text}</div>
            </div>
            {shown.length > 0 && (
                <div className="flex flex-wrap gap-2 pl-[26px]">
                    {shown.map((action) => (
                        <button
                            key={action.label}
                            type="button"
                            onClick={action.onClick}
                            disabled={action.disabled}
                            className={cn(
                                "inline-flex h-11 items-center justify-center rounded-xl border bg-transparent px-4 text-sm font-semibold transition-colors",
                                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                                "disabled:pointer-events-none disabled:opacity-50",
                                look.button,
                            )}
                        >
                            {action.label}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
};

export default Notice;
