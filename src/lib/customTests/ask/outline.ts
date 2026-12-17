/**
 * ask/outline.ts — what AI reading is sent (contract 3, 4.2; plan 12.1).
 *
 *   buildOutline(index, category)  one numbered line per row of the settled
 *       exam, in buildTreeIndex(...).order, no counts, short forms on subject
 *       and chapter lines; at most ASK_OUTLINE_MAX_LINES lines and
 *       ASK_OUTLINE_MAX_BYTES bytes, else chapters only, else subjects only,
 *       else null (nothing is sent for this exam). Every line matches
 *       ASK_OUTLINE_LINE; numbers run 1..k; the first line is a subject; a line
 *       is at most one level deeper than the line before.
 *   knownOf(spec)                  what is settled, by row NAME.
 *   buildRequest(...)              the POST body, or null when it would be
 *       refused (over 36 KB, a message out of bounds, personal details).
 *
 * Pure: no React, no network, no storage, no clock (the caller gives `today`).
 */
import type { CtTreeIndex } from "../tree";
import {
    ASK_BODY_MAX_BYTES,
    ASK_EXAMS_MAX,
    ASK_EXAM_NAME_MAX,
    ASK_FORM_COUNT_MAX,
    ASK_FORM_TIME_MAX,
    ASK_KNOWN_NAMES_MAX,
    ASK_MESSAGE_MAX,
    ASK_OUTLINE_DEPTHS,
    ASK_OUTLINE_INDENT,
    ASK_OUTLINE_LINE,
    ASK_OUTLINE_MAX_BYTES,
    ASK_OUTLINE_MAX_LINES,
    ASK_OUTLINE_NAME_MAX,
    ASK_SHORT_FORMS_MAX,
    ASK_YEARS_MAX,
    ASK_YEAR_MAX,
    ASK_YEAR_MIN,
    type AskExamRef,
    type AskKnown,
    type AskOutlineDepth,
    type AskOutlineSent,
    type AskQuestionId,
    type AskRequest,
    type AskRowRef,
    type AskSpec,
} from "./types";
import { SHORT_FORMS, isPersonal, normKey } from "./words";

const SHORT_FORM_WORD = /^[a-z0-9]{1,12}(?: [a-z0-9]{1,12}){0,2}$/;

/** UTF-8 bytes of a string. */
export function utf8Bytes(s: string): number {
    let bytes = 0;
    for (const ch of s) {
        const c = ch.codePointAt(0) as number;
        bytes += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
    }
    return bytes;
}

/**
 * A row's name as an outline line carries it (contract 3): control characters
 * to a space, "[" to "(", "]" to ")", whitespace runs to one space, trimmed,
 * cut to 120 characters (code points). "" = the row is left out.
 */
export function cleanName(name: string): string {
    // eslint-disable-next-line no-control-regex
    const s = String(name ?? "").replace(/[\x00-\x1F\x7F]/g, " ").replace(/\[/g, "(").replace(/\]/g, ")").replace(/\s+/g, " ").trim();
    // (review) ASK_OUTLINE_LINE has no "u" flag: it counts UTF-16 units, so a name of 120 code points with
    // letters outside the BMP ("𝛼") failed the pattern and dropped the whole exam to chapters. Cut at 120 units,
    // never inside a pair (so also at most 120 code points).
    if (s.length <= ASK_OUTLINE_NAME_MAX) return s;
    let out = "";
    for (const cp of s) {
        if (out.length + cp.length > ASK_OUTLINE_NAME_MAX) break;
        out += cp;
    }
    return out.trim();
}

/** The ASCII short forms of a subject or chapter row (words.ts), at most 8. */
export function shortFormsOf(name: string): string[] {
    const key = normKey(name);
    const out: string[] = [];
    for (const sf of SHORT_FORMS) {
        if (sf.key !== key) continue;
        for (const f of sf.ascii) {
            const w = f.toLowerCase();
            if (SHORT_FORM_WORD.test(w) && !out.includes(w)) out.push(w);
        }
    }
    return out.slice(0, ASK_SHORT_FORMS_MAX);
}

const depthOf = (level: number) => level - 2;

/** One outline line. */
function lineFor(no: number, level: number, name: string, forms: string[]): string {
    const tail = forms.length ? ` [${forms.join(", ")}]` : "";
    return `${no}  ${ASK_OUTLINE_INDENT.repeat(depthOf(level))}${name}${tail}`;
}

/** Contract 3's checks on a finished list of lines. */
export function outlineOk(lines: string[]): boolean {
    if (!lines.length || lines.length > ASK_OUTLINE_MAX_LINES) return false;
    if (utf8Bytes(lines.join("\n")) > ASK_OUTLINE_MAX_BYTES) return false;
    let prevDepth = -1;
    for (let i = 0; i < lines.length; i++) {
        const m = ASK_OUTLINE_LINE.exec(lines[i]);
        if (!m || Number(m[1]) !== i + 1) return false;
        const depth = m[2].length / 2;
        if (i === 0 && depth !== 0) return false;
        if (depth > prevDepth + 1) return false;
        prevDepth = depth;
    }
    return true;
}

function build(index: CtTreeIndex, category: string, depth: AskOutlineDepth): AskOutlineSent | null {
    const maxLevel = depth === "topics" ? 4 : depth === "chapters" ? 3 : 2;
    const lines: string[] = [];
    const rows: AskRowRef[] = [];
    const skipped = new Set<string>();
    for (const mkey of index.order) {
        const row = index.rows.get(mkey);
        if (!row || row.level > maxLevel || !(row.n > 0)) continue;
        // A row whose name cleans to nothing is left out, and so is everything under it (its children would read as another row's).
        if (row.parent && skipped.has(row.parent)) {
            skipped.add(mkey);
            continue;
        }
        const name = cleanName(row.name);
        if (!name) {
            skipped.add(mkey);
            continue;
        }
        if (lines.length >= ASK_OUTLINE_MAX_LINES) return null;
        const forms = row.level <= 3 ? shortFormsOf(row.name) : [];
        lines.push(lineFor(lines.length + 1, row.level, name, forms));
        rows.push({ mkey, name });
    }
    if (!outlineOk(lines)) return null;
    return { category, depth, lines, rows };
}

/** The outline sent with a message (contract 3); null when no depth fits. */
export function buildOutline(index: CtTreeIndex, category: string): AskOutlineSent | null {
    if (!index || !Array.isArray(index.order) || !index.order.length) return null;
    for (const depth of ASK_OUTLINE_DEPTHS) {
        const sent = build(index, category, depth);
        if (sent) return sent;
    }
    return null;
}

/** What is settled, by row name (contract 4.2 `known`). */
export function knownOf(spec: AskSpec): AskKnown {
    const names = (rows: AskRowRef[] | undefined) =>
        [...new Set((rows ?? []).map((r) => cleanName(r.name)).filter(Boolean))].slice(0, ASK_KNOWN_NAMES_MAX);
    const t = spec?.topics ?? null;
    const q = spec?.questions ?? null;
    let questions: AskKnown["questions"] = null;
    if (q?.kind === "all") questions = "all";
    else if (q?.kind === "number" && Number.isInteger(q.n) && q.n >= 1 && q.n <= ASK_FORM_COUNT_MAX) questions = q.n;
    let time: AskKnown["time"] = null;
    const tm = spec?.time ?? null;
    if (tm) {
        if (tm.kind === "none" || tm.kind === "suggested") time = { kind: tm.kind, value: null };
        else if (Number.isInteger(tm.value) && tm.value >= 1 && tm.value <= ASK_FORM_TIME_MAX) time = { kind: tm.kind, value: tm.value };
    }
    return {
        everything: !!t?.all,
        topics: t && !t.all ? names(t.rows) : [],
        except: t && t.all ? names(t.except) : [],
        questions,
        time,
        mode: spec?.mode ?? null,
        history: spec?.history ?? null,
        paper_type: spec?.paper_type ?? null,
        years: [...new Set((spec?.years ?? []).filter((y) => Number.isInteger(y) && y >= ASK_YEAR_MIN && y <= ASK_YEAR_MAX))].slice(0, ASK_YEARS_MAX),
        answer_type: spec?.answer_type ?? null,
    };
}

export type AskRequestInput = {
    today: string;
    exam: AskExamRef;
    exams: AskExamRef[];
    sent: AskOutlineSent;
    spec: AskSpec;
    asked: AskQuestionId | null;
    message: string;
};

const nameOk = (s: string) => typeof s === "string" && s.length >= 1 && [...s].length <= ASK_EXAM_NAME_MAX;

/** The POST body (contract 4.2), or null when the function would refuse it or it would pass 36 KB. */
export function buildRequest(input: AskRequestInput): AskRequest | null {
    const { today, exam, exams, sent, spec, asked, message } = input;
    if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(today ?? ""))) return null;
    if (!exam || !nameOk(exam.name) || !sent || !outlineOk(sent.lines)) return null;
    const msg = String(message ?? "");
    const cps = [...msg].length;
    if (cps < 1 || cps > ASK_MESSAGE_MAX || !msg.trim() || isPersonal(msg)) return null;
    const names = [exam.name];
    for (const e of exams ?? []) {
        if (names.length >= ASK_EXAMS_MAX) break;
        if (e && nameOk(e.name) && !names.includes(e.name)) names.push(e.name);
    }
    const body: AskRequest = { today, exam: exam.name, exams: names, outline: sent.lines, known: knownOf(spec), asked: asked ?? null, message: msg };
    if (utf8Bytes(JSON.stringify(body)) > ASK_BODY_MAX_BYTES) return null;
    return body;
}
