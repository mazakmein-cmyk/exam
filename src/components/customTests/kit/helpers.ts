/**
 * helpers.ts — the kit's pure pieces: how an option set is read for display,
 * and the few number and date formats the cards print.
 *
 * No React here, so the components can share them without a component file
 * exporting a function (which breaks Fast Refresh). Not re-exported from the
 * kit's index: screens format through src/lib/customTests, these exist so the
 * kit never waits on another slice to draw a number.
 */
import { normalizeOptionLabels } from "@/lib/optionLabels.js";

/** "A", "B", … — the letter a row draws, and the one the practice band names. */
export const optionLetter = (index: number): string => String.fromCharCode(65 + index);

/** Options as stored. A question without an array has no options to draw. */
export function rawOptions(options: unknown): unknown[] {
    return Array.isArray(options) ? options : [];
}

/**
 * Options as drawn. Every row draws its own letter, so a label the extractor
 * printed into every option ("(a) How") would read twice; normalizeOptionLabels
 * drops it only when the whole set carries the printed sequence. It never
 * reorders, so an index key still points at the same row. Keys are always
 * resolved against rawOptions, never against this.
 */
export function displayOptions(options: unknown): unknown[] {
    const raw = rawOptions(options);
    const shown = normalizeOptionLabels(raw);
    return Array.isArray(shown) ? shown : raw;
}

/** The image for option `index`, or null. Blank strings are no image. */
export function optionImage(optionImageUrls: unknown, index: number): string | null {
    if (!Array.isArray(optionImageUrls)) return null;
    const url = optionImageUrls[index];
    return typeof url === "string" && url.trim() !== "" ? url : null;
}

/** The longest option's length, or Infinity when one has an image, markup or maths (no honest count). */
function longestPlainOption(options: unknown[], optionImageUrls: unknown): number {
    if (options.length < 2) return Infinity;
    let longest = 0;
    for (let i = 0; i < options.length; i++) {
        if (optionImage(optionImageUrls, i)) return Infinity;
        const s = String(options[i] ?? "");
        if (/[<$]|\\\(|\\\[/.test(s)) return Infinity;
        longest = Math.max(longest, s.trim().length);
    }
    return longest;
}

/**
 * The option grid's columns (UX 3.12). The answer control, the graded rows and
 * the read-only list all ask, so options never move when the verdict replaces
 * the control: two from 768 px for short options (≤ 24
 * characters), two from 1024 px for middling ones (≤ 40) — at 1280 a
 * 25-character option sat alone in an 894 px row — else one.
 */
export function optionGridClass(options: unknown[], optionImageUrls: unknown): string {
    const longest = longestPlainOption(options, optionImageUrls);
    if (longest <= 24) return "md:grid-cols-2";
    if (longest <= 40) return "lg:grid-cols-2";
    return "";
}

/** 1132 → "1,132" — the copy deck's numbers are en-IN. */
export const formatCount = (n: number): string => n.toLocaleString("en-IN");

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * "Tue 2 Dec" ({Day d Mon}) in the student's own time zone. Spelled out by hand:
 * Intl's short month for September is "Sept" in current CLDR data and "Sep" in
 * older, so a card would read differently from one phone to the next.
 */
export function formatDayDate(iso: string | null | undefined): string {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/**
 * Whole minutes a saved test runs for, or null when it has no timer. A
 * sectional test runs for the sum of its sections' clocks.
 */
export function testMinutes(test: {
    timing: "none" | "total" | "sections";
    total_seconds: number | null;
    sections: { seconds: number | null }[];
}): number | null {
    if (test.timing === "total") return test.total_seconds ? Math.round(test.total_seconds / 60) : null;
    if (test.timing === "sections") {
        const seconds = test.sections.reduce((sum, s) => sum + (s.seconds ?? 0), 0);
        return seconds > 0 ? Math.round(seconds / 60) : null;
    }
    return null;
}

/** "Not taken" · "taken once" · "taken 3 times" (UX 7, the hub's meta line). */
export function takenLine(attempts: number): string {
    if (attempts <= 0) return "Not taken";
    return attempts === 1 ? "taken once" : `taken ${attempts} times`;
}

/**
 * An open try as the runner shows it: the server counts every question the
 * test was built with, but a question whose paper has gone is not asked, so
 * "0 of 7 answered" must read "0 of 4" when the runner says "Q 1 of 4".
 * `missing` is null on the older tests of a long list: nothing to take away.
 */
export function openTry(
    test: { missing: number | null; active: { answered: number; total: number } | null },
): { answered: number; total: number } | null {
    if (!test.active) return null;
    const total = Math.max(0, test.active.total - Math.max(0, test.missing ?? 0));
    return { answered: Math.min(test.active.answered, total), total };
}
