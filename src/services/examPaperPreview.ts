/**
 * examPaperPreview.ts — what the student's "Exam Instructions" panel will
 * show, computed in the editor for the eye preview on the Exam Instruction
 * field.
 *
 * The text in the editor's box is not what the candidate reads. The intro page
 * (ExamIntro) opens the panel with a table of sections, questions, marks and
 * clocks built from the live paper, drops the generated sentence that only
 * repeats that table, and brings a generated timing sentence back in line with
 * the paper. A preview that shows the raw text makes the creator imagine all
 * three — so this does them, the same way and with the same helpers
 * (poolGroupRows, reconcileTimingLine, dropShapeLine).
 *
 * It mirrors ExamIntro's derivation on purpose; if the rules there change
 * (which sections get a row, how marks are summed), change them here too.
 * Counts and marks are fetched at call time for the same reason
 * examInstructionFacts fetches them: the editor's state holds one section's
 * questions, not the paper's.
 */
import { supabase } from "@/integrations/supabase/client";
import {
  poolGroupRows,
  type PaperTableBaseRow,
  type PaperTableRow,
} from "@/components/exam/PaperTable";
import { dropShapeLine, reconcileTimingLine } from "@/lib/examInstructionEngine.js";
import { sumSectionMinutes, totalExamMinutes } from "@/lib/examNavigation.js";
import { groupDisplayName, hasGroupUnits, timingUnits } from "@/lib/timingGroups.js";
import { type TimingGroupRow } from "@/lib/timingGroupSettings";
import {
  getExamScoringDefault,
  getSectionScoringDefaults,
  getQuestionScoringConfigs,
} from "@/services/scoringService";

type SectionRow = {
  id: string;
  name: string;
  time_minutes: number;
  language?: string | null;
  section_group_id?: string | null;
};

export type PaperPreviewInput = {
  examId: string | null;
  /** The field's current text, saved or not. */
  text: string;
  /** The language being previewed — the active tab. */
  lang: string;
  /** That language's sections, in paper order. */
  sections: SectionRow[];
  /** Every section row on the exam: counts and marks live on the primary ones. */
  allSections: SectionRow[];
  primaryLanguage: string;
  allowSectionSwitching: boolean;
  totalTimeMinutes: number | null;
  timingGroups: TimingGroupRow[];
  /** Section id → timing group id (resolveTimingGroupIds). */
  resolvedGroupIds: Map<string, string>;
};

export type PaperPreview = {
  /** The table's rows; empty when no section has a question yet — no table then. */
  rows: PaperTableRow[];
  /** Sectional Timing column: only a fact when sections are sat one at a time. */
  showTime: boolean;
  /** The instruction as the candidate reads it. */
  text: string;
};

export async function collectPaperPreview(input: PaperPreviewInput): Promise<PaperPreview> {
  const {
    examId,
    text,
    lang,
    sections,
    allSections,
    primaryLanguage,
    allowSectionSwitching,
    totalTimeMinutes,
    timingGroups,
    resolvedGroupIds,
  } = input;

  // Counts and marks are stored against PRIMARY-language rows; another
  // language's section finds its own through section_group_id.
  const primaryIdOf = (s: SectionRow): string | null => {
    if (!s.language || s.language === primaryLanguage) return s.id;
    if (!s.section_group_id) return null;
    return (
      allSections.find(
        (x) => x.section_group_id === s.section_group_id && x.language === primaryLanguage
      )?.id ?? null
    );
  };
  const primaryIds = [...new Set(sections.map(primaryIdOf).filter((id): id is string => !!id))];

  // The runner's filter (is_excluded = false), paged: a capped response would
  // undercount a big paper without saying so.
  const questionRows: { id: string; section_id: string }[] = [];
  if (primaryIds.length > 0) {
    const PAGE = 1000;
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from("parsed_questions")
        .select("id, section_id")
        .eq("is_excluded", false)
        .in("section_id", primaryIds)
        .order("id")
        .range(from, from + PAGE - 1);
      if (error) throw error;
      questionRows.push(...((data ?? []) as typeof questionRows));
      if (!data || data.length < PAGE) break;
    }
  }

  const [examDefault, sectionConfigs, questionConfigs] = await Promise.all([
    examId ? getExamScoringDefault(examId) : Promise.resolve(null),
    getSectionScoringDefaults(primaryIds),
    getQuestionScoringConfigs(questionRows.map((q) => q.id)),
  ]);

  // Maximum marks: each question's resolved config — question override, then
  // its section's, then the exam default. A question with none adds nothing.
  const count = new Map<string, number>();
  const maxMarks = new Map<string, number>();
  for (const q of questionRows) {
    count.set(q.section_id, (count.get(q.section_id) || 0) + 1);
    const effective =
      questionConfigs.get(q.id) ?? sectionConfigs.get(q.section_id) ?? examDefault;
    if (effective) {
      maxMarks.set(q.section_id, (maxMarks.get(q.section_id) || 0) + effective.marks_correct);
    }
  }

  // Only sections with questions: the runner does not sit an empty one, and
  // the intro gives it neither a row nor a clock.
  const sat = sections.filter((s) => {
    const primaryId = primaryIdOf(s);
    return !!primaryId && (count.get(primaryId) || 0) > 0;
  });
  const groupIdOf = (s: SectionRow) =>
    resolvedGroupIds.get(s.id) ?? resolvedGroupIds.get(primaryIdOf(s) ?? "") ?? null;

  const base: PaperTableBaseRow[] = sat.map((s) => {
    const primaryId = primaryIdOf(s)!;
    const minutes = Number(s.time_minutes);
    return {
      name: s.name,
      questions: count.get(primaryId) || 0,
      maxMarks: Math.round((maxMarks.get(primaryId) || 0) * 100) / 100,
      minutes: Number.isFinite(minutes) && minutes > 0 ? Math.floor(minutes) : null,
      rawGroupId: !allowSectionSwitching ? groupIdOf(s) : null,
    };
  });
  const units =
    !allowSectionSwitching && timingGroups.length > 0
      ? timingUnits(sat, timingGroups, resolvedGroupIds)
      : [];
  const rows = poolGroupRows(base, timingGroups, lang, hasGroupUnits(units));

  const reconciled = reconcileTimingLine(
    text,
    {
      sections: sat.map((s) => ({
        name: s.name,
        minutes: s.time_minutes,
        questionCount: null,
        groupId: groupIdOf(s),
      })),
      allowSectionSwitching,
      totalMinutes: allowSectionSwitching
        ? totalExamMinutes({ total_time_minutes: totalTimeMinutes }, sections)
        : sumSectionMinutes(sections),
      groups:
        timingGroups.length > 0
          ? Object.fromEntries(
              timingGroups.map((g) => [
                g.id,
                { name: groupDisplayName(g, lang), minutes: g.time_minutes ?? null },
              ])
            )
          : null,
      marking: null,
      answerTypes: null,
      languageNames: null,
    },
    lang
  ).text;

  return {
    rows,
    showTime: !allowSectionSwitching,
    text: rows.length > 0 ? dropShapeLine(reconciled, lang).text : reconciled,
  };
}
