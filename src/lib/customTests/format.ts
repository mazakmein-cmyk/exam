/**
 * format.ts — numbers, clocks and dates the way the custom-test screens write
 * them (docs/custom-tests-ux.md section 7: "numbers en-IN").
 *
 * Pure: no React, no Supabase, so node tests drive it directly. Day and month
 * names are spelled out here rather than asked of Intl, because the copy deck
 * fixes their exact form ("Tue 2 Dec") and Intl's short forms differ between
 * engines ("Sept" in some, "Sep" in others).
 */

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const intFormat = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

/** A whole number in Indian grouping: 12480 → "12,480", 100000 → "1,00,000". */
export function fmtInt(n: number): string {
  const value = Number(n);
  return intFormat.format(Number.isFinite(value) ? Math.round(value) : 0);
}

/** "1 question" / "25 questions" — the number in en-IN. */
export function plural(n: number, one: string, many: string): string {
  return `${fmtInt(n)} ${Math.abs(n) === 1 ? one : many}`;
}

/** Just the word, for copy that places the number itself. */
export function pluralWord(n: number, one: string, many: string): string {
  return Math.abs(n) === 1 ? one : many;
}

/**
 * The runner's clock, exactly as the mock simulator writes it: minutes run on
 * past 60 ("125:00") so the two exam screens never disagree about a time.
 */
export function fmtClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

/** "25 min". */
export function fmtMinutes(minutes: number): string {
  return `${fmtInt(minutes)} min`;
}

/**
 * The pace of a real exam, as UX 4.6 words it: 60 → "1 min", 36 → "36 s",
 * 90 → "1½ min". Whole minutes and halves only; anything finer is noise to
 * someone choosing how long to give themselves.
 */
export function fmtPace(secondsPerQuestion: number): string {
  const s = Math.max(1, Math.round(Number(secondsPerQuestion) || 60));
  if (s < 60) return `${s} s`;
  const halves = Math.round((s / 60) * 2);
  const whole = Math.floor(halves / 2);
  return halves % 2 === 1 ? `${whole}½ min` : `${whole} min`;
}

/** "about 52 s a question" — time spent over the questions asked. */
export function fmtAboutPerQuestion(seconds: number, asked: number): string {
  const per = asked > 0 ? Math.round(Math.max(0, seconds) / asked) : 0;
  return `about ${fmtInt(per)} s a question`;
}

function toDate(value: string | number | Date): Date {
  return value instanceof Date ? value : new Date(value);
}

/** The local calendar day, "2026-12-04" — the draft's freshness stamp (UX 4.9). */
export function localDay(value: string | number | Date = Date.now()): string {
  const d = toDate(value);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** "4 Dec" — the {d Mon} of the copy deck. */
export function fmtDayMonth(value: string | number | Date): string {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** "Tue 2 Dec" — the {Day d Mon} of the copy deck. */
export function fmtWeekdayDate(value: string | number | Date): string {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return "";
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** "Today" for today, else "Tue 2 Dec" — the result rows on the test page. */
export function fmtWhen(value: string | number | Date, now: string | number | Date = Date.now()): string {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return "";
  return localDay(d) === localDay(now) ? "Today" : fmtWeekdayDate(d);
}

// ── Line breaks (decision 4 of the visual review) ────────────────────────────

/** A no-break space: "12 Q" joined by it never puts the Q alone on the next line. */
export const NBSP = String.fromCharCode(0xa0);

const UNITS = [
  "Q", "questions?", "min", "s", "papers?", "tests?", "topics?", "chapters?", "sections?", "subjects?", "exams?",
  "times", "more", "wrong", "right", "skipped", "answered", "marked", "always", "available", "removed", "left", "filters?",
  ...MONTHS,
].join("|");
const COUNT_UNIT = new RegExp(`(\\d[\\d,.]*) (?=(?:${UNITS})(?![\\p{L}\\p{N}]))`, "gu");

/**
 * A count and its unit held together for display: "29 questions", "12 Q",
 * "5 Dec", "25 min" each get a no-break space, so a wrapped line never leaves
 * "questions" or "Q" alone. Display only — never store or send the result
 * (the server and the tests know the plain space).
 */
export function keepTogether(text: string): string {
  return String(text ?? "").replace(COUNT_UNIT, `$1${NBSP}`);
}

/** Every space a no-break space, for a short label that must stay on one line ("SSC MTS"). */
export function nb(text: string): string {
  return String(text ?? "").replace(/ /g, NBSP);
}

/**
 * `phrase` held as one word wherever it appears in `text`: "the pace of the
 * real SSC MTS." never ends a line on "SSC" with "MTS." below. The one helper
 * for this — the hub, Set up and the cards all hold an exam's name with it.
 */
export function holdPhrase(text: string, phrase: string | null | undefined): string {
  const body = String(text ?? "");
  if (!phrase || !phrase.includes(" ")) return body;
  return body.split(phrase).join(nb(phrase));
}

/** "taken once" / "taken 3 times" / "Not taken" (hub cards). */
export function fmtTaken(attempts: number): string {
  if (!attempts) return "Not taken";
  if (attempts === 1) return "taken once";
  return `taken ${fmtInt(attempts)} times`;
}

/**
 * What the server takes for "no name" (custom_test__clean_name): nothing left
 * once spaces, control and invisible format characters, zero-width joiners,
 * Hangul fillers and the blank Braille cell are gone. Joiners inside a name
 * with visible letters stay (Devanagari spells with them); this only says
 * whether anything can be seen.
 */
// Control characters are what it looks for.
// eslint-disable-next-line no-control-regex
const INVISIBLE = /[\s\u0000-\u001F\u007F-\u009F\u00AD\u061C\u115F\u1160\u180E\u200B-\u200F\u2028\u2029\u202A-\u202E\u2060-\u2064\u2066-\u206F\u2800\u3164\uFEFF\uFFA0]/gu;
export function hasVisible(name: string | null | undefined): boolean {
    return String(name ?? "").replace(INVISIBLE, "") !== "";
}

/**
 * Digits as a Hindi (or Urdu, Bengali, Tamil…) keyboard types them, read as
 * 0–9: "२५" is 25. Each of these scripts keeps its ten digits in a row from
 * the code point given here.
 */
const DIGIT_ZEROS = [0x0660, 0x06f0, 0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66];
export function asciiDigits(text: string): string {
    return String(text).replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0A66-\u0A6F\u0AE6-\u0AEF\u0B66-\u0B6F\u0BE6-\u0BEF\u0C66-\u0C6F\u0CE6-\u0CEF\u0D66-\u0D6F]/g, (ch) => {
        const c = ch.charCodeAt(0);
        const zero = DIGIT_ZEROS.find((z) => c >= z && c <= z + 9) ?? c;
        return String(c - zero);
    });
}
