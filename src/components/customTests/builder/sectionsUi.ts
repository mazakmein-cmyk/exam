/**
 * sectionsUi.ts — the small shared pieces of the sections editor's screens
 * (SectionsEditor, SectionMove, SectionAdd): the 768 px switch between a
 * bottom Drawer and a Popover or Dialog, and the words a line shows.
 */
import { useEffect, useState } from "react";
import { keepTogether, plural } from "@/lib/customTests/format";
import type { CtSectionLine } from "@/lib/customTests/sections";

const WIDE = "(min-width: 768px)";

/** True from 768 px: a Popover or Dialog rather than a bottom Drawer. */
export function useWideSurface(): boolean {
    const read = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(WIDE).matches;
    const [wide, setWide] = useState(read);
    useEffect(() => {
        if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
        const mql = window.matchMedia(WIDE);
        const change = () => setWide(mql.matches);
        change();
        mql.addEventListener?.("change", change);
        return () => mql.removeEventListener?.("change", change);
    }, []);
    return wide;
}

/**
 * What opens a subject or chapter line in place, in words (UX 12 rule 4: no
 * bare chevron): "Show 3 topics" / "Hide topics".
 */
export function partsToggle(line: CtSectionLine, open: boolean): string {
    const k = line.parts.length;
    const chapters = line.parts[0]?.level === 3;
    const one = chapters ? "chapter" : "topic";
    const many = chapters ? "chapters" : "topics";
    return open ? `Hide ${many}` : `Show ${plural(k, one, many)}`;
}

/** "28 questions" under a line's name. */
export const lineCount = (line: CtSectionLine) => keepTogether(plural(line.n, "question", "questions"));

/** The Move button: a quiet outline with its word, named with the line for a screen reader ("Move Percentage"). */
export const MOVE_BUTTON =
    "inline-flex h-11 shrink-0 items-center justify-center rounded-xl border border-border bg-card px-3.5 text-[13px] font-semibold text-[#5B2FE3] transition-colors " +
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted";

