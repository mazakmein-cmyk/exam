/**
 * ask/tidy.ts — plan 10.1 and the number side of 10.2: the student's text as
 * the reader reads it and as AI reading is sent it.
 *
 *   - NFC, lower case, every script's digits to 0–9 (Devanagari, Bengali,
 *     full-width …: asciiDigits, the same fold the function applies on
 *     arrival), nukta and zero-width joiners dropped, chandrabindu read as
 *     anusvara (words.ts foldDevanagari);
 *   - number words to digits: English ("twenty five"), Hinglish (ek … sau) and
 *     Hindi script (एक … सौ). "do", "ek", "one", "teen", "char", "saath" and
 *     दो / एक become numbers only when a unit follows ("bana do", "ek test",
 *     "One Word Substitution", "ke saath" stay words);
 *   - hour fractions to minutes: aadha / आधा, sawa / सवा, dedh / डेढ़, paune /
 *     पौने, dhai / ढाई, saadhe / साढ़े + an hour word ("dedh ghante" → "90 min");
 *     "half an hour", "two and a half hours" too;
 *   - whitespace runs to one space.
 *
 * Every other character is kept where it was, so the personal-details check
 * (words.ts isPersonal) sees "98765.43210" and "ravi.k@gmail.com" as typed.
 *
 * It also answers contract 5, check 11 — "did the student type this number?"
 * (numberTyped): as typed, after the student's own unit conversion, or as the
 * known value changed by a typed number.
 *
 * Pure: no React, no network, no storage, no clock.
 */
import { HOUR_UNITS, MINUTE_UNITS, QUESTION_UNITS, SECOND_UNITS, foldDevanagari } from "./words";

/** One token of the tidied text. */
export type AskToken = {
    kind: "word" | "num" | "punct";
    /** As it stands in the tidied text ("20" for "bees", "min" for the "ghanta" of "aadha ghanta"). */
    t: string;
    /** The student's own word(s), lower case and folded, before number words became digits. Names are read on this. */
    o: string;
    /**
     * (final R-3) What a left-over phrase quotes (contract 13.74): a word or a mark as the student typed it — lower
     * case and NFC, NOT folded ("बढ़ा", never "बढा"). Matching never reads it. A token the tidy made (digits for
     * number words or another script's digits, "min" for an hour word) quotes `t`.
     */
    s: string;
    /** The value of a number token. */
    n: number | null;
    /** Whitespace stood before it. */
    gap: boolean;
};

export type AskTidied = {
    /** What the student typed. */
    raw: string;
    /** The tidied text: lower case, digits 0–9, number words as digits. AskRequest.message; what isPersonal reads. */
    text: string;
    tokens: AskToken[];
};

// ── Number words ────────────────────────────────────────────────────────────

const ENGLISH_ONES: Record<string, number> = {
    one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11,
    twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const ENGLISH_TENS: Record<string, number> = {
    twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
/**
 * (review) Own keys only: a plain lookup reads "constructor" or "toString" off
 * Object.prototype, and the tidied text sent to AI reading said "function Object() …".
 */
const ownNum = (table: Record<string, number>, k: string | null): number | null =>
    k != null && Object.prototype.hasOwnProperty.call(table, k) ? table[k] : null;

/** Hinglish and Hindi script: every word is its own value (Hindi numbers 1–99 are single words). */
const HINDI_WORDS: Record<string, number> = {
    ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, chhah: 6, chah: 6, saat: 7, aath: 8,
    nau: 9, das: 10, gyarah: 11, gyaarah: 11, barah: 12, baarah: 12, terah: 13, chaudah: 14, chodah: 14, pandrah: 15,
    pandra: 15, pundrah: 15, solah: 16, satrah: 17, athara: 18, atharah: 18, attharah: 18, unnis: 19, unees: 19,
    bees: 20, bis: 20, ikkis: 21, baais: 22, bais: 22, teis: 23, tees: 30, chaubis: 24, chobis: 24, pachis: 25,
    pachees: 25, pacchis: 25, pachchis: 25, chhabbis: 26, sattais: 27, satais: 27, atthais: 28, athais: 28,
    untis: 29, untees: 29, iktis: 31, battis: 32, taintis: 33, chautis: 34, paintis: 35, pentis: 35, chhattis: 36,
    saintis: 37, adtis: 38, untalis: 39, chalis: 40, chaalis: 40, chalees: 40, iktalis: 41, bayalis: 42,
    taintalis: 43, chavalis: 44, paintalis: 45, pentalis: 45, chhiyalis: 46, saintalis: 47, adtalis: 48,
    unchas: 49, pachas: 50, pachaas: 50, pachpan: 55, saath: 60, sattar: 70, pachattar: 75, pachhattar: 75,
    assi: 80, nabbe: 90, sau: 100,
    "एक": 1, "दो": 2, "तीन": 3, "चार": 4, "पांच": 5, "पाच": 5, "छह": 6, "छः": 6, "सात": 7, "आठ": 8, "नौ": 9,
    "दस": 10, "ग्यारह": 11, "बारह": 12, "तेरह": 13, "चौदह": 14, "पंद्रह": 15, "पन्द्रह": 15, "सोलह": 16,
    "सत्रह": 17, "अठारह": 18, "उन्नीस": 19, "बीस": 20, "इक्कीस": 21, "बाईस": 22, "तेईस": 23, "चौबीस": 24,
    "पच्चीस": 25, "छब्बीस": 26, "सत्ताईस": 27, "अट्ठाईस": 28, "उनतीस": 29, "तीस": 30, "इकतीस": 31, "बत्तीस": 32,
    "तैंतीस": 33, "चौंतीस": 34, "पैंतीस": 35, "छत्तीस": 36, "सैंतीस": 37, "अडतीस": 38, "उनतालीस": 39,
    "चालीस": 40, "पैंतालीस": 45, "पचास": 50, "पचपन": 55, "साठ": 60, "सत्तर": 70, "पचहत्तर": 75, "अस्सी": 80,
    "नब्बे": 90, "सौ": 100,
};
/** Number words that are also everyday words: numbers only when a unit follows. */
const NEEDS_UNIT = new Set(["one", "ek", "do", "teen", "char", "saath", "एक", "दो"]);
const HUNDRED = new Set(["hundred", "sau", "सौ"]);

/** Hour fractions (plan 10.1): minutes for "<word> <hour word>"; `plus` words take a whole number before the hour word. */
const FRACTION_ALONE: Record<string, number> = {
    aadha: 30, aadhe: 30, adha: 30, adhe: 30, "आधा": 30, "आधे": 30,
    dedh: 90, derh: 90, dedhh: 90, "डेढ": 90,
    dhai: 150, dhaai: 150, "ढाई": 150,
    sawa: 75, sava: 75, "सवा": 75,
    paune: 45, pone: 45, "पौने": 45,
};
/** "sawa 2 ghante" = 2h15, "paune 2" = 1h45, "saadhe 3" = 3h30. */
const FRACTION_WITH: Record<string, number> = {
    sawa: 15, sava: 15, "सवा": 15, paune: -15, pone: -15, "पौने": -15, saadhe: 30, sadhe: 30, saade: 30, "साढे": 30,
};

const fold = (s: string) => foldDevanagari(s);
const HOUR_SET = new Set(HOUR_UNITS.map(fold));
const UNIT_SET = new Set([...QUESTION_UNITS, ...MINUTE_UNITS, ...HOUR_UNITS, ...SECOND_UNITS].map(fold));
const HINDI = new Map(Object.entries(HINDI_WORDS).map(([k, v]) => [fold(k), v] as const));
const NEEDS = new Set([...NEEDS_UNIT].map(fold));
const HUND = new Set([...HUNDRED].map(fold));
/**
 * (integration) "ke saath" is "with", never sixty — also when a unit follows: "explanation ke
 * saath sawal do" asked for questions WITH explanations and was read as 60 questions. Sixty of
 * something stands without "ke" before it ("saath sawal") or is typed in digits, and a wrong
 * number is worse than being asked for the number (plan 10.11: a word joins a list only if it
 * never causes a wrong fill). Hindi script is not in doubt: साथ is "with", साठ is sixty.
 */
const WITH_BEFORE = new Set(["ke", "k", "के"].map(fold));
const WITH_WORD = "saath";
const FR_ALONE = new Map(Object.entries(FRACTION_ALONE).map(([k, v]) => [fold(k), v] as const));
const FR_WITH = new Map(Object.entries(FRACTION_WITH).map(([k, v]) => [fold(k), v] as const));

const DECIMAL_DIGIT = /\p{Nd}/u;

/**
 * Every decimal digit of any script (Devanagari, Bengali, full-width …) as
 * 0–9. Unicode assigns decimal digits only in runs of ten, 0 to 9, so a
 * digit's value is its distance from the start of its run, modulo 10. The
 * function's ask.ts has the same fold under the same name: a number typed in
 * another script is then a number to the reader, and a phone number typed in
 * one is personal here, before anything is sent (contract 7.1).
 */
export function asciiDigits(text: string): string {
    return text.replace(/\p{Nd}/gu, (d) => {
        const code = d.codePointAt(0) as number;
        if (code <= 0x7f) return d;
        let start = code;
        while (DECIMAL_DIGIT.test(String.fromCodePoint(start - 1))) start--;
        return String((code - start) % 10);
    });
}
/** A number, a run of letters (any script, with its marks), or one other character. */
const TOKEN = /[0-9]+(?:\.[0-9]+)?|[\p{L}\p{M}]+(?:['’][\p{L}]+)?|\S/gu;

type Raw = { t: string; kind: AskToken["kind"]; gap: boolean; at: number };

function lex(s: string): Raw[] {
    const out: Raw[] = [];
    let last = 0;
    for (const m of s.matchAll(TOKEN)) {
        const t = m[0];
        const at = m.index ?? 0;
        const gap = at > last && /\s/.test(s.slice(last, at));
        const kind: AskToken["kind"] = /^[0-9]/.test(t) ? "num" : /^[\p{L}\p{M}]/u.test(t) ? "word" : "punct";
        out.push({ t, kind, gap: gap || (out.length > 0 && at > last), at });
        last = at + t.length;
    }
    return out;
}

/**
 * (final R-3) Where each UTF-16 unit of the folded text stood in the text before folding: built one character at a
 * time with the very steps tidy() applies to the whole (fold, then asciiDigits; both work character by character).
 * null when the two do not line up, and then every token quotes its folded form, as before.
 */
function sourceMap(unfolded: string, folded: string): number[] | null {
    const map: number[] = [];
    let built = "";
    for (let k = 0; k < unfolded.length; ) {
        const ch = String.fromCodePoint(unfolded.codePointAt(k) as number);
        const out = asciiDigits(fold(ch));
        for (let u = 0; u < out.length; u++) map.push(k);
        built += out;
        k += ch.length;
    }
    return built === folded ? map : null;
}

/** Reads one number phrase starting at i; returns its value and how many raw tokens it used, or null. */
function numberAt(raw: Raw[], i: number): { value: number; used: number } | null {
    const w = (k: number) => (raw[k] && raw[k].kind === "word" ? raw[k].t : null);
    const t0 = w(i);
    if (t0 == null) return null;
    let value: number | null = null;
    let used = 0;
    if (ownNum(ENGLISH_TENS, t0) != null) {
        value = ownNum(ENGLISH_TENS, t0) as number;
        used = 1;
        // "twenty five", "twenty-five"
        let k = i + 1;
        if (raw[k] && raw[k].kind === "punct" && raw[k].t === "-" && !raw[k].gap && raw[k + 1] && !raw[k + 1].gap) k++;
        const nx = w(k);
        const one = ownNum(ENGLISH_ONES, nx);
        if (nx && one != null && one < 10) {
            value += one;
            used = k - i + 1;
        }
    } else if (ownNum(ENGLISH_ONES, t0) != null) {
        value = ownNum(ENGLISH_ONES, t0) as number;
        used = 1;
    } else if (HINDI.has(t0)) {
        value = HINDI.get(t0) as number;
        used = 1;
    } else if (t0 === "a" || t0 === "an") {
        // "a hundred", "an hour" (the hour case is handled by the caller)
        const nx = w(i + 1);
        if (nx && HUND.has(nx)) {
            value = 1;
            used = 1;
        } else return null;
    } else return null;
    // "two hundred", "do sau", "ek sau bees"
    const after = w(i + used);
    if (after && HUND.has(after) && value < 10) {
        value = value * 100;
        used += 1;
        let k = i + used;
        if (w(k) === "and") k++;
        const rest = numberAt(raw, k);
        if (rest && rest.value < 100 && !HUND.has(w(k) as string)) {
            value += rest.value;
            used = k - i + rest.used;
        }
    }
    return { value, used };
}

/** One token that is a whole number on its own (digits, or one number word): "3", "teen", "तीन". */
function singleNumber(raw: Raw[], k: number): number | null {
    const r = raw[k];
    if (!r) return null;
    if (r.kind === "num") return /^[0-9]+$/.test(r.t) ? Number(r.t) : null;
    if (r.kind !== "word") return null;
    return ownNum(ENGLISH_ONES, r.t) ?? (HINDI.has(r.t) ? (HINDI.get(r.t) as number) : null);
}

const unitAfter = (raw: Raw[], k: number) => !!raw[k] && raw[k].kind === "word" && (UNIT_SET.has(raw[k].t) || HUND.has(raw[k].t));

/** The tidied text and its tokens (plan 10.1). */
export function tidy(rawText: string): AskTidied {
    const raw = String(rawText ?? "");
    const lowered = asciiDigits(fold(raw.normalize("NFC").toLowerCase()));
    const lx = lex(lowered);
    const unfolded = raw.normalize("NFC").toLowerCase();
    const map = sourceMap(unfolded, lowered);
    /** (final R-3) A token's characters as typed: its span in the unfolded text, with a nukta folded away after its last letter. */
    const typed = (r: Raw): string => {
        if (!map || !r.t.length) return r.t;
        const last = map[r.at + r.t.length - 1];
        let to = last + String.fromCodePoint(unfolded.codePointAt(last) as number).length;
        while (unfolded[to] === "़") to++;
        return unfolded.slice(map[r.at], to);
    };
    const tokens: AskToken[] = [];
    const push = (kind: AskToken["kind"], t: string, o: string, n: number | null, gap: boolean, s: string = t) =>
        tokens.push({ kind, t, o, n, gap: tokens.length === 0 ? false : gap, s });
    const join = (from: number, to: number) =>
        lx.slice(from, to).map((r, k) => (k > 0 && r.gap ? " " : "") + r.t).join("");

    let i = 0;
    while (i < lx.length) {
        const r = lx[i];
        const w = r.kind === "word" ? r.t : null;
        const isHour = (k: number) => !!lx[k] && lx[k].kind === "word" && HOUR_SET.has(lx[k].t);

        // Hour fractions: "aadha ghanta", "sawa 2 ghante", "saadhe teen ghante".
        if (w && (FR_ALONE.has(w) || FR_WITH.has(w))) {
            // (review) The same fractions of a hundred: "dhai sau" = 250, "dedh sau" = 150, "saadhe teen sau" = 350
            // (never "sau" alone with the fraction word left over: "dhai sau sawal" is not 100).
            const isHundred = (k: number) => !!lx[k] && lx[k].kind === "word" && HUND.has(lx[k].t);
            if (FR_ALONE.has(w) && isHundred(i + 1)) {
                const v = Math.round(((FR_ALONE.get(w) as number) / 60) * 100);
                push("num", String(v), join(i, i + 2), v, r.gap);
                i += 2;
                continue;
            }
            const single = singleNumber(lx, i + 1);
            if (FR_WITH.has(w) && single != null && single >= 1 && single <= 9 && isHundred(i + 2)) {
                const v = single * 100 + Math.round(((FR_WITH.get(w) as number) / 60) * 100);
                push("num", String(v), join(i, i + 3), v, r.gap);
                i += 3;
                continue;
            }
            if (FR_ALONE.has(w) && isHour(i + 1)) {
                push("num", String(FR_ALONE.get(w)), w, FR_ALONE.get(w) as number, r.gap);
                push("word", "min", lx[i + 1].t, null, true);
                i += 2;
                continue;
            }
            if (FR_WITH.has(w)) {
                let whole: { value: number; used: number } | null = null;
                if (lx[i + 1]?.kind === "num" && /^[0-9]+$/.test(lx[i + 1].t)) whole = { value: Number(lx[i + 1].t), used: 1 };
                else whole = numberAt(lx, i + 1);
                if (whole && whole.value >= 1 && whole.value <= 24 && isHour(i + 1 + whole.used)) {
                    const minutes = whole.value * 60 + (FR_WITH.get(w) as number);
                    push("num", String(minutes), join(i, i + 1 + whole.used), minutes, r.gap);
                    push("word", "min", lx[i + 1 + whole.used].t, null, true);
                    i += 2 + whole.used;
                    continue;
                }
            }
        }
        // "half an hour", "half hour", "an hour", "N and a half hours".
        if (w === "half" && (isHour(i + 1) || ((lx[i + 1]?.t === "an" || lx[i + 1]?.t === "a") && isHour(i + 2)))) {
            const used = isHour(i + 1) ? 1 : 2;
            push("num", "30", join(i, i + used), 30, r.gap);
            push("word", "min", lx[i + used].t, null, true);
            i += used + 1;
            continue;
        }
        if ((w === "an" || w === "a") && isHour(i + 1)) {
            push("num", "1", w, 1, r.gap);
            i += 1;
            continue;
        }
        // Digits or a number word, then "and a half" + an hour word.
        const asNum = r.kind === "num" && /^[0-9]+$/.test(r.t) ? { value: Number(r.t), used: 1 } : numberAt(lx, i);
        if (asNum && lx[i + asNum.used]?.t === "and" && lx[i + asNum.used + 1]?.t === "a" && lx[i + asNum.used + 2]?.t === "half" && isHour(i + asNum.used + 3)) {
            const minutes = asNum.value * 60 + 30;
            const end = i + asNum.used + 3;
            push("num", String(minutes), join(i, end), minutes, r.gap);
            push("word", "min", lx[end].t, null, true);
            i = end + 1;
            continue;
        }
        if (r.kind === "num") {
            push("num", r.t, r.t, Number(r.t), r.gap);
            i += 1;
            continue;
        }
        if (w && asNum) {
            const first = lx[i].t;
            const needsUnit = asNum.used === 1 && NEEDS.has(first);
            const before = lx[i - 1];
            const isWith = asNum.used === 1 && first === WITH_WORD && !!before && before.kind === "word" && WITH_BEFORE.has(before.t);
            if (!isWith && (!needsUnit || unitAfter(lx, i + asNum.used))) {
                push("num", String(asNum.value), join(i, i + asNum.used), asNum.value, r.gap);
                i += asNum.used;
                continue;
            }
        }
        push(r.kind, r.t, r.t, null, r.gap, typed(r));
        i += 1;
    }
    const text = tokens.map((t, k) => (k > 0 && t.gap ? " " : "") + t.t).join("");
    return { raw, text, tokens };
}

// ── Check 11: did the student type this number? ─────────────────────────────

/** Every number in the tidied text, decimals included. */
export function typedNumbers(tidied: AskTidied): number[] {
    return tidied.tokens.filter((t) => t.kind === "num" && t.n != null && Number.isFinite(t.n)).map((t) => t.n as number);
}

export type AskNumberUse =
    /** questions, per_pick: as typed, or the known number changed by a typed number. */
    | { kind: "count"; known?: number | null }
    /** split part: as typed, or an equal share of a typed total ("aadha maths aadha english, 40 sawal"). */
    | { kind: "share"; parts: number }
    /** total minutes: as typed, hours typed × 60, or the known minutes changed by a typed number. */
    | { kind: "minutes"; known?: number | null }
    /** seconds a question: as typed, or minutes typed × 60. */
    | { kind: "seconds" };

/** Contract 5, check 11. */
export function numberTyped(tidied: AskTidied, value: number, use: AskNumberUse): boolean {
    if (!Number.isInteger(value) || value < 1) return false;
    const typed = typedNumbers(tidied);
    if (typed.includes(value)) return true;
    const changedBy = (known: number | null | undefined) =>
        known != null && typed.some((t) => Number.isInteger(t) && (known + t === value || known - t === value));
    switch (use.kind) {
        case "count":
            return changedBy(use.known);
        case "share":
            return use.parts >= 2 && typed.includes(value * use.parts);
        case "minutes":
            return typed.some((t) => Math.abs(t * 60 - value) < 1e-9) || changedBy(use.known);
        case "seconds":
            return typed.some((t) => Math.abs(t * 60 - value) < 1e-9);
    }
    return false;
}
