/**
 * jsonImportParser.ts — Pure forgiving parser for per-language JSON uploads.
 *
 * Inputs: a raw JSON file text + section context.
 * Output: a ParseReport that downstream UI renders for preview and that
 * ExamDetail.tsx's commitJson() uses to write rows.
 *
 * Zero Supabase, zero React. Mirrors scoringEngine.ts's style.
 *
 * Failure model: file-level problems abort the parse with `ok: false`.
 * Individual section / question problems never abort — they collect into
 * the report so the user can still import what's good.
 */
import { jsonrepair } from "jsonrepair";
import { collapseDoubledBackslashes, documentIsOverEscaped } from "@/lib/latexEscapes.js";
import { convertTypeInPlaceholders, readKey } from "@/lib/typeInQuestions.js";
import {
  MAX_PASSAGE_FIGURES,
  MAX_QUESTION_FIGURES,
  figureOptionText,
  isWholePageRegion,
  questionHasImageRegions,
  sameRegion,
} from "@/lib/importImages.js";
import { convertImportTables } from "@/lib/importTables.js";
import type { ScoringConfig } from "./scoringEngine";

export const SCHEMA_VERSION = "1.0";
export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

const SUPPORTED_ANSWER_TYPES = new Set(["single", "multi"]);
// Answered by typing. The extraction prompt never asks for these (it emits a
// placeholder, which convertTypeInPlaceholders turns into one), but a JSON
// that says "numeric" outright used to lose the whole question.
const TYPED_ANSWER_TYPES = new Set(["numeric", "text"]);
const VALID_MCQ_MODE = new Set(["partial", "all_or_nothing"]);
const VALID_MCQ_WRONG_PENALTY = new Set(["flat", "per_option"]);
const VALID_ROUNDING = new Set(["floor", "round", "ceil", "none"]);

// Sentinel option strings the extraction prompt instructs Gemini to use
// when emitting a PLACEHOLDER question (numeric/TITA/sequence-input etc.
// — formats v1 can't encode but whose q_no must still appear so PDF
// numbering aligns with the imported exam).
const PLACEHOLDER_OPTION_PRIMARY = "[Manual entry needed — unsupported type in v1]";
const PLACEHOLDER_OPTION_HINT_RE = /^\[See PDF Q\d+ for the actual answer\]$/i;

const START_DELIM = "<<<EXAM_JSON_START>>>";
const END_DELIM = "<<<EXAM_JSON_END>>>";

export type NormalisedQuestion = {
  q_no: number;
  /**
   * The number the SOURCE printed for this question, kept because q_no is
   * overwritten with the question's position below. The AI extraction keys its
   * needs_manual_review entries on the printed number, so the import summary
   * needs both to point a creator at the right row.
   */
  sourceQNo?: number;
  text: string;
  answer_type: "single" | "multi" | "numeric" | "text";
  options: string[];
  correct_answer: string | string[] | null;
  marks_config?: Partial<ScoringConfig>;
  /** The question's first own figure — kept for callers that predate imageRegions. */
  imageRegion?: NormalisedImageRegion;
  /** Every figure that belongs to this question alone, in reading order. */
  imageRegions?: NormalisedImageRegion[];
  /** Figures of the shared passage; cut as ONE picture and shown inside the passage. */
  passageImageRegions?: NormalisedImageRegion[];
  /** One slot per option, same length as `options`; null = that option has no picture. */
  optionImageRegions?: (NormalisedImageRegion | null)[];
  /** Live exams only: per-question countdown in seconds (5–600). Mock ignores it. */
  timeSeconds?: number;
};

export type NormalisedImageRegion = {
  page: number;
  // bbox in 0-1000 normalised space. If absent, treat as whole-page snip.
  bbox?: { xMin: number; yMin: number; xMax: number; yMax: number };
  // Set when the AI-provided bbox was invalid and we fell back to whole-page.
  invalidBboxFallback?: string;
};

export type NormalisedSection = {
  jsonName: string;
  matchedSectionId: string | null;
  accepted: NormalisedQuestion[];
  sectionMarksConfig?: Partial<ScoringConfig>;
  skipped: { index: number; reasons: string[] }[];
  warnings: string[];
  questionCountInJson: number;
};

export type FatalErrorCode =
  | "invalid_json"
  | "schema_version"
  | "language_mismatch"
  | "no_sections";

export type RepairCategory =
  | "unescaped_quotes"
  | "trailing_commas"
  | "comments_stripped"
  | "smart_quotes"
  | "single_quotes"
  | "python_literals"
  | "markdown_fences"
  | "prose_around_object"
  | "array_wrapper"
  | "data_wrapper"
  | "auto_repaired"
  | "mojibake_fixed"
  | "latex_escapes_fixed"
  | "latex_over_escaped_fixed";

export type ParseReport = {
  ok: boolean;
  fatalReason?: string;
  errorCode?: FatalErrorCode;
  language: string;
  isPrimary: boolean;
  examSectionNames: string[];
  perSection: NormalisedSection[];
  unmatchedSections: string[];
  examOnlySections: string[];
  globalWarnings: string[];
  marksConfig: { exam_default?: Partial<ScoringConfig> } | null;
  marksIgnoredReason?: string;
  extractionSummary: any | null;
  /**
   * Placeholder rows that became real type-in questions (see
   * lib/typeInQuestions.js): how many changed type, and how many of those
   * also got their answer from the key.
   */
  typeIn: { converted: number; answered: number };
  repairApplied: boolean;
  repairCategories: RepairCategory[];
  // Auto-snip plumbing (§12): top-level padding override + a derived flag
  // the dialog reads to decide whether a PDF file is required.
  imagePaddingPct: number;
  hasImageRegions: boolean;
};

export type ParseContext = {
  language: string;
  selectedLanguage: string;
  isPrimary: boolean;
  supportedLanguages: string[];
  examSectionsForLanguage: { id: string; name: string; sort_order?: number }[];
};

// ─── Public API ─────────────────────────────────────────────────────────

export function parseExamJson(rawText: string, ctx: ParseContext): ParseReport {
  const examSectionNames = [...ctx.examSectionsForLanguage]
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .map((s) => s.name);

  const baseReport: ParseReport = {
    ok: false,
    language: ctx.language,
    isPrimary: ctx.isPrimary,
    examSectionNames,
    perSection: [],
    unmatchedSections: [],
    examOnlySections: [],
    globalWarnings: [],
    marksConfig: null,
    extractionSummary: null,
    typeIn: { converted: 0, answered: 0 },
    repairApplied: false,
    repairCategories: [],
    imagePaddingPct: 5,
    hasImageRegions: false,
  };

  // [1] Pre-clean — always applied, deterministic, cheap.
  const preCleanResult = preClean(rawText);
  const cleaned = preCleanResult.text;
  const preCleanCategories = preCleanResult.categories;

  // [2] Strict JSON.parse first.
  let json: any;
  let repairApplied = false;
  const repairCategoriesSet = new Set<RepairCategory>(preCleanCategories);

  try {
    json = JSON.parse(cleaned);
  } catch (firstErr: any) {
    // [3] Auto-repair fallback.
    let repaired: string;
    try {
      repaired = jsonrepair(cleaned);
    } catch {
      // jsonrepair itself gave up — surface the original error with context.
      return {
        ...baseReport,
        repairCategories: Array.from(repairCategoriesSet),
        errorCode: "invalid_json",
        fatalReason: enhancedJsonError(firstErr, cleaned),
      };
    }

    try {
      json = JSON.parse(repaired);
    } catch (secondErr: any) {
      // Shouldn't usually happen — jsonrepair returned something but it
      // still doesn't parse. Surface a line-context error against the repair.
      return {
        ...baseReport,
        repairCategories: Array.from(repairCategoriesSet),
        errorCode: "invalid_json",
        fatalReason: enhancedJsonError(secondErr, repaired),
      };
    }

    repairApplied = true;
    for (const cat of detectRepairCategories(cleaned)) repairCategoriesSet.add(cat);
    if (repairCategoriesSet.size === preCleanCategories.length) {
      // jsonrepair fixed something but our heuristics didn't catch what.
      repairCategoriesSet.add("auto_repaired");
    }
  }

  // [4] Top-level normaliser — unwrap [{...}] or { data: {...} } shapes.
  if (Array.isArray(json) && json.length === 1 && json[0] && typeof json[0] === "object") {
    json = json[0];
    repairCategoriesSet.add("array_wrapper");
    repairApplied = true;
  }
  if (
    json &&
    typeof json === "object" &&
    !Array.isArray(json) &&
    json.schema_version === undefined &&
    json.data &&
    typeof json.data === "object" &&
    !Array.isArray(json.data) &&
    json.data.schema_version !== undefined
  ) {
    json = json.data;
    repairCategoriesSet.add("data_wrapper");
    repairApplied = true;
  }

  if (!json || typeof json !== "object" || Array.isArray(json)) {
    return {
      ...baseReport,
      repairApplied,
      repairCategories: Array.from(repairCategoriesSet),
      errorCode: "invalid_json",
      fatalReason: "Top-level JSON must be an object.",
    };
  }

  // [4b] Undo one level too many of backslash escaping, document-wide.
  //      Runs on the PARSED values, not the source text, because that is
  //      where the evidence is: a paper the model double-escaped has every
  //      command spelled `\\frac`, and none spelled `\frac`.
  if (normaliseOverEscapedLatex(json)) {
    repairCategoriesSet.add("latex_over_escaped_fixed");
    repairApplied = true;
  }

  // Update baseReport so subsequent returns inherit repair info.
  baseReport.repairApplied = repairApplied;
  baseReport.repairCategories = Array.from(repairCategoriesSet);

  // [2] Envelope checks
  if (json.schema_version !== SCHEMA_VERSION) {
    const v = json.schema_version ?? "(missing)";
    return {
      ...baseReport,
      errorCode: "schema_version",
      fatalReason: `Unsupported schema_version "${v}" — this builder supports "${SCHEMA_VERSION}".`,
    };
  }

  if (typeof json.language !== "string") {
    return {
      ...baseReport,
      errorCode: "language_mismatch",
      fatalReason: 'Missing "language" field.',
    };
  }

  if (!ctx.supportedLanguages.includes(json.language)) {
    return {
      ...baseReport,
      errorCode: "language_mismatch",
      fatalReason: `Language "${json.language}" is not supported by this exam.`,
    };
  }

  if (json.language !== ctx.selectedLanguage) {
    return {
      ...baseReport,
      errorCode: "language_mismatch",
      fatalReason: `JSON is for "${json.language}" but you picked the "${ctx.selectedLanguage}" language.`,
    };
  }

  if (!Array.isArray(json.sections) || json.sections.length === 0) {
    return {
      ...baseReport,
      errorCode: "no_sections",
      fatalReason: 'JSON has no "sections" — nothing to import.',
    };
  }

  const globalWarnings: string[] = [];
  baseReport.extractionSummary = json._extraction_summary ?? null;

  // [3a] Top-level image_padding_pct (clamped 0..25; default 5)
  if (json.image_padding_pct !== undefined) {
    const n = Number(json.image_padding_pct);
    if (!Number.isFinite(n)) {
      globalWarnings.push("image_padding_pct is not a finite number — using default 5.");
    } else if (n < 0 || n > 25) {
      const clamped = Math.max(0, Math.min(25, n));
      globalWarnings.push(`image_padding_pct ${n} out of range — clamped to ${clamped}.`);
      baseReport.imagePaddingPct = clamped;
    } else {
      baseReport.imagePaddingPct = n;
    }
  }

  // [3] Top-level marks_config (primary only)
  let marksConfig: ParseReport["marksConfig"] = null;
  let marksIgnoredReason: string | undefined;
  if (json.marks_config !== undefined) {
    if (!ctx.isPrimary) {
      marksIgnoredReason = "marks ignored on secondary language";
      globalWarnings.push("Marks config in this JSON is ignored — marks are managed on the primary language.");
    } else if (json.marks_config && typeof json.marks_config === "object") {
      const examDefault = normaliseMarksConfig(json.marks_config.exam_default, globalWarnings, "marks_config.exam_default");
      if (examDefault) marksConfig = { exam_default: examDefault };
    }
  }

  // [4] Per-section loop
  const perSection: NormalisedSection[] = [];
  const unmatchedSections: string[] = [];
  const seenSectionNames = new Set<string>();
  // Where each accepted question sat in its section's JSON array — the number
  // validateQuestion's warnings use ("question #7 …").
  const jsonIndexOf = new Map<NormalisedQuestion, number>();

  for (let k = 0; k < json.sections.length; k++) {
    const rawSec = json.sections[k];
    if (!rawSec || typeof rawSec !== "object" || Array.isArray(rawSec)) {
      globalWarnings.push(`Section #${k + 1} skipped — not an object.`);
      continue;
    }
    const jsonName = typeof rawSec.name === "string" ? rawSec.name.trim() : "";
    if (!jsonName) {
      globalWarnings.push(`Section #${k + 1} skipped — missing or empty "name".`);
      continue;
    }
    if (seenSectionNames.has(jsonName)) {
      globalWarnings.push(`Section "${jsonName}" appears twice in JSON — second occurrence skipped.`);
      continue;
    }
    seenSectionNames.add(jsonName);

    const match = ctx.examSectionsForLanguage.find((s) => s.name === jsonName);
    const questionCountInJson = Array.isArray(rawSec.questions) ? rawSec.questions.length : 0;

    if (!match) {
      unmatchedSections.push(jsonName);
      perSection.push({
        jsonName,
        matchedSectionId: null,
        accepted: [],
        skipped: [],
        warnings: [],
        questionCountInJson,
      });
      continue;
    }

    const sec: NormalisedSection = {
      jsonName,
      matchedSectionId: match.id,
      accepted: [],
      skipped: [],
      warnings: [],
      questionCountInJson,
    };

    // Section-level marks_config (primary only)
    if (rawSec.marks_config !== undefined) {
      if (!ctx.isPrimary) {
        // already noted at global level
      } else {
        const cfg = normaliseMarksConfig(rawSec.marks_config, sec.warnings, `section "${jsonName}".marks_config`);
        if (cfg) sec.sectionMarksConfig = cfg;
      }
    }

    if (!Array.isArray(rawSec.questions)) {
      sec.warnings.push("No questions array — nothing to import for this section.");
      perSection.push(sec);
      continue;
    }

    // [5] Per-question loop (isolated try/catch). Never blocks the batch.
    for (let i = 0; i < rawSec.questions.length; i++) {
      let result: QResult;
      try {
        result = validateQuestion(rawSec.questions[i], i, ctx.isPrimary);
      } catch (err: any) {
        sec.skipped.push({ index: i, reasons: [`unexpected error: ${err?.message ?? String(err)}`] });
        continue;
      }
      if (!result.ok) {
        // result is { ok: false; reasons: string[] }
        const reasonsArr: string[] = (result as { ok: false; reasons: string[] }).reasons;
        sec.skipped.push({ index: i, reasons: reasonsArr });
        continue;
      }
      sec.accepted.push(result.value);
      jsonIndexOf.set(result.value, i);
      if (result.warnings.length > 0) sec.warnings.push(...result.warnings);
    }

    // [6] Cross-question checks — renumber by position; warn on duplicates / dupe text
    const seenQNos = new Set<number>();
    let renumbered = false;
    for (let i = 0; i < sec.accepted.length; i++) {
      const q = sec.accepted[i];
      if (seenQNos.has(q.q_no)) {
        renumbered = true;
        break;
      }
      seenQNos.add(q.q_no);
    }
    if (renumbered) {
      sec.warnings.push("Duplicate q_no in JSON — renumbered by position.");
    }
    // Always renumber by position so downstream commit doesn't have to think.
    // sourceQNo keeps the printed number so the summary can still say which
    // question in the PDF a warning refers to.
    sec.accepted.forEach((q, idx) => {
      q.q_no = idx + 1;
    });

    // Duplicate text within section
    const textCounts = new Map<string, number[]>();
    sec.accepted.forEach((q, idx) => {
      const key = q.text.trim().toLowerCase();
      if (!key) return;
      const arr = textCounts.get(key) ?? [];
      arr.push(idx + 1);
      textCounts.set(key, arr);
    });
    for (const [, idxs] of textCounts) {
      if (idxs.length > 1) {
        sec.warnings.push(`Q${idxs.join(", Q")} have identical text — consider deduping in editor.`);
      }
    }

    perSection.push(sec);
  }

  // [6b] Placeholders the reply says enough about become the questions the
  //      paper printed: a number to type, a blank to fill, true/false. Runs
  //      after the renumbering, because its lines name a question by the
  //      number the editor will show.
  const typeIn = convertTypeInPlaceholders({
    sections: perSection
      .filter((s) => s.matchedSectionId)
      .map((s) => ({ name: s.jsonName, questions: s.accepted })),
    summary: json._extraction_summary ?? null,
    language: ctx.language,
    isPrimary: ctx.isPrimary,
    jsonSectionCount: json.sections.length,
  });
  for (const done of typeIn.sections) {
    if (done.changed.length === 0) continue;
    const sec = perSection.find((s) => s.matchedSectionId && s.jsonName === done.name);
    if (!sec) continue;
    // The "is a PLACEHOLDER — fill real options" warning is no longer true of
    // a question that was converted.
    for (const { question } of done.changed) {
      const at = sec.warnings.indexOf(placeholderWarning(jsonIndexOf.get(question) ?? -1));
      if (at !== -1) sec.warnings.splice(at, 1);
      // Its options were replaced, so slots that lined up with the old ones
      // would now point at the wrong option — or at none.
      delete (question as NormalisedQuestion).optionImageRegions;
    }
    sec.warnings.push(...done.warnings);
  }

  // [7] examOnlySections (exam has them, JSON doesn't)
  const examOnlySections: string[] = [];
  const jsonNamesSet = new Set(json.sections.map((s: any) => (typeof s?.name === "string" ? s.name.trim() : "")));
  for (const examName of examSectionNames) {
    if (!jsonNamesSet.has(examName)) examOnlySections.push(examName);
  }

  return {
    ok: true,
    language: ctx.language,
    isPrimary: ctx.isPrimary,
    examSectionNames,
    perSection,
    unmatchedSections,
    examOnlySections,
    globalWarnings,
    marksConfig,
    marksIgnoredReason,
    extractionSummary: typeIn.summary,
    typeIn: { converted: typeIn.converted, answered: typeIn.answered },
    repairApplied: baseReport.repairApplied,
    repairCategories: baseReport.repairCategories,
    imagePaddingPct: baseReport.imagePaddingPct,
    hasImageRegions: perSection.some((s) => s.accepted.some((q) => questionHasImageRegions(q))),
  };
}

// ─── Rename-prompt generator (for the section-name mismatch fix flow) ────

export function buildRenamePrompt(
  examSectionNames: string[],
  jsonSectionNames: string[]
): string {
  const examList = examSectionNames.length
    ? examSectionNames.map((n, i) => `  ${i + 1}. "${n}"`).join("\n")
    : "  (no sections)";
  const jsonList = jsonSectionNames.length
    ? jsonSectionNames.map((n, i) => `  ${i + 1}. "${n}"`).join("\n")
    : "  (no sections)";

  return `Task: Rename section names in this exam JSON.

My exam has these section names (in order):
${examList}

The JSON currently has these section names:
${jsonList}

Please:
  • Pair them by order and update each section's \`name\` field to match my exam's names.
  • Do NOT modify questions, options, correct_answer, marks_config, q_no, or any other content.
  • Preserve the JSON structure exactly.
  • If the JSON has MORE sections than my exam, ask me which extras to drop — don't guess.
  • If the JSON has FEWER sections than my exam, leave the missing ones unmapped and tell me.
  • Output the corrected JSON between the literal delimiters:
      ${START_DELIM}
      ${END_DELIM}
    No prose outside the delimiters.

Paste the JSON below this prompt.`;
}

// ─── Internals ──────────────────────────────────────────────────────────

function stripDelimiters(text: string): string {
  const startIdx = text.indexOf(START_DELIM);
  const endIdx = text.indexOf(END_DELIM);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    return text.slice(startIdx + START_DELIM.length, endIdx).trim();
  }
  return text.trim();
}

// ─── Pre-clean: deterministic, cheap, always-applied transforms ─────────

function preClean(raw: string): { text: string; categories: RepairCategory[] } {
  const categories: RepairCategory[] = [];
  let s = raw;

  // 1. Strip BOM.
  if (s.charCodeAt(0) === 0xfeff) {
    s = s.slice(1);
  }

  // 2. Auto-fix CP1252→UTF-8 mojibake (e.g. "LozÃ¨re" → "Lozère",
  //    "â" → "—", "Â°" → "°"). The file was saved as Windows-1252
  //    when it should have been UTF-8 — common when users save the
  //    AI's reply through Notepad's default ANSI encoding.
  //
  //    Strategy: match only candidate mojibake byte-sequences (chars
  //    in the U+0080-U+00FF range that, taken as Latin-1 bytes, form
  //    valid UTF-8 multi-byte sequences) and re-decode each as UTF-8.
  //    Leaves Devanagari, Greek, math symbols and other legitimate
  //    Unicode content untouched.
  s = autoFixMojibake(s, categories);

  // 3. Strip our own EXAM_JSON_START/END delimiters.
  s = stripDelimiters(s);

  // 4. Strip markdown code fences (```json ... ``` or ``` ... ```).
  const fenceRe = /^\s*```(?:[a-zA-Z]+)?\s*\n([\s\S]*?)\n?```\s*$/;
  const fenceMatch = s.match(fenceRe);
  if (fenceMatch) {
    s = fenceMatch[1].trim();
    categories.push("markdown_fences");
  }

  // 5. Trim explanatory prose around the JSON object: take the first `{`
  //    and the matching last `}`. Cheap heuristic — doesn't track braces
  //    inside strings, but for LLM prose the last `}` is virtually always
  //    the document's close brace.
  const firstBrace = s.indexOf("{");
  const lastBrace = s.lastIndexOf("}");
  if (firstBrace > 0 && lastBrace > firstBrace) {
    s = s.slice(firstBrace, lastBrace + 1);
    categories.push("prose_around_object");
  } else if (firstBrace === 0 && lastBrace > 0 && lastBrace < s.length - 1) {
    s = s.slice(0, lastBrace + 1);
    categories.push("prose_around_object");
  }

  // 6. Auto-fix under-escaped LaTeX backslashes inside string values.
  //    The AI commonly emits `"$\sqrt{7}$"` when it should have emitted
  //    `"$\\sqrt{7}$"`. JSON-spec valid backslash escapes are only
  //    \\ \" \/ \b \f \n \r \t \uXXXX — anything else is either a
  //    parse error (\s, \l, \a) or a silently-wrong char (\f = form-
  //    feed, not \frac). We double the backslash for any \X where X
  //    is a letter NOT in {n, r, t, u} — preserving the truly common
  //    valid JSON escapes (newline, tab, etc.) while fixing the
  //    overwhelmingly common LaTeX-corruption case.
  s = autoFixLatexEscapes(s, categories);

  return { text: s.trim(), categories };
}

// ─── Mojibake auto-fix ────────────────────────────────────────────────

function autoFixMojibake(input: string, categories: RepairCategory[]): string {
  // Mojibake markers: when UTF-8 bytes (C2-xx, C3-xx, E2-80-xx) get
  // misread as Windows-1252, they show up as these 2- or 3-char
  // sequences in the Unicode string.
  const MOJIBAKE_RE =
    /(?:Ã[-¿]|Â[-¿]|â[-¿])/g;
  if (!MOJIBAKE_RE.test(input)) return input;
  MOJIBAKE_RE.lastIndex = 0;

  let fixed = false;
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder("utf-8", { fatal: false });
  } catch {
    return input;
  }
  const out = input.replace(MOJIBAKE_RE, (match) => {
    const bytes = Uint8Array.from(match, (c) => c.charCodeAt(0));
    const decoded = decoder.decode(bytes);
    if (decoded && decoded !== match && !decoded.includes("�")) {
      fixed = true;
      return decoded;
    }
    return match;
  });
  if (fixed) categories.push("mojibake_fixed");
  return out;
}

// ─── LaTeX-escape auto-fix ────────────────────────────────────────────

function autoFixLatexEscapes(input: string, categories: RepairCategory[]): string {
  // Only operate inside "..." string contexts so we don't touch the JSON
  // structure itself (which has no bare backslashes anyway).
  let fixed = false;
  const out = input.replace(/"((?:[^"\\]|\\.)*)"/g, (_full, inner: string) => {
    let touched = false;
    const repaired = inner.replace(/(?<!\\)\\([a-zA-Z])/g, (m: string, ch: string) => {
      // Preserve common legitimate JSON escapes: \n \r \t and \uXXXX.
      // Everything else (\s, \a, \c, \d, \e, \f, \g, ... \z and capitals)
      // is almost certainly an un-doubled LaTeX command in our domain.
      if (ch === "n" || ch === "r" || ch === "t" || ch === "u") return m;
      touched = true;
      return "\\\\" + ch;
    });
    if (touched) fixed = true;
    return '"' + repaired + '"';
  });
  if (fixed) categories.push("latex_escapes_fixed");
  return out;
}

// ─── Over-escaped LaTeX (one backslash too many) ──────────────────────

/**
 * autoFixLatexEscapes above repairs text with too FEW backslashes. This is the
 * opposite failure, and it is the one that reaches readers: the model applies
 * the JSON doubling rule to LaTeX it had already doubled, so `\frac` is typed
 * `"\\\\frac"` and parses to `\\frac` — a LaTeX row break followed by the bare
 * letters f, r, a, c.
 *
 * Half of that damage is silent. `$\\int_0^k h(x)dx$` does not fail to render;
 * it renders as a line break and three italic letters, with no integral sign,
 * so nothing downstream can flag it. The only reliable place to catch it is
 * here, where the whole document is in hand and the ratio gives it away.
 *
 * Mutates `json` in place and reports whether anything changed.
 */
function normaliseOverEscapedLatex(json: any): boolean {
  const found: { holder: any; key: string; text: string }[] = [];
  const seen = new Set<any>();

  const walk = (node: any): void => {
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    for (const key of Object.keys(node)) {
      const v = node[key];
      if (typeof v === "string") {
        if (v.includes("\\")) found.push({ holder: node, key, text: v });
      } else if (v && typeof v === "object") {
        walk(v);
      }
    }
  };
  walk(json);

  if (!found.length) return false;
  // One `\\begin` proves nothing — it could be a row separator that happens to
  // precede a letter. Judge the paper as a whole instead.
  if (!documentIsOverEscaped(found.map((f) => f.text).join("\n"))) return false;
  for (const f of found) f.holder[f.key] = collapseDoubledBackslashes(f.text);
  return true;
}

// ─── Categorise what kinds of repairs the input needed ───────────────────

function detectRepairCategories(input: string): RepairCategory[] {
  const out: RepairCategory[] = [];

  // Trailing commas: `,` immediately before `]` or `}` (allowing whitespace).
  if (/,\s*[\]\}]/.test(input)) {
    out.push("trailing_commas");
  }

  // Line or block comments.
  if (/(^|\n)\s*\/\//.test(input) || /\/\*[\s\S]*?\*\//.test(input)) {
    out.push("comments_stripped");
  }

  // Smart / curly quotes.
  if (/[‘’“”]/.test(input)) {
    out.push("smart_quotes");
  }

  // Python literals as bare identifiers (not inside strings — rough check).
  if (/(?<![\"\w])(True|False|None)(?![\"\w])/.test(input)) {
    out.push("python_literals");
  }

  // Single-quoted property values: `: 'something'` after a key.
  if (/:\s*'[^']*'/.test(input)) {
    out.push("single_quotes");
  }

  // Unescaped quotes inside a string value: heuristic — find a `"..."`
  // closing quote that is immediately followed by a word character (i.e. the
  // string continues with text after what looks like a closing quote).
  // Tolerant of false positives; categorisation is informational, not
  // authoritative.
  if (/"[^"\n]*"\s*[A-Za-z]/.test(input)) {
    out.push("unescaped_quotes");
  }

  return out;
}

// ─── Enhanced error: line + column + caret + likely cause ───────────────

function enhancedJsonError(err: Error, text: string): string {
  const baseMsg = err.message || "invalid JSON";

  // Try multiple formats — V8/Spidermonkey/JSC all differ.
  const lineColMatch = baseMsg.match(/line\s+(\d+)\s+column\s+(\d+)/i);
  const posMatch = baseMsg.match(/position\s+(\d+)/i);

  let line: number | null = null;
  let col: number | null = null;

  if (lineColMatch) {
    line = parseInt(lineColMatch[1], 10);
    col = parseInt(lineColMatch[2], 10);
  } else if (posMatch) {
    const pos = parseInt(posMatch[1], 10);
    const upTo = text.slice(0, pos);
    line = upTo.split("\n").length;
    const lastNl = upTo.lastIndexOf("\n");
    col = lastNl === -1 ? pos + 1 : pos - lastNl;
  }

  if (line === null || col === null) {
    return `Couldn't parse JSON: ${baseMsg}`;
  }

  const lines = text.split("\n");
  const start = Math.max(0, line - 3);
  const end = Math.min(lines.length, line + 2);

  const ctx: string[] = [];
  for (let i = start; i < end; i++) {
    const ln = i + 1;
    const prefix = `  ${String(ln).padStart(4, " ")} | `;
    ctx.push(prefix + lines[i]);
    if (ln === line) {
      const caretIndent = " ".repeat(prefix.length + Math.max(0, col - 1));
      ctx.push(caretIndent + "^");
    }
  }

  // Hazard a guess at the cause based on the error message.
  let hint = "";
  if (/Expected ',' or '[\}\]]'/.test(baseMsg)) {
    hint = "\nLikely cause: an unescaped double-quote inside a string value, or a missing comma between properties.";
  } else if (/Unexpected token/.test(baseMsg)) {
    hint = "\nLikely cause: a stray character — check for unescaped quotes, smart quotes, or extra text.";
  } else if (/Unexpected end of/.test(baseMsg)) {
    hint = "\nLikely cause: the JSON is truncated — the AI's reply may have been cut off mid-sentence.";
  }

  return `${baseMsg}\n\n${ctx.join("\n")}${hint}`;
}

type QResult =
  | { ok: true; value: NormalisedQuestion; warnings: string[] }
  | { ok: false; reasons: string[] };

/** `index` is the question's place in its section's JSON array. */
function placeholderWarning(index: number): string {
  return `question #${index + 1} is a PLACEHOLDER (unsupported type — fill real options in the editor before publishing).`;
}

function validateQuestion(raw: any, index: number, isPrimary: boolean): QResult {
  const reasons: string[] = [];
  const warnings: string[] = [];

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, reasons: ["question is not an object"] };
  }

  // answer_type
  let answer_type: NormalisedQuestion["answer_type"] | null = null;
  if (raw.answer_type !== undefined) {
    if (
      typeof raw.answer_type !== "string" ||
      !(SUPPORTED_ANSWER_TYPES.has(raw.answer_type) || TYPED_ANSWER_TYPES.has(raw.answer_type))
    ) {
      reasons.push(`unsupported answer_type "${raw.answer_type}" (only "single", "multi", "numeric" or "text")`);
    } else {
      answer_type = raw.answer_type as NormalisedQuestion["answer_type"];
    }
  } else if (isPrimary) {
    reasons.push('missing "answer_type"');
  }
  // A question answered by typing has no options: the exam screen draws
  // options whenever a row has any, so none are stored for it.
  const typed = answer_type === "numeric" || answer_type === "text";

  // text
  const text = typeof raw.text === "string" ? raw.text : "";
  const strippedText = text.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
  if (isPrimary && strippedText === "") {
    reasons.push("missing question text");
  }

  // options
  let optionsOut: string[] = [];
  let optionRegionsOut: (NormalisedImageRegion | null)[] | undefined;
  if (typed) {
    if (Array.isArray(raw.options) && raw.options.some((o: unknown) => o !== null && o !== undefined && String(o).trim() !== "")) {
      warnings.push(`question #${index + 1} is a ${answer_type} question — its options were dropped (it is answered by typing).`);
    }
  } else if (raw.options !== undefined) {
    if (!Array.isArray(raw.options)) {
      reasons.push("options must be an array of strings");
    } else {
      // option_image_regions — one slot per option, for options that ARE
      // pictures. Read against the RAW options so the slots still line up
      // after blank options are stripped below.
      const rawOptionRegions = readOptionRegions(
        raw.option_image_regions ?? raw.option_image_region,
        raw.options.length,
        index,
        warnings
      );
      // A question that lists option_image_regions is a picture-option
      // question. A blank option there is a picture whose region was missing
      // or unusable, NOT an empty option to strip: stripping moves every
      // later option up while correct_answer keeps its old index, and the
      // stored answer would point at the wrong option.
      const declaredRegions = raw.option_image_regions ?? raw.option_image_region;
      const pictureOptions = Array.isArray(declaredRegions) && declaredRegions.length > 0;
      const trimmed: string[] = [];
      const keptRegions: (NormalisedImageRegion | null)[] = [];
      let nullSlot = false;
      raw.options.forEach((o: unknown, at: number) => {
        const region = rawOptionRegions?.[at] ?? null;
        const s = o === null || o === undefined ? "" : String(o).trim();
        if (s === "" && !region && !pictureOptions) {
          if (o === null || o === undefined) nullSlot = true;
          return;
        }
        if (s === "" && !region) {
          warnings.push(
            `question #${index + 1} option ${at + 1} has no text and no usable picture — kept as "${figureOptionText(trimmed.length + 1)}" so the answer still points at the right option.`
          );
        }
        // An option that is only a picture keeps its slot — dropping it would
        // move every later index, and the correct answer with it. It waits
        // under a stand-in that the commit blanks once the picture is attached.
        trimmed.push(s !== "" ? s : figureOptionText(trimmed.length + 1));
        keptRegions.push(region);
      });
      if (nullSlot) {
        warnings.push("options contained null/undefined slots — stripped");
      }
      optionsOut = trimmed;
      if (keptRegions.some(Boolean)) optionRegionsOut = keptRegions;
      if (isPrimary && optionsOut.length < 2) {
        reasons.push(`need at least 2 non-empty options (got ${optionsOut.length})`);
      }

      // Placeholder detection — the extraction prompt asks Gemini to emit
      // numeric/TITA/sequence-input/etc. questions as placeholder MCQs with
      // these two sentinel options, so q_no slots align with the source PDF.
      // We accept the question (it parses fine) but surface a warning so the
      // creator knows to fill in real options before publishing.
      const hasPrimarySentinel = optionsOut.some(
        (o) => o === PLACEHOLDER_OPTION_PRIMARY
      );
      const hasHintSentinel = optionsOut.some((o) =>
        PLACEHOLDER_OPTION_HINT_RE.test(o)
      );
      if (hasPrimarySentinel && hasHintSentinel) {
        warnings.push(placeholderWarning(index));
      }
    }
  } else if (isPrimary) {
    reasons.push("missing options");
  }

  // correct_answer — primary only; secondary always ignored
  let correct_answer: string | string[] | null = null;
  if (isPrimary && raw.correct_answer !== undefined && raw.correct_answer !== null) {
    const at = answer_type;
    const ca = raw.correct_answer;
    if (at === "single") {
      // single → string or number, or array of length 1
      let value: string | null = null;
      if (typeof ca === "string" || typeof ca === "number") {
        value = String(ca);
      } else if (Array.isArray(ca)) {
        if (ca.length > 1) {
          reasons.push("single-answer question has multiple correct answers");
        } else if (ca.length === 1) {
          value = String(ca[0]);
        }
      } else {
        reasons.push("correct_answer must be a string, number, or array");
      }
      if (value !== null && value.trim() === "") {
        // Number("") is 0, so a blank answer would silently mark the FIRST
        // option correct. A blank means "not marked" — same as null.
        value = null;
        warnings.push("correct_answer was blank — treated as not marked.");
      }
      if (value !== null) {
        const idx = Number(value);
        if (!Number.isInteger(idx) || idx < 0 || idx >= optionsOut.length) {
          reasons.push(`correct_answer index "${value}" out of range (0 - ${optionsOut.length - 1})`);
        } else {
          correct_answer = String(idx);
        }
      }
    } else if (at === "multi") {
      if (!Array.isArray(ca)) {
        reasons.push('correct_answer for "multi" must be an array of indices');
      } else if (ca.length === 0) {
        // empty array → leave null (creator finishes later)
      } else {
        const out: string[] = [];
        let bad = false;
        for (const item of ca) {
          if (typeof item !== "string" && typeof item !== "number") {
            reasons.push("correct_answer entries must be strings or numbers");
            bad = true;
            break;
          }
          if (typeof item === "string" && item.trim() === "") {
            // Number("") is 0 — a blank entry would silently add option A.
            warnings.push("correct_answer contained a blank entry — dropped.");
            continue;
          }
          const idx = Number(item);
          if (!Number.isInteger(idx) || idx < 0 || idx >= optionsOut.length) {
            reasons.push(`correct_answer index "${item}" out of range (0 - ${optionsOut.length - 1})`);
            bad = true;
            break;
          }
          out.push(String(idx));
        }
        if (!bad) {
          const deduped = Array.from(new Set(out));
          // All entries blank → nothing was marked, not "option A".
          correct_answer = deduped.length > 0 ? deduped : null;
        }
      }
    } else if (typed) {
      // One value, stored as a candidate would type it. Anything else is left
      // unmarked rather than losing the question.
      const one = Array.isArray(ca) ? (ca.length === 1 ? ca[0] : undefined) : ca;
      const key = typeof one === "string" || typeof one === "number" ? readKey(one) : null;
      if (key && key.state === "number") {
        correct_answer = key.value;
      } else if (key && at === "text" && (key.state === "word" || key.state === "fraction")) {
        correct_answer = key.value;
      } else if (!key || key.state !== "none") {
        warnings.push(
          `question #${index + 1}: correct_answer is not one ${at === "numeric" ? "plain number" : "exact answer"} — left unmarked; type it in the editor.`
        );
      }
    }
  } else if (!isPrimary && raw.correct_answer !== undefined) {
    warnings.push("correct_answer ignored on secondary language — primary is authoritative.");
  }

  // marks_config — primary only
  let marks_config: Partial<ScoringConfig> | undefined;
  if (isPrimary && raw.marks_config !== undefined) {
    const cfg = normaliseMarksConfig(raw.marks_config, warnings, `question #${index + 1}.marks_config`);
    if (cfg) marks_config = cfg;
  }

  // image_url / image_urls — silently ignored in v1
  if (raw.image_url || (Array.isArray(raw.image_urls) && raw.image_urls.length > 0)) {
    warnings.push(`question #${index + 1} has image_url — images aren't imported in v1; add manually after upload.`);
  }

  // image_region / image_regions — optional. AI-emitted coordinates the
  // auto-snipper uses for the figures that belong to THIS question. One figure
  // is "image_region": {…}; two or more are "image_regions": [{…}, {…}]. Both
  // spellings are read as a list, so a reply that mixes them loses nothing.
  // A malformed bbox falls back to a whole-page snip with a warning rather than
  // dropping the region — the creator still gets *something* useful.
  let ownRegions: NormalisedImageRegion[] = dedupeRegions([
    ...readRegionList(raw.image_region, `question #${index + 1} image_region`, warnings),
    ...readRegionList(raw.image_regions, `question #${index + 1} image_regions`, warnings),
  ]);

  // passage_image_region / passage_image_regions — the figures of the SHARED
  // passage. They are cut as one picture and shown inside the passage.
  let passageRegions: NormalisedImageRegion[] = dedupeRegions([
    ...readRegionList(raw.passage_image_region, `question #${index + 1} passage_image_region`, warnings),
    ...readRegionList(raw.passage_image_regions, `question #${index + 1} passage_image_regions`, warnings),
  ]);

  // passage — optional. If present, wraps `text` using the same HTML contract
  // the manual-add flow uses (see ExamDetail.tsx:1098-1100), so the existing
  // simulator/review renderers pick it up with no changes.
  let passageText: string | null = null;
  if (raw.passage !== undefined && raw.passage !== null && raw.passage !== "") {
    if (typeof raw.passage !== "string") {
      warnings.push(`question #${index + 1} has non-string passage — ignored.`);
    } else {
      let p = raw.passage;
      // Strip <div> and <script> tags (keep their inner content so we don't
      // lose passage text); they would conflict with the wrapper divs or be
      // a security risk respectively.
      const hadBlocked = /<\s*(div|script)\b/i.test(p);
      p = p
        .replace(/<\s*script\b[\s\S]*?<\s*\/\s*script\s*>/gi, "") // script + content
        .replace(/<\s*\/?\s*div\b[^>]*>/gi, ""); // div tags (keep inner)
      if (hadBlocked) {
        warnings.push(`question #${index + 1} passage contained <div> or <script> tags — stripped.`);
      }
      passageText = p;
    }
  }

  // A passage figure needs a passage to sit in. Without one it is simply this
  // question's figure, shown first — the picture is never lost.
  if (passageRegions.length > 0 && !(passageText && passageText.length > 0)) {
    ownRegions = dedupeRegions([...passageRegions, ...ownRegions]);
    passageRegions = [];
  }
  // The same rectangle named for the passage AND for the question would show
  // the figure twice; the passage keeps it.
  if (passageRegions.length > 0) {
    ownRegions = ownRegions.filter((r) => !passageRegions.some((p) => sameRegion(p, r)));
  }
  if (ownRegions.length > MAX_QUESTION_FIGURES) {
    warnings.push(
      `question #${index + 1} names ${ownRegions.length} figures — only the first ${MAX_QUESTION_FIGURES} are cut; add the rest in the editor.`
    );
    ownRegions = ownRegions.slice(0, MAX_QUESTION_FIGURES);
  }
  if (passageRegions.length > MAX_PASSAGE_FIGURES) {
    warnings.push(
      `question #${index + 1} names ${passageRegions.length} passage figures — only the first ${MAX_PASSAGE_FIGURES} are cut; add the rest in the editor.`
    );
    passageRegions = passageRegions.slice(0, MAX_PASSAGE_FIGURES);
  }

  if (reasons.length > 0) {
    return { ok: false, reasons };
  }

  // For secondary, fall back to defaults if needed (they'll get overwritten at commit
  // by primary's authoritative values for answer_type / correct_answer)
  const finalAnswerType: NormalisedQuestion["answer_type"] = answer_type ?? "single";

  // q_no: take from JSON if positive integer, else position; the parser renumbers
  // post-loop anyway, but a stable initial value avoids surprise downstream.
  const rawQNo = Number(raw.q_no);
  const q_no = Number.isInteger(rawQNo) && rawQNo > 0 ? rawQNo : index + 1;

  // Optional per-question timer for live exams; clamped to the editor's 5–600s
  // range. Mock exams ignore this field entirely.
  let timeSeconds: number | undefined;
  const rawTime = raw.time_seconds ?? raw.timeSeconds;
  if (rawTime !== undefined) {
    const t = Number(rawTime);
    if (!Number.isFinite(t) || t <= 0) {
      warnings.push(`question #${index + 1}: time_seconds "${rawTime}" is not a positive number — ignored.`);
    } else {
      timeSeconds = Math.min(600, Math.max(5, Math.round(t)));
    }
  }

  // A table the reply wrote as text — rows of "a | b | c" under a dashed
  // line — becomes the editor's own table (lib/importTables.js), in the
  // question and in its passage. Done last, so every check above still read
  // the text as the reply wrote it. A text with no table is not touched.
  const tabledText = convertImportTables(text).text;
  const tabledPassage =
    passageText && passageText.length > 0 ? convertImportTables(passageText).text : passageText;

  // If passage is present, wrap text into the manual-flow HTML contract.
  const finalText =
    tabledPassage && tabledPassage.length > 0
      ? `<div class="passage-section">${tabledPassage}</div><div class="question-section">${tabledText}</div>`
      : tabledText;

  return {
    ok: true,
    warnings,
    value: {
      q_no,
      // Only when the source actually printed one — a fabricated position is
      // worse than nothing for cross-referencing against the PDF.
      sourceQNo: Number.isInteger(rawQNo) && rawQNo > 0 ? rawQNo : undefined,
      text: finalText,
      answer_type: finalAnswerType,
      options: optionsOut,
      correct_answer,
      marks_config,
      imageRegion: ownRegions[0],
      ...(ownRegions.length > 0 ? { imageRegions: ownRegions } : {}),
      ...(passageRegions.length > 0 ? { passageImageRegions: passageRegions } : {}),
      ...(optionRegionsOut ? { optionImageRegions: optionRegionsOut } : {}),
      timeSeconds,
    },
  };
}

// ─── Image regions ──────────────────────────────────────────────────────

/**
 * One region object → page + optional bbox (each coord in 0..1000, max > min).
 * `label` names the field in warnings ("question #3 image_region").
 *
 * A question or passage figure with a bad bbox falls back to the whole page.
 * An option picture cannot: a whole page inside an answer option is worse
 * than no picture, so with `requireBbox` a region without a real rectangle
 * is dropped.
 */
function readRegion(
  rawRegion: any,
  label: string,
  warnings: string[],
  opts: { requireBbox?: boolean } = {}
): NormalisedImageRegion | undefined {
  if (typeof rawRegion !== "object" || rawRegion === null || Array.isArray(rawRegion)) {
    warnings.push(`${label} must be an object — dropped.`);
    return undefined;
  }
  const rawPage = Number(rawRegion.page);
  if (!Number.isInteger(rawPage) || rawPage < 1) {
    warnings.push(`${label}.page must be an integer ≥ 1 — dropped.`);
    return undefined;
  }

  // Extract bbox if any of x_min/y_min/x_max/y_max is provided.
  const hasAnyBbox =
    rawRegion.x_min !== undefined ||
    rawRegion.y_min !== undefined ||
    rawRegion.x_max !== undefined ||
    rawRegion.y_max !== undefined;

  if (!hasAnyBbox) {
    if (opts.requireBbox) {
      warnings.push(`${label} needs x_min, y_min, x_max and y_max — dropped.`);
      return undefined;
    }
    return { page: rawPage };
  }

  const xMin = Number(rawRegion.x_min);
  const yMin = Number(rawRegion.y_min);
  const xMax = Number(rawRegion.x_max);
  const yMax = Number(rawRegion.y_max);

  const allFinite =
    Number.isFinite(xMin) &&
    Number.isFinite(yMin) &&
    Number.isFinite(xMax) &&
    Number.isFinite(yMax);
  const inRange = xMin >= 0 && yMin >= 0 && xMax <= 1000 && yMax <= 1000;
  const properOrder = xMin < xMax && yMin < yMax;

  if (allFinite && inRange && properOrder) {
    const region: NormalisedImageRegion = { page: rawPage, bbox: { xMin, yMin, xMax, yMax } };
    if (opts.requireBbox && isWholePageRegion(region)) {
      warnings.push(`${label} covers the whole page — dropped.`);
      return undefined;
    }
    return region;
  }

  const reason = !allFinite
    ? "non-numeric coords"
    : !inRange
      ? "coords outside 0..1000"
      : "x_max ≤ x_min or y_max ≤ y_min";
  if (opts.requireBbox) {
    warnings.push(`${label} bbox invalid (${reason}) — dropped.`);
    return undefined;
  }
  warnings.push(`${label} bbox invalid (${reason}) — falling back to whole-page snip.`);
  return { page: rawPage, invalidBboxFallback: reason };
}

/** A field that may hold one region object or an array of them → a list. */
function readRegionList(value: any, label: string, warnings: string[]): NormalisedImageRegion[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    const one = readRegion(value, label, warnings);
    return one ? [one] : [];
  }
  const out: NormalisedImageRegion[] = [];
  value.forEach((entry: any, at: number) => {
    if (entry === null || entry === undefined) return;
    const one = readRegion(entry, `${label}[${at + 1}]`, warnings);
    if (one) out.push(one);
  });
  return out;
}

/** Drop a region that repeats an earlier one (same page, same rectangle). */
function dedupeRegions(list: NormalisedImageRegion[]): NormalisedImageRegion[] {
  const out: NormalisedImageRegion[] = [];
  for (const r of list) {
    // Two whole-page regions on one page are the same crop; two bboxes must match exactly.
    if (!out.some((kept) => sameRegion(kept, r))) out.push(r);
  }
  return out;
}

/**
 * option_image_regions → one slot per RAW option (null = no picture), or
 * undefined when the field is absent or unusable. Slots are matched to
 * options by position, which is the only thing the two arrays share.
 */
function readOptionRegions(
  value: any,
  optionCount: number,
  index: number,
  warnings: string[]
): (NormalisedImageRegion | null)[] | undefined {
  if (value === undefined || value === null) return undefined;
  const label = `question #${index + 1} option_image_regions`;
  if (!Array.isArray(value)) {
    warnings.push(`${label} must be an array with one slot per option — dropped.`);
    return undefined;
  }
  if (value.length !== optionCount) {
    warnings.push(
      `${label} has ${value.length} slot${value.length === 1 ? "" : "s"} for ${optionCount} option${optionCount === 1 ? "" : "s"} — matched by position.`
    );
  }
  const out: (NormalisedImageRegion | null)[] = [];
  for (let at = 0; at < optionCount; at++) {
    const entry = value[at];
    if (entry === null || entry === undefined) {
      out.push(null);
      continue;
    }
    out.push(readRegion(entry, `${label}[${at + 1}]`, warnings, { requireBbox: true }) ?? null);
  }
  return out.some(Boolean) ? out : undefined;
}

function normaliseMarksConfig(
  raw: any,
  warnings: string[],
  context: string
): Partial<ScoringConfig> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;

  const out: Partial<ScoringConfig> = {};
  let hasAny = false;

  for (const key of ["marks_correct", "marks_wrong", "marks_skipped"] as const) {
    if (raw[key] === undefined) continue;
    const v = Number(raw[key]);
    if (!Number.isFinite(v)) {
      warnings.push(`${context}: ${key} is not a finite number — dropped.`);
      continue;
    }
    if (v < 0) {
      warnings.push(`${context}: ${key} was negative (${v}) — using absolute value ${Math.abs(v)}.`);
      out[key] = Math.abs(v);
    } else {
      out[key] = v;
    }
    hasAny = true;
  }

  if (raw.mcq_mode !== undefined) {
    if (typeof raw.mcq_mode === "string" && VALID_MCQ_MODE.has(raw.mcq_mode)) {
      out.mcq_mode = raw.mcq_mode as ScoringConfig["mcq_mode"];
      hasAny = true;
    } else {
      warnings.push(`${context}: mcq_mode "${raw.mcq_mode}" invalid — dropped.`);
    }
  }
  if (raw.mcq_wrong_penalty !== undefined) {
    if (typeof raw.mcq_wrong_penalty === "string" && VALID_MCQ_WRONG_PENALTY.has(raw.mcq_wrong_penalty)) {
      out.mcq_wrong_penalty = raw.mcq_wrong_penalty as ScoringConfig["mcq_wrong_penalty"];
      hasAny = true;
    } else {
      warnings.push(`${context}: mcq_wrong_penalty "${raw.mcq_wrong_penalty}" invalid — dropped.`);
    }
  }
  if (raw.rounding_strategy !== undefined) {
    if (typeof raw.rounding_strategy === "string" && VALID_ROUNDING.has(raw.rounding_strategy)) {
      out.rounding_strategy = raw.rounding_strategy as ScoringConfig["rounding_strategy"];
      hasAny = true;
    } else {
      warnings.push(`${context}: rounding_strategy "${raw.rounding_strategy}" invalid — dropped.`);
    }
  }

  return hasAny ? out : undefined;
}
