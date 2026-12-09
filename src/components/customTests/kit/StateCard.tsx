/**
 * StateCard — the one card the custom-test pages use to say "this page has
 * nothing for you right now, here is the way on": not found, paused, a
 * creator's account, signed out. Icon tile, a heading, one muted line, the
 * action. NotFoundCard and StudentOnly are both made of it, so a student
 * meets one calm design for every dead end.
 *
 * Left-aligned and at most 28rem wide; it never centres itself (the page does,
 * when it has no chrome).
 */
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type StateCardProps = {
    icon: ReactNode;
    title: string;
    text?: string;
    /** The way on: one button (the screen's one filled purple button). */
    children?: ReactNode;
    className?: string;
};

export const StateCard = ({ icon, title, text, children, className }: StateCardProps) => (
    <section className={cn("w-full max-w-md rounded-2xl border border-border/60 bg-card p-6 shadow-sm", className)}>
        <div aria-hidden="true" className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#6C3EF4]/20 bg-[#6C3EF4]/10 text-[#6C3EF4]">
            {icon}
        </div>
        <h1 className="mt-4 font-display text-xl font-bold leading-snug text-foreground [text-wrap:balance]">{title}</h1>
        {text && <p className="mt-2 text-sm leading-relaxed text-muted-foreground [text-wrap:pretty]">{text}</p>}
        {children}
    </section>
);

export default StateCard;
