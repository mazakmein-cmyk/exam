import { useEffect, useState, useRef, useCallback, useMemo, lazy, Suspense, type CSSProperties } from "react";
import { useParams, useNavigate, useBlocker, Blocker, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { createTwinPlaceholders } from "@/lib/questionTwins";
import { questionImageList } from "@/lib/questionContent";
import { renderMathInHtml, renderMathInText, renderMathInRichText } from "@/lib/renderMath";
import { htmlToPlainText, isRichTextEmpty, isOptionFilled, countFilledOptions } from "@/lib/richText";
import AnswerOptionLabel from "@/components/AnswerOptionLabel";
import { buildQuestionPreview, previewFallbackLabel } from "@/lib/questionPreview.js";
import { uploadQuestionImage } from "@/lib/questionImageUpload";
import { autoSnip } from "@/services/autoSnipper";
import { tableHasColumn } from "@/lib/dbFeatures";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { TransliterateTextarea } from "@/components/TransliterateTextarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ArrowLeft, ArrowLeftRight, Save, Trash2, Upload, Download, Image as ImageIcon, FileText, ChevronDown, ChevronUp, Edit, Plus, Sparkles, MoreVertical, Share2, Copy, Eye, BarChart, X, Check, Globe, Lock, AlertCircle, ClipboardPaste, Layers, ListChecks, Loader2, HelpCircle, Hourglass, Ungroup, Table2 as TableIcon, PanelLeftClose, PanelLeftOpen, Scale } from "lucide-react";
import PublishExamDialog from "@/components/PublishExamDialog";
import JsonUploadDialog from "@/components/JsonUploadDialog";
import { mockExamJsonSource } from "@/components/jsonUploadSources";
import AiPdfImportDialog from "@/components/AiPdfImportDialog";
import { useAiImportAccess } from "@/hooks/use-ai-import-access";
import { useQuestionTopics } from "@/hooks/use-question-topics";
import QuestionTopicChip from "@/components/topics/QuestionTopicChip";
import type { ParseReport } from "@/services/jsonImportParser";
import {
  upsertExamDefault,
  upsertSectionDefault,
  upsertQuestionConfig,
  getExamScoringDefault,
  getSectionScoringDefaults,
  getQuestionScoringConfigs,
} from "@/services/scoringService";
const PdfSnipper = lazy(() => import("@/components/PdfSnipper"));
import SnipOptionDialog from "@/components/SnipOptionDialog";
import QuestionAssetDialog, { type QuestionAsset } from "@/components/QuestionAssetDialog";
import QuestionPreviewDialog, { type PreviewQuestion } from "@/components/QuestionPreviewDialog";
import AnswerKeyDialog from "@/components/AnswerKeyDialog";
import { QuestionForm } from "@/components/QuestionForm";
import { RichTextEditor } from "@/components/RichTextEditor";
import { CategoryCombobox } from "@/components/CategoryCombobox";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy
} from "@dnd-kit/sortable";
import { SortableQuestionItem } from "@/components/SortableQuestionItem";
import { SortableSectionItem } from "@/components/SortableSectionItem";
import { SectionNameEditor } from "@/components/SectionNameEditor";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import MarksConfigPanel from "@/components/marks/MarksConfigPanel";
import { useMarksModule } from "@/hooks/useMarksModule";
import { MarksQuestionBadge } from "@/components/marks/MarksQuestionBadge";
import { formatMarks, type ScoringConfig } from "@/services/scoringEngine";
import SectionNavigationControl from "@/components/exam/SectionNavigationControl";
import MinutesField from "@/components/exam/MinutesField";
import InstructionTemplateAction from "@/components/exam/InstructionTemplateAction";
import GenerateExamInstruction, { type ExamFacts } from "@/components/exam/GenerateExamInstruction";
import InstructionPreviewButton from "@/components/exam/InstructionPreviewButton";
import MarksPreviewButton from "@/components/exam/MarksPreviewButton";
import { rowsForText } from "@/lib/instructionTemplates";
import { navigationCopyPatch, readNavigationSettings, saveNavigationSettings } from "@/lib/examSettings";
import PaperTypeSelect from "@/components/exam/PaperTypeSelect";
import PaperYearSelect from "@/components/exam/PaperYearSelect";
import { usePaperTypeAccess } from "@/hooks/use-paper-type-access";
import {
  DEFAULT_PAPER_TYPE,
  normalizePaperYear,
  paperYearPickerValue,
  readPaperType,
  readPaperYear,
  requiresPaperYear,
  storedPaperYearValue,
} from "@/lib/paperType.js";
import {
  PAPER_TYPE_MIGRATION,
  PAPER_YEAR_MIGRATION,
  paperTypeCopyPatch,
  paperTypeUpdatePatch,
  paperYearCopyPatch,
  paperYearUpdatePatch,
} from "@/lib/paperTypeSettings";
import { sumSectionMinutes } from "@/lib/examNavigation.js";
import { collectExamFacts as collectInstructionFacts } from "@/services/examInstructionFacts";
import { collectPaperPreview } from "@/services/examPaperPreview";
import { auditInstructionDrift } from "@/lib/instructionDrift.js";
import { auditInstructionShape } from "@/lib/examInstructionEngine.js";
import {
  describeInstructionNotice,
  dismissInstructionReview,
  hasMeaningfulText,
  instructionsNeedReview,
  markInstructionsReviewed,
  markInstructionsUnreviewed,
} from "@/lib/instructionFreshness.js";
import {
  buildSectionCopyRow,
  buildQuestionCopyRow,
  remapGroupId,
  pairInsertedQuestionIds,
  copyScoringSettings,
} from "@/lib/duplicateExamContent";
import {
  copyTimingGroups,
  createTimingGroup,
  deleteTimingGroup,
  fetchTimingGroups,
  setTimingGroupMembership,
  TIMING_GROUPS_MIGRATION,
  updateTimingGroup,
  type TimingGroupRow,
} from "@/lib/timingGroupSettings";
import {
  groupDisplayName,
  hasGroupUnits,
  membershipChangeAfterReorder,
  resolveTimingGroupIds,
  timingUnits,
} from "@/lib/timingGroups.js";
import { pdfDownloadFileName, pdfDownloadUrl } from "@/lib/pdfDownload.js";
import { optionsForTwin } from "@/lib/typeInQuestions.js";
import {
  questionRegionsOf,
  resolveQuestionImages,
  storedImageRegion,
  storedRegionParts,
} from "@/lib/importImages.js";
import GroupPoolField from "@/components/exam/GroupPoolField";
import { useExamLanguages } from "@/hooks/use-exam-languages";

type Exam = {
  id: string;
  name: string;
  description: string | null;
  description_translations?: Record<string, string> | null;
  instruction: string | null;
  instruction_translations?: Record<string, string> | null;
  exam_instruction?: string | null;
  exam_instruction_translations?: Record<string, string> | null;
  exam_category: string | null;
  /** Mock vs previous-year paper — absent means the migration has not been applied (reads as mock). */
  paper_type?: string | null;
  paper_year?: number | null;
  user_id: string;
  is_published: boolean;
  supported_languages?: string[];
  primary_language?: string;
  /** Section navigation mode — absent means the migration has not been applied. */
  allow_section_switching?: boolean;
  total_time_minutes?: number | null;
  /** What candidates can actually sit — publishing can select a subset of supported_languages. */
  published_languages?: string[] | null;
};

type Section = {
  id: string;
  exam_id: string;
  name: string;
  time_minutes: number;
  pdf_url: string | null;
  sort_order?: number;
  language?: string;
  section_group_id?: string | null;
  /** Timing group (shared pool). Set on PRIMARY-language rows only; absent = the migration has not been applied. */
  timing_group_id?: string | null;
};

type Question = {
  id: string;
  section_id: string;
  q_no: number;
  text: string;
  options: any;
  answer_type: string;
  image_url?: string | null;
  image_urls?: string[] | null;
  correct_answer: any;
  question_group_id?: string | null;
  is_excluded?: boolean | null;
  /** Persisted AI image_region ({page, x_min..y_max?, padding_pct}) — lets auto-snip re-run after import. */
  image_region?: any;
  /** Per-option images aligned with options (null = none). */
  option_image_urls?: any;
};

export default function ExamDetail() {
  const { examId } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [exam, setExam] = useState<Exam | null>(null);
  const [allSections, setAllSections] = useState<Section[]>([]); // ALL sections across all languages
  const [sections, setSections] = useState<Section[]>([]); // Sections filtered by active language
  const [section, setSection] = useState<Section | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  /**
   * Which section `questions` currently holds. Switching sections sets the
   * section first and fetches after, so without this the Sections list would
   * credit the newly selected row with the previous row's count for a frame.
   */
  const questionsSectionIdRef = useRef<string | null>(null);
  /**
   * How many questions each section holds — the number shown on every row of
   * the Sections list. It cannot come from `questions` (that is only the open
   * section), so it is counted in one query over the whole exam whenever the
   * section list changes, and the open section's row reads straight off
   * `questions` so adding or deleting a question moves it with no round trip.
   */
  const [questionCountsBySection, setQuestionCountsBySection] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Language State
  const [activeLanguage, setActiveLanguage] = useState("en");
  const [supportedLanguages, setSupportedLanguages] = useState<string[]>(["en"]);
  // Names (and native names) for this exam's languages — the site's one list.
  // Free for the built-in languages; the admin-added list is fetched only if
  // this exam uses one of those.
  const AVAILABLE_LANGUAGES = useExamLanguages(supportedLanguages);
  const [primaryLanguage, setPrimaryLanguage] = useState<string>("en");
  const isMultiLang = supportedLanguages.length > 1;
  const isPrimaryLanguage = activeLanguage === primaryLanguage;

  // Left panel "sticky + self-scroll" geometry. The page header is 64px tall and
  // sticky; the language switcher bar (another sticky strip) sits under it only
  // when the exam has more than one language. The setup panel must stick just
  // below whatever is pinned so it scrolls on its own instead of the whole page.
  const sidebarStickyTop = isMultiLang ? 120 : 72;
  const sidebarStyle = {
    // CSS custom props so the sticky offset / max-height apply at lg only (via
    // the arbitrary-value classes below), while the tiled background applies
    // everywhere. Height = viewport minus the pinned chrome and a little breath.
    ["--sidebar-top" as string]: `${sidebarStickyTop}px`,
    ["--sidebar-maxh" as string]: `calc(100vh - ${sidebarStickyTop + 16}px)`,
    // A calm "mat" surface: a faint brand wash fading down from the top, over a
    // very subtle dot tile. Both are theme-token based, so they adapt to dark
    // mode. Kept light on purpose — the cards are the focus, not the texture.
    backgroundColor: "hsl(var(--muted) / 0.55)",
    backgroundImage:
      "linear-gradient(180deg, hsl(var(--primary) / 0.05), transparent 220px), radial-gradient(hsl(var(--foreground) / 0.04) 1px, transparent 1.5px)",
    backgroundRepeat: "no-repeat, repeat",
    backgroundSize: "100% 220px, 22px 22px",
  } as CSSProperties;

  // Section navigation mode. Exam-level, so it applies to every language
  // variant at once — a Hindi candidate and an English candidate sit the same
  // paper under the same rules.
  const [allowSectionSwitching, setAllowSectionSwitching] = useState(false);
  const [totalTimeMinutes, setTotalTimeMinutes] = useState<number | null>(null);
  const [savingNavMode, setSavingNavMode] = useState(false);

  // ── Timing groups (shared pools — "Session I: two subjects, one clock") ──
  // Structure (membership, pool) is edited on the PRIMARY language tab only
  // and stored on primary section rows; secondary tabs see a read-only mirror
  // and may translate the group's NAME. [] on an un-migrated database.
  const [timingGroups, setTimingGroups] = useState<TimingGroupRow[]>([]);
  const [groupSelectMode, setGroupSelectMode] = useState(false);
  const [selectedForGroup, setSelectedForGroup] = useState<string[]>([]);
  const [savingGroups, setSavingGroups] = useState(false);
  // Add Section is async and reads `sections`/`allSections` BEFORE the insert
  // returns, so two clicks inside one round trip both saw the same list and both
  // minted the same "New Section N" and the same sort_order. The ref is the
  // latch (synchronous — state would not flip between two clicks in one tick);
  // the state only drives the buttons' disabled prop.
  const addSectionInFlightRef = useRef(false);
  const [addingSection, setAddingSection] = useState(false);
  /** Local name drafts while a group header is being typed in (id → text). */
  const [groupNameDrafts, setGroupNameDrafts] = useState<Record<string, string>>({});

  // Form State
  const [examTitle, setExamTitle] = useState("");
  const [examCategory, setExamCategory] = useState("");
  // Mock vs previous-year paper. The field renders only for creators the admin
  // has granted it; for everyone else this holds whatever the row already says
  // (mock, for every exam made without the grant) and the save leaves it alone.
  const [paperType, setPaperType] = useState<string>(DEFAULT_PAPER_TYPE);
  // The year, as the picker's string ("" = nothing chosen). Held independently
  // of the type so flipping to Mock and back does not lose it; what gets
  // STORED is effectivePaperYear(type, year), which is null for a mock.
  const [paperYear, setPaperYear] = useState<string>("");
  const { canSetPaperType, canSetPaperYear } = usePaperTypeAccess();
  // Shown, and therefore required, only for a granted creator on a PYQ with
  // the column present. Papers tagged before this field existed have no year:
  // the editor is where they get one, which is why this is enforced on save
  // rather than only at creation.
  const needsPaperYear = canSetPaperYear && requiresPaperYear(paperType);
  // Off for everyone until an admin grants it; the edge function re-checks the
  // same grant, so this only decides whether the menu item renders.
  const { canUseAiImport } = useAiImportAccess();
  // Topic chips on the question rows. Invisible until the topics migration is
  // applied AND an admin grants this creator; the hook keeps what it learns in
  // its own overlay, so a tag landing never goes through `setQuestions`.
  const topics = useQuestionTopics({ examId, examCategory, questions, saving });
  const [examDescriptionTrans, setExamDescriptionTrans] = useState<Record<string, string>>({});
  const [generalInstructionTrans, setGeneralInstructionTrans] = useState<Record<string, string>>({});
  const [examSpecificInstructionTrans, setExamSpecificInstructionTrans] = useState<Record<string, string>>({});
  const [isPublished, setIsPublished] = useState(false); // Placeholder for now
  
  // Publish Dialog States
  const [showPublishDialog, setShowPublishDialog] = useState(false);
  const [publishAction, setPublishAction] = useState<{ isPublishing: boolean } | null>(null);

  // What a question row's Table / Image chip is currently showing, if anything.
  const [openAsset, setOpenAsset] = useState<QuestionAsset | null>(null);
  // The index (into `questions`) whose eye button is open — the whole question, assembled.
  const [previewQuestionIdx, setPreviewQuestionIdx] = useState<number | null>(null);

  // JSON Upload Dialog State
  const [showJsonUploadDialog, setShowJsonUploadDialog] = useState(false);
  const [showAiImportDialog, setShowAiImportDialog] = useState(false);
  const [showAnswerKeyDialog, setShowAnswerKeyDialog] = useState(false);

  // Add Question State
  const [newQuestionText, setNewQuestionText] = useState("");
  const [newQuestionType, setNewQuestionType] = useState("single");
  const [newQuestionOptions, setNewQuestionOptions] = useState<string[]>(["", "", "", ""]);
  // Per-option images, aligned by index with newQuestionOptions (null = none).
  const [newQuestionOptionImages, setNewQuestionOptionImages] = useState<(string | null)[]>([null, null, null, null]);
  const [newQuestionImages, setNewQuestionImages] = useState<string[]>([]);
  const [newQuestionCorrect, setNewQuestionCorrect] = useState<string | string[]>("");
  const [questionFormat, setQuestionFormat] = useState("standard");
  const [passageText, setPassageText] = useState("");
  const [passageImage, setPassageImage] = useState<string | null>(null);


  // View Question State
  const [expandedQuestionId, setExpandedQuestionId] = useState<string | null>(null);

  // Edit Question State
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);

  // Inline correct-answer edit state (from the expanded question view)
  const [inlineAnswerQuestionId, setInlineAnswerQuestionId] = useState<string | null>(null);
  const [inlineAnswerDraft, setInlineAnswerDraft] = useState<string | string[]>("");
  const [savingInlineAnswer, setSavingInlineAnswer] = useState(false);

  // Delete Section Confirmation State
  const [deleteSectionId, setDeleteSectionId] = useState<string | null>(null);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  // How many students' attempts the pending section delete would erase
  // (cascade). null = unknown/still counting → the dialog stays generic.
  const [deleteImpactCount, setDeleteImpactCount] = useState<number | null>(null);
  const [showDeleteExamDialog, setShowDeleteExamDialog] = useState(false);
  const [pendingSectionReorder, setPendingSectionReorder] = useState<any>(null);

  // Delete Question Confirmation State
  const [deleteQuestionId, setDeleteQuestionId] = useState<string | null>(null);
  const [showDeleteQuestionDialog, setShowDeleteQuestionDialog] = useState(false);
  const [isExamDetailsCollapsed, setIsExamDetailsCollapsed] = useState(false);
  const [isSectionsCollapsed, setIsSectionsCollapsed] = useState(false);
  // Minimize/maximize the whole left setup panel (lg screens only). Persisted so
  // a creator who works minimized stays minimized across exams and reloads.
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem("examEditor.sidebarCollapsed") === "1";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem("examEditor.sidebarCollapsed", isSidebarCollapsed ? "1" : "0");
    } catch {
      /* storage blocked (private mode) — fine, state still works for the session */
    }
  }, [isSidebarCollapsed]);
  const [showMarksSheet, setShowMarksSheet] = useState(false);
  const [marksDeepLinkQuestionId, setMarksDeepLinkQuestionId] = useState<string | undefined>(undefined);
  const [marksDeepLinkSectionId, setMarksDeepLinkSectionId] = useState<string | undefined>(undefined);
  const [isQuestionsCollapsed, setIsQuestionsCollapsed] = useState(false);
  const questionFormRef = useRef<HTMLDivElement>(null);
  // The fields an edit actually needs, below the PDF snipper inside the same
  // card — scrolling the card's top (questionFormRef) leaves them off-screen
  // under a tall snipper, so edit scrolls here instead.
  const questionDetailsRef = useRef<HTMLDivElement>(null);

  // Dirty State Logic
  const initialExamDataRef = useRef({
    name: "",
    category: "",
    paper_type: DEFAULT_PAPER_TYPE as string,
    // Stored as the picker's string, and always the EFFECTIVE value (so a mock
    // baselines as ""). Comparing effective-to-effective is what stops a
    // flip to Mock and back from reading as an unsaved change.
    paper_year: "" as string,
    description_translations: {} as Record<string, string>,
    instruction_translations: {} as Record<string, string>,
    exam_instruction_translations: {} as Record<string, string>
  });

  const [isDirty, setIsDirty] = useState(false);

  // Check if form is dirty
  useEffect(() => {
    if (!exam) return;

    // Check main exam fields
    const isExamChanged =
      examTitle !== initialExamDataRef.current.name ||
      examCategory !== initialExamDataRef.current.category ||
      paperType !== initialExamDataRef.current.paper_type ||
      storedPaperYearValue(paperType, paperYear) !== initialExamDataRef.current.paper_year ||
      JSON.stringify(examDescriptionTrans) !== JSON.stringify(initialExamDataRef.current.description_translations) ||
      JSON.stringify(generalInstructionTrans) !== JSON.stringify(initialExamDataRef.current.instruction_translations) ||
      JSON.stringify(examSpecificInstructionTrans) !== JSON.stringify(initialExamDataRef.current.exam_instruction_translations);

    // Check if new question is being typed but not empty (ignoring initial empty state)
    // An option that is nothing but a snipped image is still unsaved work —
    // without it, navigating away silently discarded the picture.
    const isQuestionFormDirty =
      newQuestionText.trim() !== "" ||
      newQuestionOptions.some(opt => !isRichTextEmpty(opt)) ||
      newQuestionOptionImages.some(Boolean) ||
      newQuestionImages.length > 0 ||
      newQuestionCorrect !== ""; // Simplified check

    // Check if editing existing question
    const isEditing = editingQuestionId !== null;

    setIsDirty(isExamChanged || isEditing || (isQuestionFormDirty && !editingQuestionId));
  }, [examTitle, examCategory, paperType, paperYear, examDescriptionTrans, generalInstructionTrans, examSpecificInstructionTrans, exam, editingQuestionId, newQuestionText, newQuestionOptions, newQuestionOptionImages, newQuestionImages, newQuestionCorrect]);

  // Section Switch Confirmation State
  const [pendingSectionId, setPendingSectionId] = useState<string | null>(null);
  const [showUnsavedSectionDialog, setShowUnsavedSectionDialog] = useState(false);

  // ── Marks Module: resolve scoring config per question for badge display ──
  const marksSectionIds = useMemo(() => sections.map(s => s.id), [sections]);
  const marksQuestionIds = useMemo(() => questions.map(q => q.id), [questions]);
  const marksQuestionSectionMap = useMemo(() => {
    const m = new Map<string, string>();
    questions.forEach(q => m.set(q.id, q.section_id));
    return m;
  }, [questions]);
  const marksModule = useMarksModule(examId, marksSectionIds, marksQuestionIds, marksQuestionSectionMap);
  const marksResolvedConfigs = useMemo(() => {
    const m = new Map<string, ReturnType<typeof marksModule.resolveQuestionConfig>>();
    for (const q of questions) {
      m.set(q.id, marksModule.resolveQuestionConfig(q.id, q.section_id));
    }
    return m;
  }, [questions, marksModule.resolveQuestionConfig]);

  // ── Timing groups: the editor's derived view ─────────────────────────────
  // Membership resolves through primary rows (secondary tabs mirror it), and
  // the list renders as RUNS: consecutive members of one group share a
  // container; everything else is a solo row. A group down to one member
  // renders solo — a pool of one is no pool.
  const resolvedGroupIds = useMemo(
    () => resolveTimingGroupIds(allSections, primaryLanguage),
    [allSections, primaryLanguage]
  );
  const sectionRuns = useMemo(() => {
    const runs: { group: TimingGroupRow | null; sections: Section[] }[] = [];
    for (const s of sections) {
      const gid = resolvedGroupIds.get(s.id);
      const group = (!allowSectionSwitching && gid && timingGroups.find((g) => g.id === gid)) || null;
      const last = runs[runs.length - 1];
      if (group && last && last.group?.id === group.id) last.sections.push(s);
      else runs.push({ group, sections: [s] });
    }
    return runs.map((r) => (r.group && r.sections.length < 2 ? { ...r, group: null } : r));
  }, [sections, resolvedGroupIds, timingGroups, allowSectionSwitching]);
  const groupedPaper = useMemo(() => sectionRuns.some((r) => r.group !== null), [sectionRuns]);
  /** The engine's group facts for the active language — shared by drift audit and generation. */
  const instructionGroupFacts = useMemo(
    () =>
      timingGroups.length > 0
        ? Object.fromEntries(
            timingGroups.map((g) => [
              g.id,
              { name: groupDisplayName(g, activeLanguage), minutes: g.time_minutes ?? null },
            ])
          )
        : null,
    [timingGroups, activeLanguage]
  );

  /**
   * Does the written Exam Instruction still describe this paper's clock?
   *
   * Timing only, and deliberately: how the paper is timed lives in this page's
   * own state, so the check needs no fetch and can never be stale itself. The
   * counts and marking the generator also writes would need the same round trip
   * generation needs — see GenerateExamInstruction on why it shows no
   * "up to date" tick.
   */
  const timingDrift = useMemo(
    () =>
      auditInstructionDrift({
        text: examSpecificInstructionTrans[activeLanguage] || "",
        sections,
        resolvedGroupIds,
        timingGroups,
        groups: instructionGroupFacts,
        allowSectionSwitching,
        totalMinutes: totalTimeMinutes,
        lang: activeLanguage,
      }),
    [examSpecificInstructionTrans, activeLanguage, allowSectionSwitching, totalTimeMinutes, sections, timingGroups, resolvedGroupIds, instructionGroupFacts]
  );

  // ── "Generate from exam" on the Exam Instruction field ──────────────────
  // The collection itself lives in services/examInstructionFacts so the publish
  // dialog can ask the same question from the Dashboard, where none of this
  // page's state exists. What stays here is only what is genuinely this page's:
  // which tab is open, and which sections that tab shows.
  const collectExamFacts = async (): Promise<ExamFacts> =>
    collectInstructionFacts({
      examId,
      sections,
      allSections,
      primaryLanguage,
      allowSectionSwitching,
      totalTimeMinutes,
      resolvedGroupIds,
      groups: instructionGroupFacts,
      lang: activeLanguage,
      supportedLanguages,
      isPublished: !!exam?.is_published,
      publishedLanguages: (exam?.published_languages as string[]) ?? null,
    });

  /**
   * Has the paper's SHAPE moved on since this text was written?
   *
   * Unlike the timing audit above, this cannot be answered from state: the
   * editor holds only the selected section's questions, so the counts come from
   * the same fetch generation uses. Debounced and gated on there being text to
   * contradict, so typing in the field does not queue a round trip per
   * keystroke, and an exam with no instructions never pays for one at all.
   */
  const [shapeDrift, setShapeDrift] = useState<{ stated: string; expected: string } | null>(null);
  useEffect(() => {
    const text = examSpecificInstructionTrans[activeLanguage] || "";
    if (!hasMeaningfulText(text) || sections.length === 0) {
      setShapeDrift(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const facts = await collectExamFacts();
        if (!cancelled) setShapeDrift(auditInstructionShape(text, facts, activeLanguage));
      } catch {
        // A count we could not read is not a claim we can disprove. Leave the
        // last answer standing rather than clearing a warning on a flaky fetch.
      }
    }, 700);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // collectExamFacts is rebuilt every render and is deliberately not a dep —
    // the values it closes over are all listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [examSpecificInstructionTrans, activeLanguage, sections, questions, allowSectionSwitching, totalTimeMinutes]);

  /**
   * The instructions notice: everything we can prove, plus the nudge for what
   * we cannot. Re-read from storage on every relevant change so dismissing it
   * or saving the field takes effect without a reload.
   */
  const [reviewEpoch, setReviewEpoch] = useState(0);
  const instructionNotice = useMemo(() => {
    // Edits count the moment they are typed, not when they are saved. The flag
    // is only cleared on save (that is when we know what changed), but telling
    // someone to go read a field they are visibly in the middle of rewriting is
    // the banner talking over them.
    const beingWritten =
      JSON.stringify(generalInstructionTrans) !==
        JSON.stringify(initialExamDataRef.current.instruction_translations) ||
      JSON.stringify(examSpecificInstructionTrans) !==
        JSON.stringify(initialExamDataRef.current.exam_instruction_translations);
    // A field holding "." or "-" is empty in every way that matters, and the
    // audits are silent on it for the best of reasons — there is no sentence in
    // "." to contradict. Only worth saying once the paper has something to
    // describe; on a brand-new exam it would be nagging about work not started.
    const paperHasContent = sections.length > 0;
    return describeInstructionNotice({
      timingDrift,
      shapeDrift,
      blank: {
        examInstruction:
          paperHasContent && !hasMeaningfulText(examSpecificInstructionTrans[activeLanguage] || ""),
        generalInstruction:
          paperHasContent && !hasMeaningfulText(generalInstructionTrans[activeLanguage] || ""),
      },
      needsReview: !beingWritten && !!examId && instructionsNeedReview(examId),
      hasText: hasMeaningfulText(examSpecificInstructionTrans[activeLanguage] || ""),
    });
  }, [
    sections,
    timingDrift,
    shapeDrift,
    examId,
    generalInstructionTrans,
    examSpecificInstructionTrans,
    activeLanguage,
    reviewEpoch,
  ]);

  // --- Validation helper: returns true if a question has detectable issues ---
  // Returns all validation errors for a question as human-readable strings.
  // Add new conditions here — each entry is shown as a one-liner to the user.
  const getQuestionErrors = (q: Question): string[] => {
    const errors: string[] = [];

    const hasContent = (q.text && q.text.replace(/<[^>]+>/g, '').trim() !== '') || !!q.image_url || (Array.isArray(q.image_urls) && q.image_urls.length > 0);
    if (!hasContent) {
      errors.push("Question is empty — add text or attach an image.");
    }

    if (q.answer_type === 'single' || q.answer_type === 'multi') {
      // Content, not slots — and an option's content is text OR an image. A
      // figure paper's choices are pictures with no words, and counting text
      // alone put a permanent error badge on every one of them.
      const filledCount = countFilledOptions(q.options, q.option_image_urls);
      if (filledCount < 2) {
        errors.push(`Only ${filledCount} option${filledCount === 1 ? '' : 's'} filled — add at least 2 answer choices.`);
      }
    }

    const hasCorrectAnswer = Array.isArray(q.correct_answer)
      ? q.correct_answer.length > 0 && q.correct_answer.some((a: string) => a && a.trim() !== '')
      : q.correct_answer !== null && q.correct_answer !== undefined && String(q.correct_answer).trim() !== '';
    if (!hasCorrectAnswer) {
      errors.push("No correct answer marked — select one before publishing.");
    }

    return errors;
  };

  const isQuestionInvalid = (q: Question): boolean => getQuestionErrors(q).length > 0;

  const isQuestionDirty = () => {
    return (
      editingQuestionId !== null ||
      newQuestionText.trim() !== "" ||
      newQuestionOptions.some((opt) => !isRichTextEmpty(opt)) ||
      newQuestionOptionImages.some(Boolean) ||
      newQuestionImages.length > 0 ||
      newQuestionCorrect !== ""
    );
  };

  // Is there anything in the editor worth writing to the database?
  //
  // Deliberately generous: a row earns its place the moment ANY of question
  // text, a question image, passage content, or a single filled option exists.
  // Everything else an exam eventually needs — the answer key, a second option
  // — is enforced at PUBLISH time (PublishExamDialog), never at save time.
  // Refusing to save a half-typed question is how people lost work: they typed
  // the question, forgot the answer, hit back, and the draft evaporated.
  const hasSavableQuestionDraft = () => {
    const strippedText = newQuestionText
      ? newQuestionText.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim()
      : '';
    const strippedPassage = passageText
      ? passageText.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim()
      : '';
    return (
      strippedText !== '' ||
      (newQuestionImages?.length ?? 0) > 0 ||
      newQuestionOptions.some((opt) => !isRichTextEmpty(opt)) ||
      newQuestionOptionImages.some(Boolean) ||
      (questionFormat === "passage" && (strippedPassage !== '' || !!passageImage))
    );
  };

  // Handle browser close / refresh
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty) {
        e.preventDefault();
        e.returnValue = "";
        return "";
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  // Handle in-app navigation
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isDirty && currentLocation.pathname !== nextLocation.pathname
  );

  useEffect(() => {
    if (examId) {
      fetchExamData();
    }
  }, [examId]);

  const fetchExamData = async (langOverride?: string) => {
    const lang = langOverride || activeLanguage;
    try {
      setLoading(true);
      // Parallelize exam + sections + timing groups — all keyed by examId,
      // independent. Groups resolve to [] on an un-migrated database.
      const [
        { data: examData, error: examError },
        { data: allSectionsData, error: sectionsError },
        groupRows,
      ] = await Promise.all([
        supabase.from("exams").select("*").eq("id", examId).single(),
        supabase
          .from("sections")
          .select("*")
          .eq("exam_id", examId)
          .order("sort_order", { ascending: true })
          .order("created_at", { ascending: true }),
        fetchTimingGroups(examId!),
      ]);
      setTimingGroups(groupRows);

      // Zero rows (PGRST116) is RLS hiding an unpublished exam from a
      // non-owner — an ownership answer, not a failure.
      if (examError && (examError as any).code !== "PGRST116") throw examError;
      // Ownership gate — this page is the exam's EDITOR. A published exam row
      // is world-readable for the marketplace, so RLS alone leaves a non-owner
      // in a hollow editor; the id comparison turns that into a redirect.
      // getSession reads the locally cached session: no network request.
      const { data: { session } } = await supabase.auth.getSession();
      if (!examData || !session?.user || (examData as any).user_id !== session.user.id) {
        toast({
          title: "This exam isn't yours",
          description: "Only its creator can open the editor.",
        });
        navigate("/dashboard", { replace: true });
        return;
      }
      setExam(examData as unknown as Exam);
      setExamTitle(examData.name);
      setExamCategory((examData as any).exam_category || "");
      // Absent column (or a row written before the migration) reads as mock.
      setPaperType(readPaperType(examData));
      // Absent, or a paper tagged before the year field existed, reads as no
      // year — never guessed from the title.
      setPaperYear(paperYearPickerValue(readPaperYear(examData)));

      // Navigation mode. An absent column (migration not applied yet) reads as
      // locked, which is exactly what such a database can serve.
      const navSettings = readNavigationSettings(examData);
      setAllowSectionSwitching(navSettings.allow_section_switching);
      setTotalTimeMinutes(navSettings.total_time_minutes);
      const descTrans = (examData as any).description_translations || {};
      const instTrans = (examData as any).instruction_translations || {};
      const examInstTrans = (examData as any).exam_instruction_translations || {};

      if (Object.keys(descTrans).length === 0 && examData.description) {
        descTrans['en'] = examData.description;
      }
      if (Object.keys(instTrans).length === 0 && (examData as any).instruction) {
        instTrans['en'] = (examData as any).instruction;
      }
      if (Object.keys(examInstTrans).length === 0 && (examData as any).exam_instruction) {
        examInstTrans['en'] = (examData as any).exam_instruction;
      }

      setExamDescriptionTrans(descTrans);
      setGeneralInstructionTrans(instTrans);
      setExamSpecificInstructionTrans(examInstTrans);

      // Set language state
      const examLangs = (examData as any).supported_languages || ["en"];
      const examPrimaryLang = (examData as any).primary_language || examLangs[0];
      setSupportedLanguages(examLangs);
      setPrimaryLanguage(examPrimaryLang);
      if (!examLangs.includes(lang)) {
        setActiveLanguage(examLangs[0]);
      }
      const effectiveLang = examLangs.includes(lang) ? lang : examLangs[0];

      // Set initial data for dirty check
      initialExamDataRef.current = {
        name: examData.name,
        category: (examData as any).exam_category || "",
        paper_type: readPaperType(examData),
        paper_year: paperYearPickerValue(readPaperYear(examData)),
        description_translations: descTrans,
        instruction_translations: instTrans,
        exam_instruction_translations: examInstTrans
      };

      if (sectionsError) throw sectionsError;

      const allSecs = (allSectionsData || []) as Section[];
      setAllSections(allSecs);

      // Filter sections for the active language
      let currentSections = allSecs.filter(s => (s as any).language === effectiveLang);

      // Fallback: if no sections match the language (legacy data), show all
      if (currentSections.length === 0 && allSecs.length > 0) {
        currentSections = allSecs.filter(s => !(s as any).language || (s as any).language === "en");
      }

      // No auto-creation of sections — an exam can exist without sections,
      // but questions can only be added once a section is created.
      const currentSection = currentSections[0] ?? null;

      setSections(currentSections);
      setSection(currentSection);

      // Fetch Questions for the current section
      if (currentSection) {
        fetchQuestions(currentSection.id);
      } else {
        questionsSectionIdRef.current = null;
        setQuestions([]);
      }

    } catch (error: any) {
      console.error("Error fetching data:", error);
      toast({
        title: "Error",
        description: "Failed to load exam details",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const fetchQuestions = async (sectionId: string) => {
    const { data: questionsData, error: questionsError } = await supabase
      .from("parsed_questions")
      .select("*")
      .eq("section_id", sectionId)
      .order("q_no", { ascending: true });

    if (questionsError) {
      console.error("Error fetching questions:", questionsError);
      return;
    }
    questionsSectionIdRef.current = sectionId;
    setQuestions(questionsData || []);
  };

  /**
   * Count every section's questions in one pass.
   *
   * One query for the whole exam rather than a count per section: the Sections
   * list wants N numbers, and N head-requests to get them is N round trips on a
   * free-tier project. Only `section_id` is selected, and it is paged because
   * PostgREST caps a response at 1000 rows — a silently truncated page would
   * undercount a big paper, the one failure mode a counting query must not
   * have.
   *
   * A failed count leaves the last known numbers standing. The row renders no
   * chip for a section it has no number for, which is the honest answer; it
   * never shows a 0 it has not actually counted.
   */
  const refreshQuestionCounts = useCallback(async (ids: string[]) => {
    if (ids.length === 0) {
      setQuestionCountsBySection({});
      return;
    }
    const PAGE = 1000;
    const counts: Record<string, number> = {};
    for (const id of ids) counts[id] = 0;
    try {
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase
          .from("parsed_questions")
          .select("section_id")
          .in("section_id", ids)
          .order("id")
          .range(from, from + PAGE - 1);
        if (error) throw error;
        const rows = (data || []) as { section_id: string }[];
        for (const row of rows) counts[row.section_id] = (counts[row.section_id] ?? 0) + 1;
        if (rows.length < PAGE) break;
      }
      setQuestionCountsBySection(counts);
    } catch (err) {
      console.error("refreshQuestionCounts error:", err);
    }
  }, []);

  /**
   * Recount whenever the set of sections changes — first load, Add Section, a
   * delete, a language tab appearing. Every language's sections are counted in
   * the one pass, so switching tabs costs no query at all.
   */
  const allSectionIdsKey = useMemo(
    () => allSections.map((s) => s.id).sort().join(","),
    [allSections]
  );
  useEffect(() => {
    refreshQuestionCounts(allSectionIdsKey ? allSectionIdsKey.split(",") : []);
  }, [allSectionIdsKey, refreshQuestionCounts]);

  /**
   * The number for one row of the Sections list. The open section answers from
   * `questions`, so adding or deleting a question moves its row at once; every
   * other row answers from the counted map. `undefined` is "not counted yet" —
   * the row then shows no chip rather than a 0 it is only guessing at.
   */
  const sectionQuestionCount = (sectionId: string): number | undefined =>
    questionsSectionIdRef.current === sectionId
      ? questions.length
      : questionCountsBySection[sectionId];

  /**
   * The whole paper's question count for the header line, which sits next to
   * "N sections" and so counts the same set: this language's sections, not the
   * one that happens to be open. `undefined` while any section is still
   * uncounted — the header then drops the segment rather than announce a total
   * that is about to jump.
   */
  const totalQuestionCount = useMemo(() => {
    let total = 0;
    for (const s of sections) {
      const n = sectionQuestionCount(s.id);
      if (n === undefined) return undefined;
      total += n;
    }
    return total;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sections, questions, questionCountsBySection]);

  /**
   * Re-read sections from the DB and resync page state, keeping the active
   * section when it still exists. The JSON upload dialog creates and renames
   * sections directly in the DB — without this, the page keeps showing its
   * pre-dialog list until a manual browser refresh.
   */
  const refreshSectionsFromDb = async () => {
    if (!examId) return;
    const [{ data, error }, groupRows] = await Promise.all([
      supabase
        .from("sections")
        .select("*")
        .eq("exam_id", examId)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),
      fetchTimingGroups(examId),
    ]);
    if (error) {
      console.error("refreshSectionsFromDb error:", error);
      return;
    }
    setTimingGroups(groupRows);
    const allSecs = (data || []) as Section[];
    setAllSections(allSecs);

    // Same language filter + legacy fallback as fetchExamData.
    let currentSections = allSecs.filter(s => (s as any).language === activeLanguage);
    if (currentSections.length === 0 && allSecs.length > 0) {
      currentSections = allSecs.filter(s => !(s as any).language || (s as any).language === "en");
    }
    setSections(currentSections);

    // An import adds questions to sections that already existed, so the id
    // list is unchanged and the effect above would not fire. Recount here.
    refreshQuestionCounts(allSecs.map((s) => s.id));

    const stillActive = currentSections.find(s => s.id === section?.id) ?? null;
    if (stillActive) {
      setSection(stillActive); // fresh row — name/time may have changed in the dialog
    } else {
      const next = currentSections[0] ?? null;
      setSection(next);
      if (next) {
        fetchQuestions(next.id);
      } else {
        questionsSectionIdRef.current = null;
        setQuestions([]);
      }
    }
  };

  const handleSaveExam = async (): Promise<boolean> => {
    if (!exam) return false;

    // Persist whatever the question editor is holding before touching the exam
    // row. `draft: true` means "store the current state, incomplete or not" —
    // an unfinished question must survive Save and Save & Leave, and publishing
    // is where the answer key and option count are demanded.
    if (editingQuestionId) {
      const success = await handleUpdateQuestion({ draft: true });
      if (!success) return false;
    } else if (hasSavableQuestionDraft()) {
      const success = await handleAddQuestion({ draft: true });
      if (!success) return false;
    }

    // Validate mandatory fields
    if (!examCategory || !examCategory.trim()) {
      toast({
        title: "Validation Error",
        description: "Please select an Exam Category",
        variant: "destructive",
      });
      return false;
    }

    // A previous-year paper has to say which year. This also catches the papers
    // tagged before the field existed, whose year is empty by design — the
    // first save after opening one is where it gets filled in. It can only
    // fire for a creator who can SEE the field (needsPaperYear folds in the
    // grant and the column), so nobody is ever blocked by an invisible rule.
    if (needsPaperYear && normalizePaperYear(paperYear) === null) {
      toast({
        title: "Validation Error",
        description: "Please pick the year this previous year paper is from",
        variant: "destructive",
      });
      return false;
    }

    const currentDesc = examDescriptionTrans[activeLanguage] || "";
    const currentInst = generalInstructionTrans[activeLanguage] || "";

    if (!currentDesc.trim()) {
      toast({
        title: "Validation Error",
        description: `Please enter an Exam Description for ${activeLanguage}`,
        variant: "destructive",
      });
      return false;
    }

    if (!currentInst.trim()) {
      toast({
        title: "Validation Error",
        description: `Please enter a General Instruction for ${activeLanguage}`,
        variant: "destructive",
      });
      return false;
    }

    // Did this save touch the instructions, or only everything around them?
    // Read before the ref is reset below — afterwards there is nothing to
    // compare against. Both fields count: a creator who rewrote the General
    // Instruction has plainly just read the pair of them.
    const instructionsTouched =
      JSON.stringify(generalInstructionTrans) !==
        JSON.stringify(initialExamDataRef.current.instruction_translations) ||
      JSON.stringify(examSpecificInstructionTrans) !==
        JSON.stringify(initialExamDataRef.current.exam_instruction_translations);

    // Set below, read after the try block: did the paper type get left behind?
    let paperTypeDropped = false;
    let paperYearDropped = false;

    setSaving(true);
    try {
      // Paper type travels ONLY for a creator who was granted the field — an
      // editor that cannot show a value must not rewrite it. Gated on the
      // column too, because naming a column PostgREST has not seen fails the
      // WHOLE update, which would lose the title, description and instructions
      // along with it.
      const paperTypePatch = canSetPaperType ? await paperTypeUpdatePatch(paperType) : {};
      paperTypeDropped =
        canSetPaperType &&
        Object.keys(paperTypePatch).length === 0 &&
        paperType !== initialExamDataRef.current.paper_type;

      // The year rides on the same two conditions and one more of its own: its
      // column arrives by a LATER migration, so it can be missing on a database
      // where the type saves fine. Gated on canSetPaperType rather than
      // needsPaperYear, because turning a PYQ back into a mock has to be able
      // to clear the year it is leaving behind.
      const paperYearPatch = canSetPaperType
        ? await paperYearUpdatePatch(paperType, paperYear)
        : {};
      paperYearDropped =
        canSetPaperType &&
        Object.keys(paperYearPatch).length === 0 &&
        storedPaperYearValue(paperType, paperYear) !== initialExamDataRef.current.paper_year;

      // Update Exam
      const { error: examError } = await supabase
        .from("exams")
        .update({
          ...paperTypePatch,
          ...paperYearPatch,
          name: examTitle,
          exam_category: examCategory,
          description: examDescriptionTrans['en'] || currentDesc,
          instruction: generalInstructionTrans['en'] || currentInst,
          exam_instruction: examSpecificInstructionTrans['en'] || examSpecificInstructionTrans[activeLanguage] || null,
          description_translations: examDescriptionTrans,
          instruction_translations: generalInstructionTrans,
          exam_instruction_translations: examSpecificInstructionTrans,
        })
        .eq("id", exam.id);

      if (examError) throw examError;

      toast({
        title: "Saved",
        description: "Exam details updated successfully",
      });

      // The one case worth interrupting for: the creator moved the picker and
      // the database cannot store it yet. Everything else did save, and the
      // field stays dirty so the change is not silently forgotten.
      if (paperTypeDropped) {
        toast({
          title: "Paper type not saved",
          description: `Every other change saved. Apply ${PAPER_TYPE_MIGRATION} to store the paper type.`,
          variant: "destructive",
        });
      }
      if (paperYearDropped) {
        toast({
          title: "Year not saved",
          description: `Every other change saved. Apply ${PAPER_YEAR_MIGRATION} to store the paper year.`,
          variant: "destructive",
        });
      }
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to save exam details",
        variant: "destructive",
      });
      return false;
    } finally {
      setSaving(false);
    }

    // The instructions were either just written, or just left behind while the
    // exam around them changed. Only the second case needs saying — and only
    // once, until they are next written.
    if (exam?.id) {
      if (instructionsTouched) markInstructionsReviewed(exam.id);
      else markInstructionsUnreviewed(exam.id);
      setReviewEpoch((n) => n + 1);
    }

    // Update initial Ref after successful save to reset dirty state
    initialExamDataRef.current = {
      name: examTitle,
      category: examCategory,
      // A dropped paper type keeps its OLD baseline, so the field reads as
      // still-unsaved rather than pretending the write landed.
      paper_type: paperTypeDropped ? initialExamDataRef.current.paper_type : paperType,
      paper_year: paperYearDropped
        ? initialExamDataRef.current.paper_year
        : storedPaperYearValue(paperType, paperYear),
      description_translations: examDescriptionTrans,
      instruction_translations: generalInstructionTrans,
      exam_instruction_translations: examSpecificInstructionTrans
    };
    setIsDirty(false); // Force reset roughly, though effect will run again
    return true;
  };

  const handleShare = async () => {
    if (!exam?.is_published) {
      toast({
        title: "Cannot Share Exam",
        description: "Publish the exam to share the exam.",
        variant: "destructive",
      });
      return;
    }

    const shareUrl = `${window.location.origin}/exam/${examId}/intro`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast({
        title: "Link Copied!",
        description: "Exam link has been copied to your clipboard.",
      });
    } catch (error) {
      // Fallback for browsers that don't support clipboard API
      toast({
        title: "Share Link",
        description: shareUrl,
      });
    }
  };

  // Handler to save both question (if in progress) and exam.
  // handleSaveExam already commits the in-progress question as a draft, so this
  // is a thin alias kept for the toolbar button's call site.
  const handleSaveAll = async () => {
    await handleSaveExam();
  };

  const handleDuplicateExam = async () => {
    if (!exam) return;

    try {
      setLoading(true);
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        toast({
          title: "Error",
          description: "You must be logged in to duplicate an exam",
          variant: "destructive",
        });
        return;
      }

      // The paper as it IS, not as this page loaded it: `exam` is never
      // refreshed after a save, so a title, an instruction or — the one that
      // matters most — a CATEGORY saved since then is not in it. The questions
      // below are read fresh and bring their topic tags along; copied onto a
      // paper with the old category, those tags would sit under another exam's
      // syllabus. (The dashboard's Duplicate reads the row the same way.)
      const { data: source, error: sourceError } = await supabase
        .from("exams")
        .select("*")
        .eq("id", exam.id)
        .single();
      if (sourceError) throw sourceError;
      if (!source) throw new Error("Could not read the exam to duplicate.");

      // Create a copy of the exam (including multi-language fields).
      // The navigation-mode fields come through a gated patch: on a database
      // without the migration they are simply absent and the copy lands in the
      // default locked mode.
      // Paper type comes from the SOURCE row, not the picker: a copy is a copy,
      // including for a creator whose grant was revoked after the original was
      // tagged. Absent (so default 'mock') on an un-migrated database.
      const [navPatch, paperPatch, paperYearPatch] = await Promise.all([
        navigationCopyPatch(source),
        paperTypeCopyPatch(source),
        paperYearCopyPatch(source),
      ]);
      const { data: newExam, error: examError } = await supabase
        .from("exams")
        .insert({
          ...navPatch,
          ...paperPatch,
          ...paperYearPatch,
          name: `${source.name} (Copy)`,
          description: source.description,
          description_translations: source.description_translations,
          instruction: source.instruction,
          instruction_translations: source.instruction_translations,
          exam_instruction: source.exam_instruction ?? null,
          exam_instruction_translations: source.exam_instruction_translations ?? {},
          exam_category: source.exam_category,
          user_id: user.id,
          supported_languages: (source as any).supported_languages || ["en"],
          primary_language: (source as any).primary_language || "en",
        })
        .select()
        .single();

      if (examError) throw examError;

      // Duplicate ALL sections (all languages). EVERY column travels except
      // the few that must change — see duplicateExamContent.ts, which holds
      // that skip-list so this flow and Dashboard's cannot drift again.
      const groupIdMap = new Map<string, string>();
      const sectionIdMap = new Map<string, string>(); // old section id → new section id

      for (const sec of allSections) {
        const newGroupId = remapGroupId(sec.section_group_id, groupIdMap);

        const { data: newSection, error: sectionError } = await supabase
          .from("sections")
          .insert(buildSectionCopyRow(sec as any, newExam.id, newGroupId) as any)
          .select()
          .single();

        if (sectionError) throw sectionError;
        sectionIdMap.set(sec.id, newSection.id);
      }

      // Timing groups travel with the copy (pool, names, membership) — a
      // silent no-op on a database without the migration.
      await copyTimingGroups(exam.id, newExam.id, sectionIdMap, allSections);

      // Duplicate questions for all sections. One question-group map for the
      // WHOLE paper, not one per section: a question's English and Hindi rows
      // live in DIFFERENT sections and must come out sharing a single new id,
      // or the publish gate fails every one of them as "not linked to primary".
      const questionGroupIdMap = new Map<string, string>();
      const questionIdMap = new Map<string, string>();

      for (const sec of allSections) {
        const newSectionId = sectionIdMap.get(sec.id);
        if (!newSectionId) continue;

        const { data: sectionQuestions, error: questionsError } = await supabase
          .from("parsed_questions")
          .select("*")
          .eq("section_id", sec.id);

        if (questionsError) throw questionsError;

        if (sectionQuestions && sectionQuestions.length > 0) {
          const newQuestions = sectionQuestions.map((q: any) =>
            buildQuestionCopyRow(
              q,
              newSectionId,
              remapGroupId(q.question_group_id, questionGroupIdMap)
            )
          );

          const { data: insertedQuestions, error: insertError } = await supabase
            .from("parsed_questions")
            .insert(newQuestions as any)
            .select("id, q_no");

          if (insertError) throw insertError;
          pairInsertedQuestionIds(
            sectionQuestions as any,
            insertedQuestions as any,
            questionIdMap
          );
        }
      }

      // The marks module travels too — exam default, per-section and
      // per-question overrides. Fail-soft: the copy is already complete.
      await copyScoringSettings(exam.id, newExam.id, sectionIdMap, questionIdMap);

      toast({
        title: "Duplicated",
        description: "Exam duplicated successfully! Redirecting to the new exam...",
      });

      // Navigate to the new exam
      navigate(`/exam/${newExam.id}`);
    } catch (error: any) {
      console.error("Duplicate error:", error);
      toast({
        title: "Error",
        description: error.message || "Failed to duplicate exam",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteExam = () => {
    if (!exam) return;

    if (exam.is_published) {
      toast({
        title: "Cannot Delete Published Exam",
        description: "Please unpublish the exam first to delete it.",
        variant: "destructive",
      });
      return;
    }

    setShowDeleteExamDialog(true);
  };

  const executeDeleteExam = async () => {
    if (!exam) return;

    try {
      setLoading(true);

      // First, get exam_versions for this exam (if they exist)
      const { data: examVersions } = await supabase
        .from("exam_versions" as any)
        .select("id")
        .eq("exam_id", exam.id);

      if (examVersions && examVersions.length > 0) {
        const versionIds = examVersions.map((v: any) => v.id);

        // Delete all exam_attempts that reference these versions
        await supabase
          .from("exam_attempts" as any)
          .delete()
          .in("exam_version_id", versionIds);

        // Delete the exam_versions themselves
        await supabase
          .from("exam_versions" as any)
          .delete()
          .eq("exam_id", exam.id);
      }

      // Get all sections for this exam
      const { data: sections } = await supabase
        .from("sections")
        .select("id")
        .eq("exam_id", exam.id);

      if (sections && sections.length > 0) {
        const sectionIds = sections.map(s => s.id);

        // Delete all responses for attempts on these sections
        const { data: attempts } = await supabase
          .from("attempts")
          .select("id")
          .in("section_id", sectionIds);

        if (attempts && attempts.length > 0) {
          const attemptIds = attempts.map(a => a.id);
          await supabase
            .from("responses")
            .delete()
            .in("attempt_id", attemptIds);
        }

        // Delete all attempts for these sections
        await supabase
          .from("attempts")
          .delete()
          .in("section_id", sectionIds);

        // Delete all parsed_questions for these sections
        await supabase
          .from("parsed_questions")
          .delete()
          .in("section_id", sectionIds);

        // Delete all sections
        await supabase
          .from("sections")
          .delete()
          .eq("exam_id", exam.id);
      }

      // Now delete the exam itself
      const { error } = await supabase
        .from("exams")
        .delete()
        .eq("id", exam.id);

      if (error) throw error;

      toast({
        title: "Deleted",
        description: "Exam deleted successfully",
      });

      navigate("/dashboard?tab=mock");
    } catch (error: any) {
      console.error("Delete error:", error);
      toast({
        title: "Error",
        description: error.message || "Failed to delete exam",
        variant: "destructive",
      });
      setLoading(false);
      setShowDeleteExamDialog(false);
    }
  };

  const handleSectionChange = (newSectionId: string) => {
    // Check for unsaved question changes
    if (isQuestionDirty()) {
      setPendingSectionId(newSectionId);
      setShowUnsavedSectionDialog(true);
      return;
    }

    executeSectionChange(newSectionId);
  };

  const executeSectionChange = (newSectionId: string) => {
    const newSection = sections.find(s => s.id === newSectionId);
    if (newSection) {
      setSection(newSection);
      fetchQuestions(newSection.id);
    }
  };

  const handleDiscardAndSwitchSection = () => {
    // Reset form state
    setEditingQuestionId(null);
    setNewQuestionText("");
    setNewQuestionOptions(["", "", "", ""]); setNewQuestionOptionImages([null, null, null, null]);
    setNewQuestionCorrect("");
    setPassageText("");
    setNewQuestionImages([]);
    setNewQuestionType("single");
    if (pendingSectionId) {
      executeSectionChange(pendingSectionId);
    }
    setPendingSectionId(null);
    setShowUnsavedSectionDialog(false);
  };

  const handleSaveAndSwitchSection = async () => {
    // Same contract as Save & Leave: keep the work, complete or not.
    let success = false;
    if (editingQuestionId) {
      success = await handleUpdateQuestion({ draft: true });
    } else if (hasSavableQuestionDraft()) {
      success = await handleAddQuestion({ draft: true });
    } else {
      success = true; // Nothing typed — switching is safe.
    }

    if (success && pendingSectionId) {
      executeSectionChange(pendingSectionId);
      setPendingSectionId(null);
      setShowUnsavedSectionDialog(false);
    }
  };

  // Section STRUCTURE — add, delete, reorder — is decided in the primary
  // language and mirrored to every twin. A secondary tab may rename (content),
  // nothing else. The buttons are disabled too; these guards are the backstop
  // for a keyboard shortcut, a stale render, or a future call site.
  const refuseStructureOnSecondary = (what: string): boolean => {
    if (!isMultiLang || isPrimaryLanguage) return false;
    const primaryLabel = AVAILABLE_LANGUAGES.find(l => l.code === primaryLanguage)?.label || primaryLanguage;
    toast({
      title: `${what} are managed in the primary language`,
      description: `Switch to ${primaryLabel} to change the paper's structure. Translations can only edit content.`,
      variant: "destructive",
    });
    return true;
  };

  const handleAddSection = async () => {
    if (!exam) return;
    if (refuseStructureOnSecondary("Sections")) return;
    if (addSectionInFlightRef.current) return;
    addSectionInFlightRef.current = true;
    setAddingSection(true);
    try {
      const groupId = crypto.randomUUID();
      const newSortOrder = sections.length;

      // Every section used to be born called "New Section", so a creator who
      // added three and renamed one was left with two rows sharing a name —
      // indistinguishable in this editor, and (until section identity landed)
      // merged into a single row in analytics.
      //
      // The lowest free number rather than sections.length + 1: deleting the
      // middle section of three and adding another would otherwise reissue a
      // name already in use.
      //
      // Scanned over allSections (EVERY language), not the active language's
      // list, because one name is written to every twin below. A creator who
      // translates the Hindi name leaves no "New Section N" on the Hindi tab, so
      // scanning only that tab would restart at 1 and hand the English side a
      // second section with a name it already has — the exact collision this
      // numbering exists to prevent. Twins share a number, so scanning all
      // languages yields the same set as scanning one whenever names are in sync.
      const usedNumbers = new Set(
        allSections
          .map(s => /^New Section (\d+)$/.exec((s.name || "").trim())?.[1])
          .filter(Boolean)
          .map(Number)
      );
      let nextNumber = 1;
      while (usedNumbers.has(nextNumber)) nextNumber++;

      // One name for every language: a translation is renamed deliberately, and
      // starting the twins in sync is what makes an untranslated paper read
      // consistently.
      const newSectionName = `New Section ${nextNumber}`;

      // Create a section for each supported language
      const sectionsToCreate = supportedLanguages.map(lang => ({
        exam_id: exam.id,
        name: newSectionName,
        time_minutes: 60,
        sort_order: newSortOrder,
        language: lang,
        section_group_id: groupId,
      }));

      const { data: newSections, error } = await supabase
        .from("sections")
        .insert(sectionsToCreate)
        .select();

      if (error) throw error;

      const created = newSections || [];
      setAllSections(prev => [...prev, ...created]);

      // Only show the section for the active language
      const activeLangSection = created.find(s => (s as any).language === activeLanguage);
      if (activeLangSection) {
        const updatedSections = [...sections, activeLangSection];
        setSections(updatedSections);
        setSection(activeLangSection);
        fetchQuestions(activeLangSection.id);
      }

      toast({
        title: "Section Added",
        description: isMultiLang ? "New section created for all languages" : "New section created successfully",
      });
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to add section",
        variant: "destructive",
      });
    } finally {
      addSectionInFlightRef.current = false;
      setAddingSection(false);
    }
  };

  const handleLocalUpdateSection = (sectionId: string, updates: Partial<Section>) => {
    setSections(prev => prev.map(s => s.id === sectionId ? { ...s, ...updates } : s));
    setAllSections(prev => prev.map(s => s.id === sectionId ? { ...s, ...updates } : s));
    if (section?.id === sectionId) {
      setSection(prev => prev ? { ...prev, ...updates } : prev);
    }
  };

  const handleUpdateSection = async (sectionId: string, updates: Partial<Section>) => {
    try {
      const { data: updatedSection, error } = await supabase
        .from("sections")
        .update(updates)
        .eq("id", sectionId)
        .select()
        .single();

      if (error) throw error;

      // If time was updated and multi-lang, sync across all language variants
      if (isMultiLang && updates.time_minutes !== undefined) {
        const sectionData = allSections.find(s => s.id === sectionId);
        const groupId = sectionData?.section_group_id;
        if (groupId) {
          const otherSections = allSections.filter(
            s => s.section_group_id === groupId && s.id !== sectionId
          );
          for (const otherSec of otherSections) {
            await supabase
              .from("sections")
              .update({ time_minutes: updates.time_minutes })
              .eq("id", otherSec.id);
          }
          // Update allSections state
          setAllSections(prev => prev.map(s =>
            s.section_group_id === groupId
              ? { ...s, time_minutes: updates.time_minutes! }
              : s
          ));
        }
      }

      const updatedSections = sections.map(s => s.id === sectionId ? updatedSection : s);
      setSections(updatedSections);
      setAllSections(prev => prev.map(s => s.id === sectionId ? updatedSection : s));

      if (section?.id === sectionId) {
        setSection(updatedSection);
      }
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to update section",
        variant: "destructive",
      });
    }
  };

  /**
   * Section navigation mode saves on the spot (no Save button), like the
   * per-section minutes boxes. It is one column on `exams`, so there is
   * nothing to batch, and a creator who flips it then closes the tab should
   * find it flipped.
   *
   * The columns arrive by hand-pasted migration, so a failed write is a real
   * possibility rather than a theoretical one: the local state is rolled back
   * and the creator is told which migration to apply, instead of the switch
   * appearing to stick and silently reverting on reload.
   */
  const handleToggleSectionSwitching = async (next: boolean) => {
    if (!exam || savingNavMode) return;

    // Turning it on with no total set: seed it from the section clocks, which
    // is what the creator has already told us the paper is worth. Sent in the
    // same write so the two settings can never disagree on reload.
    const seedTotal =
      next && totalTimeMinutes == null && sumSectionMinutes(sections) > 0
        ? sumSectionMinutes(sections)
        : undefined;

    const previous = { allow: allowSectionSwitching, total: totalTimeMinutes };
    setAllowSectionSwitching(next);
    if (seedTotal !== undefined) setTotalTimeMinutes(seedTotal);
    // Group-select mode is a locked-mode affordance; whichever way the switch
    // flips, an in-flight selection no longer means what it meant.
    setGroupSelectMode(false);
    setSelectedForGroup([]);
    setSavingNavMode(true);

    const result = await saveNavigationSettings(exam.id, {
      allow_section_switching: next,
      ...(seedTotal !== undefined ? { total_time_minutes: seedTotal } : {}),
    });
    setSavingNavMode(false);

    if (!result.ok) {
      setAllowSectionSwitching(previous.allow);
      setTotalTimeMinutes(previous.total);
      toast({
        title: "Couldn't save section switching",
        description:
          result.reason === "missing-column"
            ? "Apply migration 20260814000000_add_section_navigation_mode.sql, then reload this page."
            : result.message,
        variant: "destructive",
      });
      return;
    }

    setExam((prev) =>
      prev
        ? {
            ...prev,
            allow_section_switching: next,
            total_time_minutes: seedTotal !== undefined ? seedTotal : prev.total_time_minutes,
          }
        : prev
    );
    // A stored Exam Instruction was written for the OLD mode — its timing
    // sentences ("sat in order", "one clock") are now the wrong half of the
    // intro screen. The one place that knows both facts is right here.
    const hasInstructionText = Object.values(examSpecificInstructionTrans).some((text) => text.trim());
    toast({
      title: next ? "Section switching on" : "Section switching off",
      description:
        (next
          ? "Students get one clock for the paper and can move between sections."
          : "Students sit one section at a time, each on its own clock.") +
        (hasInstructionText
          ? " Your Exam Instruction text may describe the old mode — use Generate from exam to rewrite it."
          : ""),
    });
  };

  const handleTotalTimeChange = async (minutes: number | null) => {
    if (!exam || savingNavMode) return;

    const previous = totalTimeMinutes;
    setTotalTimeMinutes(minutes);
    setSavingNavMode(true);
    const result = await saveNavigationSettings(exam.id, { total_time_minutes: minutes });
    setSavingNavMode(false);

    if (!result.ok) {
      setTotalTimeMinutes(previous);
      toast({
        title: "Couldn't save the total time",
        description:
          result.reason === "missing-column"
            ? "Apply migration 20260814000000_add_section_navigation_mode.sql, then reload this page."
            : result.message,
        variant: "destructive",
      });
      return;
    }
    setExam((prev) => (prev ? { ...prev, total_time_minutes: minutes } : prev));
  };

  // ── Timing group handlers ──────────────────────────────────────────────────
  // Structure lives on PRIMARY-language rows only (one copy that cannot drift
  // between languages); these handlers translate active-tab clicks into
  // primary-row writes, all gated on the hand-pasted migration.

  const timingGroupMigrationToast = () =>
    toast({
      title: "Timing groups need a migration",
      description: `Apply migration ${TIMING_GROUPS_MIGRATION}, then reload this page.`,
      variant: "destructive",
    });

  /**
   * The primary-language row that carries a section's grouping. On the primary
   * tab that is the section itself; on a secondary tab, its language twin.
   */
  const primaryTwinId = (sectionId: string): string | null => {
    const s = allSections.find((x) => x.id === sectionId);
    if (!s) return null;
    if (!s.language || s.language === primaryLanguage) return s.id;
    if (!s.section_group_id) return null;
    return (
      allSections.find(
        (x) => x.section_group_id === s.section_group_id && x.language === primaryLanguage
      )?.id ?? null
    );
  };

  /** Mirror a membership write into local state (primary rows carry it). */
  const applyLocalMembership = (primaryIds: string[], groupId: string | null) => {
    const idSet = new Set(primaryIds);
    const patch = (s: Section) => (idSet.has(s.id) ? { ...s, timing_group_id: groupId } : s);
    setAllSections((prev) => prev.map(patch));
    setSections((prev) => prev.map(patch));
  };

  /**
   * Groups that no longer own two primary members are deleted — a pool of one
   * is no pool. `primaryRows` is the caller's post-change picture of the rows,
   * passed explicitly because state setters have not flushed yet.
   */
  const pruneThinGroups = async (
    primaryRows: { id: string; language?: string; timing_group_id?: string | null }[]
  ) => {
    if (timingGroups.length === 0) return;
    const counts = new Map<string, number>();
    for (const s of primaryRows) {
      if (s.language && s.language !== primaryLanguage) continue;
      if (s.timing_group_id) counts.set(s.timing_group_id, (counts.get(s.timing_group_id) || 0) + 1);
    }
    const thin = timingGroups.filter((g) => (counts.get(g.id) || 0) < 2);
    if (thin.length === 0) return;
    for (const g of thin) await deleteTimingGroup(g.id);
    const thinIds = new Set(thin.map((g) => g.id));
    setTimingGroups((prev) => prev.filter((g) => !thinIds.has(g.id)));
    const clear = (s: Section) =>
      s.timing_group_id && thinIds.has(s.timing_group_id) ? { ...s, timing_group_id: null } : s;
    setAllSections((prev) => prev.map(clear));
    setSections((prev) => prev.map(clear));
  };

  const handleCreateGroup = async () => {
    if (!exam || savingGroups) return;
    // Only ids still in THIS tab's list count: a selection can go stale across
    // a language-tab or mode switch, and grouping rows the creator cannot see
    // would defeat both the anchor math and the contiguity invariant.
    const validSelected = selectedForGroup.filter((id) => sections.some((s) => s.id === id));
    if (validSelected.length < 2) return;
    const primaryIds = validSelected
      .map((id) => primaryTwinId(id))
      .filter((id): id is string => Boolean(id));
    if (primaryIds.length < 2) {
      toast({
        title: "Couldn't group these sections",
        description: "Their primary-language rows could not be found.",
        variant: "destructive",
      });
      return;
    }
    setSavingGroups(true);
    try {
      // Contiguity first: members move together, anchored at the first
      // selected row. The new order must actually REACH the database before
      // any membership is written — a group whose members are adjacent only
      // in this tab's memory would split into solo runs on the next reload.
      const selectedSet = new Set(validSelected);
      const anchor = sections.findIndex((s) => selectedSet.has(s.id));
      const members = sections.filter((s) => selectedSet.has(s.id));
      const rest = sections.filter((s) => !selectedSet.has(s.id));
      const reordered = [...rest.slice(0, anchor), ...members, ...rest.slice(anchor)].map(
        (item, index) => ({ ...item, sort_order: index })
      );
      if (reordered.some((s, i) => s.id !== sections[i]?.id)) {
        const orderSaved = await commitSectionOrder(reordered);
        if (!orderSaved) {
          toast({
            title: "Couldn't create the group",
            description: "The new section order didn't save — try again in a moment.",
            variant: "destructive",
          });
          return;
        }
      }

      const result = await createTimingGroup(
        exam.id,
        `Group ${timingGroups.length + 1}`,
        primaryIds,
        // Materialize the pool as the members' current sum: their own minute
        // boxes give way to the group's clock, so the pool must start as a
        // visible, editable number — not an invisible fallback.
        sumSectionMinutes(members)
      );
      if (!result.ok || !result.group) {
        if (result.reason === "missing-migration") timingGroupMigrationToast();
        else
          toast({
            title: "Couldn't create the group",
            description: result.message,
            variant: "destructive",
          });
        return;
      }
      setTimingGroups((prev) => [...prev, result.group!]);
      applyLocalMembership(primaryIds, result.group.id);

      // Donor groups DISSOLVE. Taking a member out of an existing group can
      // leave it thin, split around the new group, or both — and a split
      // group's runs render solo, hiding its Ungroup button while the stale
      // pool waits in the database to resurrect on the next reorder. Deleting
      // the donor row un-groups its remaining members (FK SET NULL), which is
      // the predictable outcome: build a new group from pieces of an old one
      // and the old one is gone, visibly.
      const donorIds = Array.from(
        new Set(
          validSelected
            .map((id) => resolvedGroupIds.get(id))
            .filter((gid): gid is string => Boolean(gid))
        )
      );
      for (const donorId of donorIds) {
        await deleteTimingGroup(donorId);
      }
      if (donorIds.length > 0) {
        const donorSet = new Set(donorIds);
        setTimingGroups((prev) =>
          prev.filter((g) => !donorSet.has(g.id) || g.id === result.group!.id)
        );
        const clear = (s: Section) =>
          s.timing_group_id && donorSet.has(s.timing_group_id) && s.timing_group_id !== result.group!.id
            ? { ...s, timing_group_id: null }
            : s;
        setAllSections((prev) => prev.map(clear));
        setSections((prev) => prev.map(clear));
      }

      setGroupSelectMode(false);
      setSelectedForGroup([]);
      toast({
        title: "Sections grouped",
        description:
          "They now share one clock. Name the group and set its time on its header." +
          (donorIds.length > 0 ? " Their previous group was dissolved." : ""),
      });
    } finally {
      setSavingGroups(false);
    }
  };

  const handleUngroup = async (group: TimingGroupRow) => {
    if (savingGroups) return;
    setSavingGroups(true);
    try {
      const result = await deleteTimingGroup(group.id);
      if (!result.ok) {
        if (result.reason === "missing-migration") timingGroupMigrationToast();
        else
          toast({ title: "Couldn't ungroup", description: result.message, variant: "destructive" });
        return;
      }
      setTimingGroups((prev) => prev.filter((g) => g.id !== group.id));
      const clear = (s: Section) =>
        s.timing_group_id === group.id ? { ...s, timing_group_id: null } : s;
      setAllSections((prev) => prev.map(clear));
      setSections((prev) => prev.map(clear));
      toast({ title: "Ungrouped", description: "Each section keeps its own clock again." });
    } finally {
      setSavingGroups(false);
    }
  };

  const clearGroupNameDraft = (groupId: string) =>
    setGroupNameDrafts((prev) => {
      const next = { ...prev };
      delete next[groupId];
      return next;
    });

  const handleRenameGroup = async (group: TimingGroupRow, rawName: string) => {
    const name = rawName.trim();
    if (!name || name === groupDisplayName(group, activeLanguage)) {
      clearGroupNameDraft(group.id);
      return;
    }
    // The primary tab renames the group itself; any other tab translates it.
    // Translations merge over a FRESH copy of the row, not this tab's state:
    // name_translations is one jsonb column, and spreading a stale snapshot
    // would silently delete every translation written since this page loaded.
    let patch: Partial<Pick<TimingGroupRow, "name" | "name_translations">>;
    if (isPrimaryLanguage) {
      patch = { name };
    } else {
      const fresh = exam
        ? (await fetchTimingGroups(exam.id)).find((g) => g.id === group.id) ?? group
        : group;
      patch = { name_translations: { ...(fresh.name_translations || {}), [activeLanguage]: name } };
    }
    const result = await updateTimingGroup(group.id, patch);
    if (!result.ok || !result.group) {
      if (result.reason === "missing-migration") timingGroupMigrationToast();
      else
        toast({
          title: "Couldn't rename the group",
          description: result.message,
          variant: "destructive",
        });
      // The draft stays: the typed name is the creator's work, and clearing it
      // on a failed write would snap the field back and lose it.
      return;
    }
    setTimingGroups((prev) => prev.map((g) => (g.id === group.id ? result.group! : g)));
    clearGroupNameDraft(group.id);
  };

  const handleGroupPoolChange = async (group: TimingGroupRow, minutes: number | null) => {
    const next = minutes && minutes > 0 ? Math.floor(minutes) : null;
    if (next === (group.time_minutes ?? null)) return;
    const result = await updateTimingGroup(group.id, { time_minutes: next });
    if (!result.ok || !result.group) {
      if (result.reason === "missing-migration") timingGroupMigrationToast();
      else
        toast({
          title: "Couldn't save the group's time",
          description: result.message,
          variant: "destructive",
        });
      return;
    }
    setTimingGroups((prev) => prev.map((g) => (g.id === group.id ? result.group! : g)));
  };

  const handleDeleteSectionClick = (sectionId: string) => {
    setDeleteSectionId(sectionId);
    setShowDeleteDialog(true);
    // Issue 32: attempts hang off sections with ON DELETE CASCADE, so this
    // button is the one action on the platform that physically erases student
    // results. Count who gets hit — across every language twin, since the
    // delete below removes them all — and put the number in the dialog. One
    // head-count query, only when the dialog opens; null renders as the quiet
    // no-students dialog (never block a delete on a failed count).
    setDeleteImpactCount(null);
    (async () => {
      try {
        const target = allSections.find((s) => s.id === sectionId);
        const twinIds = (target?.section_group_id
          ? allSections.filter((s) => s.section_group_id === target.section_group_id)
          : allSections.filter((s) => s.id === sectionId)
        ).map((s) => s.id);
        if (twinIds.length === 0) return;
        const { count, error } = await supabase
          .from("attempts")
          .select("id", { count: "exact", head: true })
          .in("section_id", twinIds);
        if (!error) setDeleteImpactCount(count ?? 0);
      } catch {
        // Unknown impact reads as the plain dialog — same as before this fix.
      }
    })();
  };

  const handleConfirmDeleteSection = async () => {
    if (!deleteSectionId) return;
    if (refuseStructureOnSecondary("Sections")) {
      setDeleteSectionId(null);
      return;
    }

    try {
      // Find the section's group_id to delete across all languages
      const sectionData = allSections.find(s => s.id === deleteSectionId);
      const groupId = sectionData?.section_group_id;

      let remainingAll: Section[];
      if (isMultiLang && groupId) {
        // Delete all sections with this group_id (all language variants)
        const { error } = await supabase
          .from("sections")
          .delete()
          .eq("section_group_id", groupId);

        if (error) throw error;

        // Update allSections
        remainingAll = allSections.filter(s => s.section_group_id !== groupId);
        setAllSections(prev => prev.filter(s => s.section_group_id !== groupId));
      } else {
        const { error } = await supabase
          .from("sections")
          .delete()
          .eq("id", deleteSectionId);

        if (error) throw error;

        remainingAll = allSections.filter(s => s.id !== deleteSectionId);
        setAllSections(prev => prev.filter(s => s.id !== deleteSectionId));
      }

      // A deleted member can leave its timing group with one section — no pool.
      await pruneThinGroups(remainingAll);

      const updatedSections = sections.filter(s => s.id !== deleteSectionId);
      setSections(updatedSections);

      if (section?.id === deleteSectionId) {
        const nextSection = updatedSections[0] ?? null;
        setSection(nextSection);
        if (nextSection) {
          fetchQuestions(nextSection.id);
        } else {
          setQuestions([]);
        }
      }

      toast({
        title: "Deleted",
        description: isMultiLang ? "Section removed from all languages" : "Section removed successfully",
      });
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to delete section",
        variant: "destructive",
      });
    } finally {
      setShowDeleteDialog(false);
      setDeleteSectionId(null);
    }
  };

  // `draft` = save the editor's current state even when it is incomplete.
  // Used by Save, Save & Leave and section switching so unfinished work is never
  // thrown away; the explicit "Add Question" button stays strict so the author
  // still gets told what is missing while their attention is on the question.
  // Publishing enforces the full set of rules either way — PublishExamDialog.
  const handleAddQuestion = async (opts?: { draft?: boolean }) => {
    if (!section) return false;
    if (refuseStructureOnSecondary("Questions")) return false;
    const draft = opts?.draft === true;

    const strippedPassageText = passageText ? passageText.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim() : '';
    const hasPassageContent = strippedPassageText !== '' || (passageImage !== null && passageImage !== '');

    // Validate passage content for passage-based questions
    if (questionFormat === "passage" && !draft) {
      if (!hasPassageContent) {
        toast({
          title: "Missing Passage Content",
          description: "For passage-based questions, please provide either passage text or a passage image.",
          variant: "destructive",
        });
        return false;
      }
    }

    // Shared validation for Direct Upload and PDF Snipper
    // Validate that at least question text or image is provided
    // Strip HTML tags to check for actual text content (rich text editors may leave empty HTML)
    const strippedText = newQuestionText ? newQuestionText.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim() : '';
    const hasQuestionText = strippedText !== '';
    const hasQuestionImages = newQuestionImages && newQuestionImages.length > 0;
    // On a draft save, an option or a passage is content enough to keep the row.
    const hasAnyOption = newQuestionOptions.some(
      (opt, i) => !isRichTextEmpty(opt) || !!newQuestionOptionImages[i]
    );
    const hasDraftContent = hasAnyOption || (questionFormat === "passage" && hasPassageContent);
    if (!hasQuestionText && !hasQuestionImages && !(draft && hasDraftContent)) {
      toast({
        title: "Missing Question Content",
        description: "Please provide either question text or an image before saving.",
        variant: "destructive",
      });
      return false;
    }

    // Validate that correct answer is provided
    const hasCorrectAnswer = Array.isArray(newQuestionCorrect)
      ? newQuestionCorrect.length > 0
      : newQuestionCorrect !== null && newQuestionCorrect !== undefined && newQuestionCorrect.toString().trim() !== "";

    if (!hasCorrectAnswer && !draft) {
      toast({
        title: "Missing Answer",
        description: "Please specify the correct answer before saving the question.",
        variant: "destructive",
      });
      return false;
    }

    // Validate options for single/multi choice questions.
    // An option counts as "filled" when it has text OR an attached image —
    // image-only options are the whole point of figure questions.
    let keptOptionIdx: number[] = [];
    let isDangling: (v: any) => boolean = () => false;
    if (newQuestionType === "single" || newQuestionType === "multi") {
      keptOptionIdx = newQuestionOptions
        .map((_, i) => i)
        .filter((i) => !isRichTextEmpty(newQuestionOptions[i]) || !!newQuestionOptionImages[i]);
      if (keptOptionIdx.length < 2 && !draft) {
        toast({
          title: "Missing Options",
          description: "Please add at least 2 options (text or image) for a choice-type question.",
          variant: "destructive",
        });
        return false;
      }
      // Dropping blank rows shifts indices — the correct answer must survive.
      const kept = new Set(keptOptionIdx.map(String));
      isDangling = (v: any) => /^\d+$/.test(String(v)) && !kept.has(String(v));
      const correctVals = Array.isArray(newQuestionCorrect) ? newQuestionCorrect : [newQuestionCorrect];
      const dangling = correctVals.some(isDangling);
      if (dangling && !draft) {
        toast({
          title: "Correct Answer Points to an Empty Option",
          description: "The selected correct option has no text or image. Fill it in or pick another.",
          variant: "destructive",
        });
        return false;
      }
    }

    try {
      // Remap index-based correct answers onto the filtered option order.
      const idxMap = new Map(keptOptionIdx.map((oldI, newI) => [String(oldI), String(newI)]));
      const remapCorrect = (v: any) => (idxMap.has(String(v)) ? idxMap.get(String(v)) : v);
      // A draft may point its answer at an option that was left blank and is
      // therefore about to be dropped. Store no key rather than an index into
      // nothing — a stale index would grade every candidate wrong in silence,
      // whereas an empty key is exactly what the publish gate looks for.
      const remappedCorrect =
        (newQuestionType === "single" || newQuestionType === "multi")
          ? (Array.isArray(newQuestionCorrect)
              ? newQuestionCorrect.filter((v) => !isDangling(v)).map(remapCorrect)
              : (isDangling(newQuestionCorrect) ? "" : remapCorrect(newQuestionCorrect)))
          : newQuestionCorrect;

      // Prepare question data with proper defaults
      const newQuestion: any = {
        section_id: section.id,
        q_no: questions.length + 1,
        text: (questionFormat === "passage" && (passageText || passageImage))
          ? `<div class="passage-section">${passageImage ? `<img src="${passageImage}" class="passage-image mb-4 w-full h-auto rounded-lg" />` : ""}${passageText}</div><div class="question-section">${newQuestionText || ""}</div>`
          : (newQuestionText || ""),
        answer_type: newQuestionType,
        image_urls: newQuestionImages,
        image_url: newQuestionImages[0] ?? null,
        correct_answer: remappedCorrect,
        requires_review: false,
        is_excluded: false,
        is_finalized: true
      };

      // Only include options for choice-type questions
      if (newQuestionType === "single" || newQuestionType === "multi") {
        newQuestion.options = keptOptionIdx.map((i) => newQuestionOptions[i]);
        const keptImages = keptOptionIdx.map((i) => newQuestionOptionImages[i] ?? null);
        if (keptImages.some(Boolean)) {
          // BLOCK the save rather than silently dropping pictures — an
          // image-only option stored as blank text would show students an
          // empty answer button.
          if (!(await tableHasColumn("parsed_questions", "option_image_urls"))) {
            toast({
              title: "Database update needed for option images",
              description:
                "Run migration 20260731000000_option_image_urls.sql in the Supabase SQL editor, reload, and save again.",
              variant: "destructive",
            });
            return false;
          }
          newQuestion.option_image_urls = keptImages;
        }
      }

      const { data, error } = await supabase
        .from("parsed_questions")
        .insert({
          ...newQuestion,
          question_group_id: isMultiLang ? crypto.randomUUID() : null,
        })
        .select()
        .single();

      if (error) {
        console.error("Database error:", error);
        throw error;
      }

      setQuestions([...questions, data]);

      // Multi-language sync: one empty placeholder per sibling-language section,
      // linked by question_group_id. Shared helper — the same placeholder the
      // AI add and ManualFixEditor now create, so a question born anywhere
      // exists in every language. `data` is the row just inserted, so its
      // options/answer key are already the REMAPPED values the placeholder must
      // mirror (see lib/questionTwins.ts).
      if (isMultiLang && section.section_group_id) {
        const siblingIds = allSections
          .filter(s => s.section_group_id === section.section_group_id && s.id !== section.id)
          .map(s => s.id);
        await createTwinPlaceholders(data as any, siblingIds);
      }

      // Reset form
      setNewQuestionText("");
      setNewQuestionImages([]); // Updated
      setNewQuestionCorrect("");

      setPassageText("");
      setPassageImage(null);
      setNewQuestionOptions(["", "", "", ""]); setNewQuestionOptionImages([null, null, null, null]);

      toast({
        title: "Success",
        description: isMultiLang ? "Question added — placeholder created in other languages" : "Question added successfully",
      });
      return true;
    } catch (error: any) {
      console.error("Error adding question:", error);
      toast({
        title: "Error",
        description: error.message || "Failed to add question",
        variant: "destructive",
      });
      return false;
    }
  };

  const handleDeleteQuestionClick = (id: string) => {
    setDeleteQuestionId(id);
    setShowDeleteQuestionDialog(true);
  };

  const handleConfirmDeleteQuestion = async () => {
    if (!deleteQuestionId) return;
    if (refuseStructureOnSecondary("Questions")) {
      setDeleteQuestionId(null);
      return;
    }

    try {
      // Find the question to get its q_no for cross-language deletion
      const questionToDelete = questions.find(q => q.id === deleteQuestionId);
      const qNo = questionToDelete?.q_no;

      const { error } = await supabase
        .from("parsed_questions")
        .delete()
        .eq("id", deleteQuestionId);

      if (error) throw error;

      // Multi-language sync: delete the corresponding question in sibling sections
      if (isMultiLang && section?.section_group_id && questionToDelete) {
        const groupId = (questionToDelete as any).question_group_id;
        if (groupId) {
          // Use question_group_id for reliable cross-language deletion
          const siblingGroupSections = allSections.filter(
            s => s.section_group_id === section.section_group_id && s.id !== section.id
          );
          const sibSectionIds = siblingGroupSections.map(s => s.id);
          if (sibSectionIds.length > 0) {
            await supabase
              .from("parsed_questions")
              .delete()
              .eq("question_group_id", groupId)
              .in("section_id", sibSectionIds);
          }
        } else if (qNo) {
          // Fallback for legacy questions without question_group_id
          const siblingGroupSections = allSections.filter(
            s => s.section_group_id === section.section_group_id && s.id !== section.id
          );
          for (const sibSec of siblingGroupSections) {
            const { data: sibQuestions } = await supabase
              .from("parsed_questions")
              .select("id")
              .eq("section_id", sibSec.id)
              .eq("q_no", qNo);
            if (sibQuestions && sibQuestions.length > 0) {
              await supabase
                .from("parsed_questions")
                .delete()
                .eq("id", sibQuestions[0].id);
            }
          }
        }
      }

      setQuestions(questions.filter(q => q.id !== deleteQuestionId));
      toast({
        title: "Deleted",
        description: isMultiLang ? "Question removed from all languages" : "Question removed successfully",
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to delete question",
        variant: "destructive",
      });
    } finally {
      setShowDeleteQuestionDialog(false);
      setDeleteQuestionId(null);
    }
  };

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const saveQuestionOrder = async (updatedQuestions: Question[]) => {
    try {
      const updates = updatedQuestions.map((q: any) => ({
        id: q.id,
        section_id: q.section_id,
        q_no: q.q_no,
        text: q.text,
        options: q.options,
        answer_type: q.answer_type,
        image_url: q.image_url,
        image_urls: q.image_urls, // Added
        correct_answer: q.correct_answer,
        requires_review: q.requires_review,
        is_excluded: q.is_excluded,
        is_finalized: q.is_finalized,
        question_group_id: q.question_group_id,
      }));

      const { error } = await supabase.from('parsed_questions').upsert(updates);
      if (error) {
        console.error("Failed to save order:", error);
        toast({
          title: "Warning",
          description: "Visual order updated, but failed to save to server.",
          variant: "destructive"
        });
      }
    } catch (e) {
      console.error("Error saving order:", e);
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (refuseStructureOnSecondary("Questions")) return;

    if (over && active.id !== over.id) {
      setQuestions((items) => {
        const oldIndex = items.findIndex((item) => item.id === active.id);
        const newIndex = items.findIndex((item) => item.id === over.id);

        const newItems = arrayMove(items, oldIndex, newIndex);

        // Update q_no for all items
        const updatedItems = newItems.map((item, index) => ({
          ...item,
          q_no: index + 1,
        }));

        saveQuestionOrder(updatedItems);

        // Multi-language sync: reorder questions in sibling sections
        if (isMultiLang && section?.section_group_id) {
          syncQuestionReorderToSiblings(items, oldIndex, newIndex);
        }

        return updatedItems;
      });
    }
  };

  // Sync question reorder to sibling language sections
  const syncQuestionReorderToSiblings = async (currentItems: Question[], oldIndex: number, newIndex: number) => {
    if (!section?.section_group_id) return;
    try {
      const siblingGroupSections = allSections.filter(
        s => s.section_group_id === section.section_group_id && s.id !== section.id
      );

      for (const sibSec of siblingGroupSections) {
        // Fetch sibling questions ordered by q_no
        const { data: sibQuestions } = await supabase
          .from("parsed_questions")
          .select("id, q_no")
          .eq("section_id", sibSec.id)
          .order("q_no", { ascending: true });

        if (sibQuestions && sibQuestions.length > 0) {
          // Apply the same reorder
          const reorderedSibQuestions = arrayMove(sibQuestions, oldIndex, newIndex);
          const updates = reorderedSibQuestions.map((q, idx) => ({
            id: q.id,
            q_no: idx + 1,
          }));

          for (const upd of updates) {
            await supabase
              .from("parsed_questions")
              .update({ q_no: upd.q_no })
              .eq("id", upd.id);
          }
        }
      }
    } catch (err) {
      console.error("Error syncing question reorder to siblings:", err);
    }
  };

  const saveSectionOrder = async (updatedSections: Section[]): Promise<boolean> => {
    try {
      const updates = updatedSections.map((s) => ({
        id: s.id,
        exam_id: s.exam_id,
        name: s.name,
        time_minutes: s.time_minutes,
        pdf_url: s.pdf_url,
        sort_order: s.sort_order,
        language: s.language,
        section_group_id: s.section_group_id,
      }));

      const { error } = await supabase.from('sections').upsert(updates);
      if (error) {
        console.error("Failed to save section order:", error);
        toast({
          title: "Warning",
          description: "Visual order updated, but failed to save to server.",
          variant: "destructive"
        });
        return false;
      }
      return true;
    } catch (e) {
      console.error("Error saving section order:", e);
      return false;
    }
  };

  const handleSectionDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (refuseStructureOnSecondary("Sections")) return;
    if (over && active.id !== over.id) {
      if (isMultiLang) {
        // Ask for confirmation to reorder across all languages
        setPendingSectionReorder(event);
      } else {
        processSectionReorder(event);
      }
    }
  };

  /**
   * Apply a new active-language order to state and the database. Multi-lang
   * exams fan the sort_order out across language twins via section_group_id.
   * Functional state updates on allSections, so a membership patch applied in
   * the same handler is never clobbered by a stale closure. Returns whether
   * the order actually REACHED the database — callers about to build on the
   * new order (group creation) must not proceed on a local-only reorder.
   */
  const commitSectionOrder = async (updatedItems: Section[]): Promise<boolean> => {
    // Instantly update the visual UI
    setSections(updatedItems);

    if (isMultiLang) {
      // Map group IDs to new sort_order from the currently active language sections
      const groupOrderMap = new Map(updatedItems.map(s => [s.section_group_id, s.sort_order]));

      setAllSections((prev) => prev.map(s =>
        s.section_group_id && groupOrderMap.has(s.section_group_id)
          ? { ...s, sort_order: groupOrderMap.get(s.section_group_id)! }
          : s
      ));

      // saveSectionOrder writes a fixed column list (no timing_group_id), so a
      // stale membership value in this closure cannot reach the database.
      const sectionsToUpdateDb = allSections
        .filter(s => s.section_group_id && groupOrderMap.has(s.section_group_id))
        .map(s => ({ ...s, sort_order: groupOrderMap.get(s.section_group_id!)! }));
      return saveSectionOrder(sectionsToUpdateDb as Section[]);
    } else {
      setAllSections(prev => prev.map(s => {
        const updated = updatedItems.find(ui => ui.id === s.id);
        return updated ? { ...s, sort_order: updated.sort_order } : s;
      }));
      return saveSectionOrder(updatedItems);
    }
  };

  const processSectionReorder = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over) return;

    // Calculate new order synchronously using the current sections state
    const oldIndex = sections.findIndex((item) => item.id === active.id);
    const newIndex = sections.findIndex((item) => item.id === over.id);

    const newItems = arrayMove(sections, oldIndex, newIndex);

    const updatedItems = newItems.map((item, index) => ({
      ...item,
      sort_order: index,
    }));

    await commitSectionOrder(updatedItems);

    if (isMultiLang) {
      toast({
        title: "Sections Reordered",
        description: "Section order synced across all languages.",
      });
    }

    // Timing groups are contiguous runs, and a drag can break that in exactly
    // two ways, each with one predictable repair: dropped strictly INSIDE a
    // group → join it; a member dragged clean away → leave it.
    //
    // Locked mode ONLY. While whole-paper switching is on the groups are
    // dormant and their containers hidden — a drag then would silently rewrite
    // and prune structure the creator cannot even see. Dormant groups sleep
    // untouched, exactly like the per-section minutes do.
    if (!allowSectionSwitching) {
      const change = membershipChangeAfterReorder(updatedItems, String(active.id), resolvedGroupIds);
      if (change) {
        const primaryId = primaryTwinId(change.sectionId);
        if (primaryId) {
          const result = await setTimingGroupMembership([primaryId], change.timingGroupId);
          if (result.ok) {
            applyLocalMembership([primaryId], change.timingGroupId);
            const joined = change.timingGroupId
              ? timingGroups.find((g) => g.id === change.timingGroupId)
              : null;
            toast({
              title: change.timingGroupId ? "Added to group" : "Removed from group",
              description: change.timingGroupId
                ? `${sections.find((s) => s.id === change.sectionId)?.name ?? "The section"} now shares ${
                    joined ? groupDisplayName(joined, activeLanguage) : "the group"
                  }'s clock.`
                : "The dragged section keeps its own clock now.",
            });
            // EVERY membership change can thin a group: a leave thins the
            // group left, and a join thins the DONOR group the dragged member
            // came from. Prune with the post-change picture of the rows.
            await pruneThinGroups(
              allSections.map((s) =>
                s.id === primaryId ? { ...s, timing_group_id: change.timingGroupId } : s
              )
            );
          }
        }
      }
    }

    setPendingSectionReorder(null);
  };

  const handleEditQuestion = (question: Question) => {
    setEditingQuestionId(question.id);
    const text = question.text || "";
    const passageMatch = text.match(/<div class="passage-section">([\s\S]*?)<\/div><div class="question-section">([\s\S]*?)<\/div>/);

    if (passageMatch) {
      setQuestionFormat("passage");
      const fullPassageContent = passageMatch[1];
      const imgMatch = fullPassageContent.match(/<img src="([^"]+)" class="passage-image[^>]*" \/>/);

      if (imgMatch) {
        setPassageImage(imgMatch[1]);
        // Remove the image tag from the text displayed in the editor
        setPassageText(fullPassageContent.replace(imgMatch[0], ""));
      } else {
        setPassageImage(null);
        setPassageText(fullPassageContent);
      }
      setNewQuestionText(passageMatch[2]);
    } else {
      setQuestionFormat("standard");
      setPassageText("");
      setPassageImage(null);
      setNewQuestionText(text);
    }
    setNewQuestionType(question.answer_type);
    // What the student sees, so a picture held only in the legacy image_url
    // (image_urls = []) shows up here and can be replaced or removed.
    setNewQuestionImages(questionImageList(question));
    setNewQuestionCorrect(question.correct_answer);

    if (question.answer_type === "single" || question.answer_type === "multi") {
      const opts = Array.isArray(question.options) ? question.options : ["", "", "", ""];
      setNewQuestionOptions(opts);
      // Populate aligned per-option images (pad/truncate to the option count).
      const imgs = Array.isArray(question.option_image_urls) ? question.option_image_urls : [];
      setNewQuestionOptionImages(opts.map((_: string, i: number) => imgs[i] ?? null));
    } else {
      // Numeric/text question: clear any leftovers from the previously edited
      // question, or a later type switch to single/multi would inherit them.
      setNewQuestionOptions(["", "", "", ""]);
      setNewQuestionOptionImages([null, null, null, null]);
    }

    // Scroll to the question fields themselves, not the card's top (which
    // puts the PDF snipper in view instead, above the fold).
    setTimeout(() => {
      questionDetailsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 100);
  };

  // See handleAddQuestion for what `draft` means: persist the current state,
  // incomplete or not. Publishing is the gate that demands completeness.
  const handleUpdateQuestion = async (opts?: { draft?: boolean }) => {
    if (!editingQuestionId || !section) return false;
    const draft = opts?.draft === true;

    // Validate passage content for passage-based questions
    if (questionFormat === "passage" && !draft) {
      const strippedPassageText = passageText ? passageText.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim() : '';
      const hasPassageText = strippedPassageText !== '';
      const hasPassageImage = passageImage !== null && passageImage !== '';

      if (!hasPassageText && !hasPassageImage) {
        toast({
          title: "Missing Passage Content",
          description: "For passage-based questions, please provide either passage text or a passage image.",
          variant: "destructive",
        });
        return false;
      }
    }

    // Shared validation for Direct Upload and PDF Snipper
    // Validate that at least question text or image is provided
    // Strip HTML tags to check for actual text content (rich text editors may leave empty HTML)
    const strippedText = newQuestionText ? newQuestionText.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim() : '';
    const hasQuestionText = strippedText !== '';
    const hasQuestionImages = newQuestionImages && newQuestionImages.length > 0;
    // A draft may legitimately have nothing but options typed so far. It may
    // also have nothing at all — an existing row the author blanked out — and
    // that still saves, because refusing would trap them on the page.
    if (!hasQuestionText && !hasQuestionImages && !draft) {
      toast({
        title: "Missing Question Content",
        description: "Please provide either question text or an image before saving.",
        variant: "destructive",
      });
      return false;
    }

    // Validate that correct answer is provided
    const hasCorrectAnswer = Array.isArray(newQuestionCorrect)
      ? newQuestionCorrect.length > 0
      : newQuestionCorrect !== null && newQuestionCorrect !== undefined && newQuestionCorrect.toString().trim() !== "";

    if (!hasCorrectAnswer && !draft) {
      toast({
        title: "Missing Answer",
        description: "Please specify the correct answer before updating the question.",
        variant: "destructive",
      });
      return false;
    }

    // Validate options for single/multi choice questions.
    // Text OR an attached image counts as "filled" (figure questions).
    let keptOptionIdx: number[] = [];
    let isDangling: (v: any) => boolean = () => false;
    if (newQuestionType === "single" || newQuestionType === "multi") {
      keptOptionIdx = newQuestionOptions
        .map((_, i) => i)
        .filter((i) => !isRichTextEmpty(newQuestionOptions[i]) || !!newQuestionOptionImages[i]);
      if (keptOptionIdx.length < 2 && !draft) {
        toast({
          title: "Missing Options",
          description: "Please add at least 2 options (text or image) for a choice-type question.",
          variant: "destructive",
        });
        return false;
      }
      if (!isMultiLang || isPrimaryLanguage) {
        const kept = new Set(keptOptionIdx.map(String));
        isDangling = (v: any) => /^\d+$/.test(String(v)) && !kept.has(String(v));
        const correctVals = Array.isArray(newQuestionCorrect) ? newQuestionCorrect : [newQuestionCorrect];
        const dangling = correctVals.some(isDangling);
        if (dangling && !draft) {
          toast({
            title: "Correct Answer Points to an Empty Option",
            description: "The selected correct option has no text or image. Fill it in or pick another.",
            variant: "destructive",
          });
          return false;
        }
      }
    }

    try {
      const idxMap = new Map(keptOptionIdx.map((oldI, newI) => [String(oldI), String(newI)]));
      const remapCorrect = (v: any) => (idxMap.has(String(v)) ? idxMap.get(String(v)) : v);

      const updateData: any = {
        text: (questionFormat === "passage" && (passageText || passageImage))
          ? `<div class="passage-section">${passageImage ? `<img src="${passageImage}" class="passage-image mb-4 w-full h-auto rounded-lg" />` : ""}${passageText}</div><div class="question-section">${newQuestionText || ""}</div>`
          : (newQuestionText || ""),
        image_urls: newQuestionImages,
        // Kept in step: the simulator, review page and admin views fall back
        // to image_url, so leaving it alone kept the OLD picture on screen.
        image_url: newQuestionImages[0] ?? null,
      };

      // Only save structural fields when editing in primary language
      if (!isMultiLang || isPrimaryLanguage) {
        updateData.answer_type = newQuestionType;
        // Answers pointing at options that were left blank (and are therefore
        // dropped below) are cleared rather than stored as stale indices — an
        // empty key is what the publish gate flags; a wrong index grades every
        // candidate wrong without a word.
        updateData.correct_answer =
          (newQuestionType === "single" || newQuestionType === "multi")
            ? (Array.isArray(newQuestionCorrect)
                ? newQuestionCorrect.filter((v) => !isDangling(v)).map(remapCorrect)
                : (isDangling(newQuestionCorrect) ? "" : remapCorrect(newQuestionCorrect)))
            : newQuestionCorrect;
      }

      if (newQuestionType === "single" || newQuestionType === "multi") {
        if (!isMultiLang || isPrimaryLanguage) {
          // Primary: save full options (structural change) + aligned images.
          updateData.options = keptOptionIdx.map((i) => newQuestionOptions[i]);
          const keptImages = keptOptionIdx.map((i) => newQuestionOptionImages[i] ?? null);
          const supportsOptImgs = await tableHasColumn("parsed_questions", "option_image_urls");
          if (keptImages.some(Boolean) && !supportsOptImgs) {
            toast({
              title: "Database update needed for option images",
              description:
                "Run migration 20260731000000_option_image_urls.sql in the Supabase SQL editor, reload, and save again.",
              variant: "destructive",
            });
            return false;
          }
          if (supportsOptImgs) {
            // Written even when all-null so removing a picture actually clears it.
            updateData.option_image_urls = keptImages.some(Boolean) ? keptImages : null;
          }
        } else {
          // Secondary: save option TEXT only (same count, translated content)
          updateData.options = newQuestionOptions;
        }
      }

      const { data, error } = await supabase
        .from("parsed_questions")
        .update(updateData)
        .eq("id", editingQuestionId)
        .select()
        .single();

      if (error) {
        console.error("Database error:", error);
        throw error;
      }

      // Language-independent fields, mirrored onto the sibling-language rows.
      //
      // Figures are obvious: a picture is a picture. The ANSWER KEY belongs here
      // for the same reason and was missing — it is a set of option INDICES, so
      // it means the same thing in every translation. Without it a corrected key
      // applied only to the language being edited, while compute_attempt_marks
      // went on grading each student against their OWN row: right answer, marked
      // wrong, with nothing on screen suggesting the languages disagree.
      //
      // The quick "set correct answer" control on this page already did this;
      // the full editor did not, so whether a fix reached translations depended
      // on which control the creator happened to use.
      //
      // Only under `!isMultiLang || isPrimaryLanguage`, which is also the only
      // branch that puts correct_answer into updateData at all: the primary
      // language owns the key, and pushing a translation's copy back over it
      // would be the same bug pointing the other way.
      if (
        (!isMultiLang || isPrimaryLanguage) &&
        (newQuestionType === "single" || newQuestionType === "multi") &&
        (data as any)?.question_group_id
      ) {
        const siblingUpdate: Record<string, any> = {};
        if (Object.prototype.hasOwnProperty.call(updateData, "option_image_urls")) {
          siblingUpdate.option_image_urls = updateData.option_image_urls;
        }
        if (Object.prototype.hasOwnProperty.call(updateData, "correct_answer")) {
          siblingUpdate.correct_answer = updateData.correct_answer;
        }

        if (Object.keys(siblingUpdate).length > 0) {
          const { error: siblingError } = await supabase
            .from("parsed_questions")
            .update(siblingUpdate as any)
            .eq("question_group_id", (data as any).question_group_id)
            .neq("id", editingQuestionId);

          // The edited row IS saved by this point. Swallowing this would leave
          // the languages disagreeing about the answer, which is precisely what
          // this block exists to prevent, so it has to be said out loud.
          if (siblingError) {
            toast({
              title: "Saved, but not copied to the other languages",
              description:
                "The other languages still hold the previous answer. Open this question again and save it once more.",
              variant: "destructive",
            });
          }
        }
      }

      setQuestions(questions.map(q => q.id === editingQuestionId ? data : q));

      // Reset form
      setEditingQuestionId(null);
      setNewQuestionText("");
      setNewQuestionType("single");
      setNewQuestionOptions(["", "", "", ""]); setNewQuestionOptionImages([null, null, null, null]);
      setNewQuestionImages([]); // Updated
      setNewQuestionCorrect("");

      setPassageText("");
      setPassageImage(null);

      toast({
        title: "Success",
        description: "Question updated successfully",
      });
      return true;
    } catch (error: any) {
      console.error("Error updating question:", error);
      toast({
        title: "Error",
        description: error.message || "Failed to update question",
        variant: "destructive",
      });
      return false;
    }
  };

  const handleCancelEdit = () => {
    setEditingQuestionId(null);
    setNewQuestionText("");
    setNewQuestionType("single");
    setNewQuestionOptions(["", "", "", ""]); setNewQuestionOptionImages([null, null, null, null]);
    setNewQuestionImages([]);
    setNewQuestionCorrect("");
    setNewQuestionCorrect("");
    setPassageText("");
    setPassageImage(null);
  };

  // ── Inline correct-answer editing (from the expanded question view) ──
  const startInlineAnswerEdit = (q: Question) => {
    setInlineAnswerQuestionId(q.id);
    if (q.answer_type === "multi") {
      setInlineAnswerDraft(Array.isArray(q.correct_answer) ? q.correct_answer.map(String) : []);
    } else {
      setInlineAnswerDraft(
        q.correct_answer === null || q.correct_answer === undefined ? "" : String(q.correct_answer)
      );
    }
  };

  const cancelInlineAnswerEdit = () => {
    setInlineAnswerQuestionId(null);
    setInlineAnswerDraft("");
  };

  const toggleInlineMultiAnswer = (idx: number) => {
    const idxStr = String(idx);
    setInlineAnswerDraft(prev => {
      const arr = Array.isArray(prev) ? [...prev] : [];
      return arr.includes(idxStr) ? arr.filter(v => v !== idxStr) : [...arr, idxStr];
    });
  };

  const saveInlineAnswer = async (q: Question) => {
    const hasAnswer = Array.isArray(inlineAnswerDraft)
      ? inlineAnswerDraft.length > 0
      : inlineAnswerDraft !== null && inlineAnswerDraft !== undefined && String(inlineAnswerDraft).trim() !== "";

    if (!hasAnswer) {
      toast({
        title: "Missing Answer",
        description: "Please choose or enter a correct answer.",
        variant: "destructive",
      });
      return;
    }

    setSavingInlineAnswer(true);
    try {
      const { data, error } = await supabase
        .from("parsed_questions")
        .update({ correct_answer: inlineAnswerDraft })
        .eq("id", q.id)
        .select()
        .single();

      if (error) throw error;

      setQuestions(prev => prev.map(x => (x.id === q.id ? data : x)));

      // Multi-language sync: correct answer is index-based and shared across languages
      if (isMultiLang && (q as any).question_group_id) {
        await supabase
          .from("parsed_questions")
          .update({ correct_answer: inlineAnswerDraft })
          .eq("question_group_id", (q as any).question_group_id)
          .neq("id", q.id);
      }

      toast({
        title: "Saved",
        description: "Correct answer updated.",
      });
      setInlineAnswerQuestionId(null);
      setInlineAnswerDraft("");
    } catch (error: any) {
      console.error("Error updating correct answer:", error);
      toast({
        title: "Error",
        description: error.message || "Failed to update correct answer",
        variant: "destructive",
      });
    } finally {
      setSavingInlineAnswer(false);
    }
  };

  /**
   * Save a correct-answer edit made from the Answer Key dialog.
   *
   * Mirrors saveInlineAnswer's persistence exactly — the value is stored as the
   * option INDEX for a choice question, and a multi-language paper's index-based
   * key is fanned out to the question's language twins — but it returns the
   * fresh row so the dialog can update its own list without re-reading, and it
   * keeps the open section's editor in step when it happens to hold the row.
   */
  const saveAnswerKeyAnswer = async (
    questionId: string,
    questionGroupId: string | null | undefined,
    value: string | string[],
  ) => {
    const { data, error } = await supabase
      .from("parsed_questions")
      .update({ correct_answer: value })
      .eq("id", questionId)
      .select()
      .single();
    if (error) throw error;

    if (isMultiLang && questionGroupId) {
      const { error: sibErr } = await supabase
        .from("parsed_questions")
        .update({ correct_answer: value })
        .eq("question_group_id", questionGroupId)
        .neq("id", questionId);
      if (sibErr) throw sibErr;
    }

    setQuestions((prev) => prev.map((x) => (x.id === questionId ? data : x)));
    return data;
  };

  /**
   * "Upload key" only: the uploaded key's answer does not fit the question's
   * type — "34" on an import's placeholder MCQ (answer_type "single", two
   * sentinel options, no answer), two options on a single-choice question, an
   * option letter on a numeric question that has options — so the TYPE changes
   * with the answer; or a numeric or text row still holds leftover options and
   * only those go (`answerType` then equals the row's type). When the answer
   * is typed now (`clearOptions`), the options
   * and option images go as well: the exam screen shows a row's options
   * whenever it has any, so leaving them would keep students picking from a
   * placeholder. Language twins get the same patch (the type and the key are
   * shared; cleared options are cleared in every language). Returns the fresh
   * row, like saveAnswerKeyAnswer, which this function leaves untouched.
   */
  const saveAnswerKeyAnswerWithType = async (
    questionId: string,
    questionGroupId: string | null | undefined,
    value: string | string[],
    answerType: "single" | "multi" | "numeric" | "text",
    clearOptions: boolean,
  ) => {
    const patch: Record<string, any> = { correct_answer: value, answer_type: answerType };
    if (clearOptions) {
      patch.options = null;
      if (await tableHasColumn("parsed_questions", "option_image_urls")) patch.option_image_urls = null;
    }

    // Twins FIRST: the dialog plans from this row, so if a write fails this
    // row must still read as before. Written first, a failed twin write would
    // leave it numeric while the other languages keep the placeholder, and
    // the next upload would call it "already the same" and never repair them.
    if (isMultiLang && questionGroupId) {
      const { error: sibErr } = await supabase
        .from("parsed_questions")
        .update(patch)
        .eq("question_group_id", questionGroupId)
        .neq("id", questionId);
      if (sibErr) throw sibErr;
    }

    const { data, error } = await supabase
      .from("parsed_questions")
      .update(patch)
      .eq("id", questionId)
      .select()
      .single();
    if (error) throw error;

    setQuestions((prev) => prev.map((x) => (x.id === questionId ? data : x)));

    // The paper's shape changed (a question's type, or the options it offers),
    // which the generated instructions may describe ("every question is single
    // choice"): flag them for a look, as the exam-details save does. Advisory,
    // in localStorage, and never over a dismissal. The page's notice is a
    // memo: the epoch bump makes it say so now, not after a reload.
    if (exam?.id) {
      markInstructionsUnreviewed(exam.id);
      setReviewEpoch((n) => n + 1);
    }

    // The question editor may hold this very row. Save, Save & Leave and a
    // section switch all write the editor's copy back as a draft, so it must
    // learn the new type, answer and options, or the next save quietly puts
    // the placeholder back. Its text and pictures are left as they are.
    if (editingQuestionId === questionId) {
      // What the editor's options are depends on the ROW's type when it was
      // opened (handleEditQuestion blanks them for a typed question), not on
      // the editor's type now: the type picker keeps whatever options it has.
      const before = questions.find((x) => x.id === questionId)?.answer_type ?? newQuestionType;
      setNewQuestionType(answerType);
      setNewQuestionCorrect(value);
      if (clearOptions) {
        setNewQuestionOptions(["", "", "", ""]);
        setNewQuestionOptionImages([null, null, null, null]);
      } else if (before !== "single" && before !== "multi") {
        // The editor held blanks (or options typed since) for a typed
        // question; the key's answer points into the row's options.
        const saved = data as any;
        const opts: string[] = Array.isArray(saved?.options) ? saved.options : ["", "", "", ""];
        const imgs: (string | null)[] = Array.isArray(saved?.option_image_urls) ? saved.option_image_urls : [];
        setNewQuestionOptions(opts);
        setNewQuestionOptionImages(opts.map((_: string, i: number) => imgs[i] ?? null));
      }
    }
    // The quick "Correct Answer" control open on it holds a draft of the old type.
    if (inlineAnswerQuestionId === questionId) {
      setInlineAnswerQuestionId(null);
      setInlineAnswerDraft("");
    }
    return data;
  };

  // ─── JSON Upload commit handler ─────────────────────────────────────
  const commitJson = async (
    report: ParseReport,
    mode: "replace" | "append",
    language: string,
    extras?: {
      snipUrls?: Map<string, string>;
      uploadedPdfUrl?: string;
      onProgress?: (done: number, total: number) => void;
    }
  ): Promise<{ ok: boolean }> => {
    if (!exam || !examId) return { ok: false };
    if (exam.is_published) {
      toast({
        title: "Cannot upload",
        description: "Unpublish the exam to edit questions.",
        variant: "destructive",
      });
      return { ok: false };
    }

    const isPrimary = language === primaryLanguage;
    const matched = report.perSection.filter(
      (s) => s.matchedSectionId !== null && s.accepted.length > 0
    );
    if (matched.length === 0) {
      toast({
        title: "Nothing to import",
        description: "No matched sections with questions were found.",
        variant: "destructive",
      });
      return { ok: false };
    }

    try {
      // Sections can be created and renamed from inside the dialog moments
      // before this runs, so resolve sibling/group lookups against a fresh
      // read — the page's cached allSections predates the dialog (same rule
      // as commitLiveJson). A stale lookup here silently skips the second-
      // language placeholder propagation for dialog-created sections.
      const { data: freshSecRows, error: freshSecErr } = await supabase
        .from("sections")
        .select("*")
        .eq("exam_id", examId)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true });
      if (freshSecErr) throw freshSecErr;
      const dbSections = (freshSecRows || []) as Section[];

      const sectionIdsForLang = report.perSection
        .filter((s) => s.matchedSectionId)
        .map((s) => s.matchedSectionId!) as string[];

      // [1] Replace handling — per-language scope
      if (mode === "replace" && sectionIdsForLang.length > 0) {
        const { data: existing } = await supabase
          .from("parsed_questions")
          .select("question_group_id")
          .in("section_id", sectionIdsForLang);

        const groupIds = (existing || [])
          .map((q: any) => q.question_group_id)
          .filter((g: any) => g != null) as string[];

        const { error: delErr } = await supabase
          .from("parsed_questions")
          .delete()
          .in("section_id", sectionIdsForLang);
        if (delErr) throw delErr;

        // Primary replace → also delete siblings linked by question_group_id
        if (isPrimary && groupIds.length > 0) {
          const siblingSectionIds = dbSections
            .filter((s) => s.language !== language)
            .map((s) => s.id);
          if (siblingSectionIds.length > 0) {
            const uniqueGroupIds = Array.from(new Set(groupIds));
            await supabase
              .from("parsed_questions")
              .delete()
              .in("question_group_id", uniqueGroupIds)
              .in("section_id", siblingSectionIds);
          }
        }
      }

      let totalCreated = 0;
      let totalSections = 0;

      // Every accepted question counts once toward the dialog's progress bar,
      // sibling-language writes included in its step.
      const totalPlanned = matched.reduce((n, s) => n + s.accepted.length, 0);
      extras?.onProgress?.(0, totalPlanned);

      // Persist the AI's image_region so auto-snip can be RE-RUN after import
      // (bad crop / skipped images are otherwise unrecoverable — the bbox used
      // to live only in browser memory during this session). Probe once: on a
      // DB without the migration the column is absent and we silently skip,
      // which is exactly the old behavior.
      let supportsImageRegion = false;
      try {
        const { error: colErr } = await supabase
          .from("parsed_questions")
          .select("image_region" as any)
          .limit(1);
        supportsImageRegion = !colErr;
      } catch {
        supportsImageRegion = false;
      }
      // Every figure that belongs to the question itself is kept (the first at
      // the top level, as a single region always was), so the re-snip can
      // rebuild all of them.
      const regionJsonFor = (aq: any): any =>
        storedImageRegion(aq, {
          paddingPct: report.imagePaddingPct ?? 5,
          sourcePdfUrl: extras?.uploadedPdfUrl ?? null,
        });

      // Picture options are stored in their own column, added by a migration
      // that is pasted by hand. Without it the options keep their "[figure N]"
      // stand-ins: the import still lands and nothing claims a picture that
      // was not stored.
      const hasPictureOptions = matched.some((s) =>
        s.accepted.some((q: any) => Array.isArray(q.optionImageRegions))
      );
      // Asked even when this import cut no pictures: a translation's row may
      // already show its primary's option pictures, and they must be read so a
      // "[figure N]" stand-in is not stored as text beside one.
      const supportsOptionImages = hasPictureOptions
        ? await tableHasColumn("parsed_questions", "option_image_urls")
        : false;
      let missingOptionPictures = 0;

      for (const sec of matched) {
        const matchedSectionId = sec.matchedSectionId!;
        const accepted = sec.accepted;
        const matchedSec = dbSections.find((s) => s.id === matchedSectionId);

        // Compute startQNo for append (Replace cleared the section)
        let startQNo = 1;
        if (mode === "append") {
          const { data: maxRow } = await supabase
            .from("parsed_questions")
            .select("q_no")
            .eq("section_id", matchedSectionId)
            .order("q_no", { ascending: false })
            .limit(1);
          startQNo =
            (maxRow && maxRow.length > 0 ? Number((maxRow[0] as any).q_no ?? 0) : 0) + 1;
        }

        if (isPrimary) {
          const siblingSections = matchedSec?.section_group_id
            ? dbSections.filter(
                (s) =>
                  s.section_group_id === matchedSec!.section_group_id &&
                  s.id !== matchedSectionId
              )
            : [];

          for (let i = 0; i < accepted.length; i++) {
            const aq = accepted[i];
            const qNo = startQNo + i;
            const groupId = isMultiLang ? crypto.randomUUID() : null;

            // Pictures cut from the PDF for this question (if any): its own
            // figures, the passage's figure (set into the passage text) and
            // one per picture option.
            const pics = resolveQuestionImages(sec.jsonName, i, aq, extras?.snipUrls, {
              optionImages: supportsOptionImages,
            });
            missingOptionPictures += pics.missingOptionImages;
            const optionPictures = pics.optionImageUrls
              ? { option_image_urls: pics.optionImageUrls }
              : {};

            const { data: inserted, error: insErr } = await supabase
              .from("parsed_questions")
              .insert({
                section_id: matchedSectionId,
                q_no: qNo,
                text: pics.text,
                answer_type: aq.answer_type,
                options: pics.options,
                correct_answer: aq.correct_answer,
                question_group_id: groupId,
                requires_review: false,
                is_excluded: false,
                is_finalized: true,
                image_urls: pics.imageUrls.length > 0 ? pics.imageUrls : null,
                ...optionPictures,
                ...(supportsImageRegion ? { image_region: regionJsonFor(aq) } : {}),
              } as any)
              .select()
              .single();
            if (insErr) throw insErr;

            if (aq.marks_config) {
              try {
                await upsertQuestionConfig((inserted as any).id, aq.marks_config);
              } catch (mcfgErr) {
                console.error("Failed to set per-question marks:", mcfgErr);
              }
            }

            // Sibling placeholder propagation / back-fill
            if (groupId) {
              for (const sibSec of siblingSections) {
                const { data: existingSib } = await supabase
                  .from("parsed_questions")
                  .select("id")
                  .eq("section_id", sibSec.id)
                  .eq("q_no", qNo)
                  .maybeSingle();
                if (existingSib) {
                  await supabase
                    .from("parsed_questions")
                    .update({
                      question_group_id: groupId,
                      answer_type: aq.answer_type,
                      correct_answer: aq.correct_answer,
                    } as any)
                    .eq("id", (existingSib as any).id);
                } else {
                  await supabase.from("parsed_questions").insert({
                    section_id: sibSec.id,
                    q_no: qNo,
                    text: "",
                    answer_type: aq.answer_type,
                    options: aq.options.map(() => ""),
                    correct_answer: aq.correct_answer,
                    // Figures are the same in every language (the rule the
                    // editor's own placeholder follows — lib/questionTwins).
                    ...optionPictures,
                    requires_review: true,
                    is_excluded: false,
                    is_finalized: false,
                    question_group_id: groupId,
                  } as any);
                }
              }
            }
            totalCreated++;
            extras?.onProgress?.(totalCreated, totalPlanned);
          }
        } else {
          // Secondary: pair to primary by position; permissive
          let primaryQuestions: any[] = [];
          if (matchedSec?.section_group_id) {
            const primSec = dbSections.find(
              (s) =>
                s.section_group_id === matchedSec.section_group_id &&
                s.language === primaryLanguage
            );
            if (primSec) {
              const { data } = await supabase
                .from("parsed_questions")
                .select("id, q_no, question_group_id, correct_answer, answer_type")
                .eq("section_id", primSec.id)
                .order("q_no", { ascending: true });
              primaryQuestions = (data || []) as any[];
            }
          }

          for (let i = 0; i < accepted.length; i++) {
            const aq = accepted[i];
            const primaryQ = primaryQuestions[i];

            let qNo: number;
            if (primaryQ) {
              qNo = Number(primaryQ.q_no);
            } else {
              // Extra question beyond primary's count — pick next free q_no in this section
              const { data: maxRow } = await supabase
                .from("parsed_questions")
                .select("q_no")
                .eq("section_id", matchedSectionId)
                .order("q_no", { ascending: false })
                .limit(1);
              qNo =
                (maxRow && maxRow.length > 0 ? Number((maxRow[0] as any).q_no ?? 0) : 0) + 1;
            }

            const { data: existingRow } = await supabase
              .from("parsed_questions")
              .select(supportsOptionImages ? "id, text, option_image_urls" : "id, text")
              .eq("section_id", matchedSectionId)
              .eq("q_no", qNo)
              .maybeSingle();

            // Pictures cut for this secondary question (if any).
            // Per-language independent: writes to THIS row only, not primary.
            // What this import did not bring is not taken away: a passage
            // picture or option pictures the row already shows stay.
            const pics = resolveQuestionImages(sec.jsonName, i, aq, extras?.snipUrls, {
              optionImages: supportsOptionImages,
              existing: existingRow as any,
            });
            missingOptionPictures += pics.missingOptionImages;
            const twinOptions = optionsForTwin(primaryQ?.answer_type, pics.options);

            const payload: any = {
              text: pics.text,
              options: twinOptions,
              answer_type: primaryQ ? primaryQ.answer_type : aq.answer_type,
              correct_answer: primaryQ ? primaryQ.correct_answer : aq.correct_answer,
              question_group_id: primaryQ ? primaryQ.question_group_id : null,
              requires_review: false,
              is_finalized: true,
            };
            // Only attach image_urls when we actually have a snip — never overwrite
            // an existing image_urls with null/empty on update.
            if (pics.imageUrls.length > 0) {
              payload.image_urls = pics.imageUrls;
            }
            // Same rule for option pictures — and only while the options stored
            // are this JSON's own (a typed primary question stores none).
            if (pics.optionImageUrls && twinOptions.length === pics.optionImageUrls.length) {
              payload.option_image_urls = pics.optionImageUrls;
            }
            // Same rule for image_region: attach only when this language's JSON
            // carried one, so an update never nulls a previously stored region.
            if (supportsImageRegion && questionRegionsOf(aq).length > 0) {
              payload.image_region = regionJsonFor(aq);
            }

            if (existingRow) {
              await supabase
                .from("parsed_questions")
                .update(payload)
                .eq("id", (existingRow as any).id);
            } else {
              await supabase.from("parsed_questions").insert({
                section_id: matchedSectionId,
                q_no: qNo,
                is_excluded: false,
                ...payload,
              } as any);
            }
            totalCreated++;
            extras?.onProgress?.(totalCreated, totalPlanned);
          }
        }

        totalSections++;
      }

      // [2.5] Update sections.pdf_url for matched sections of THIS language only.
      // No cross-language overwrite — primary's PDF and secondary's PDF are
      // independent (per §12.6/§12.9).
      if (extras?.uploadedPdfUrl) {
        const matchedSectionIds = matched
          .map((s) => s.matchedSectionId)
          .filter((id): id is string => !!id);
        if (matchedSectionIds.length > 0) {
          await supabase
            .from("sections")
            .update({ pdf_url: extras.uploadedPdfUrl } as any)
            .in("id", matchedSectionIds);
        }
      }

      // [3] Exam-level marks config (primary only)
      if (isPrimary && report.marksConfig?.exam_default) {
        const cfg = report.marksConfig.exam_default;
        const existingDefault = await getExamScoringDefault(examId);
        if (!existingDefault) {
          await upsertExamDefault(examId, cfg);
        } else {
          const matchesExisting =
            (cfg.marks_correct === undefined || cfg.marks_correct === existingDefault.marks_correct) &&
            (cfg.marks_wrong === undefined || cfg.marks_wrong === existingDefault.marks_wrong) &&
            (cfg.marks_skipped === undefined ||
              cfg.marks_skipped === existingDefault.marks_skipped) &&
            (cfg.mcq_mode === undefined || cfg.mcq_mode === existingDefault.mcq_mode) &&
            (cfg.mcq_wrong_penalty === undefined ||
              cfg.mcq_wrong_penalty === existingDefault.mcq_wrong_penalty) &&
            (cfg.rounding_strategy === undefined ||
              cfg.rounding_strategy === existingDefault.rounding_strategy);
          if (!matchesExisting) {
            for (const sec of matched) {
              await upsertSectionDefault(sec.matchedSectionId!, cfg);
            }
          }
        }
      }

      // [3b] Section-level marks (primary only)
      if (isPrimary) {
        for (const sec of matched) {
          if (sec.sectionMarksConfig) {
            await upsertSectionDefault(sec.matchedSectionId!, sec.sectionMarksConfig);
          }
        }
      }

      // [4] Refresh active section's questions + marks, and resync the page's
      // section list — sections may have been created/renamed in the dialog,
      // and the creator shouldn't need a browser refresh to see them.
      if (section) {
        const { data: refreshedQs } = await supabase
          .from("parsed_questions")
          .select("*")
          .eq("section_id", section.id)
          .order("q_no", { ascending: true });
        setQuestions((refreshedQs || []) as any);
      }
      await marksModule.refresh();
      await refreshSectionsFromDb();

      // Only the newest toast is shown, so what is still owed rides in this one.
      const owedPictures =
        missingOptionPictures > 0
          ? `. ${missingOptionPictures} answer option${missingOptionPictures === 1 ? " still reads" : "s still read"} “[figure …]” — open ${missingOptionPictures === 1 ? "that question" : "those questions"} and add the picture`
          : "";
      toast({
        title: "Import complete",
        description: `Created ${totalCreated} question${totalCreated === 1 ? "" : "s"} across ${totalSections} section${totalSections === 1 ? "" : "s"} in ${language}${owedPictures}`,
      });
      if (report.marksIgnoredReason) {
        toast({
          title: "Marks ignored",
          description: report.marksIgnoredReason,
        });
      }
      return { ok: true };
    } catch (err: any) {
      console.error("commitJson error:", err);
      toast({
        title: "Import failed",
        description: err?.message ?? String(err),
        variant: "destructive",
      });
      return { ok: false };
    }
  };

  // ─── Auto-snip retry from the persisted image_region ───
  // The import stores the AI's page+bbox on the question row, so a bad or
  // skipped crop is recoverable: re-download the section PDF and re-run the
  // snipper (which now also snaps to the real embedded-image bounds).
  const [resnippingId, setResnippingId] = useState<string | null>(null);
  const resnipPdfCacheRef = useRef<{ url: string; file: File } | null>(null);

  const fetchSectionPdfFile = async (pdfUrl: string): Promise<File> => {
    if (resnipPdfCacheRef.current?.url === pdfUrl) return resnipPdfCacheRef.current.file;
    let blob: Blob | null = null;
    // Prefer an authenticated download — works even when the bucket is private.
    const marker = "/exam-pdfs/";
    const idx = pdfUrl.indexOf(marker);
    if (idx !== -1) {
      const path = decodeURIComponent(pdfUrl.slice(idx + marker.length).split("?")[0]);
      const { data, error } = await supabase.storage.from("exam-pdfs").download(path);
      if (!error && data) blob = data;
    }
    if (!blob) {
      const res = await fetch(pdfUrl);
      if (!res.ok) throw new Error(`Couldn't download the section PDF (HTTP ${res.status}).`);
      blob = await res.blob();
    }
    const file = new File([blob], "source.pdf", { type: "application/pdf" });
    resnipPdfCacheRef.current = { url: pdfUrl, file };
    return file;
  };

  const handleAutoResnip = async (q: Question) => {
    const region = q.image_region;
    if (!section?.pdf_url || !region?.page) return;
    setResnippingId(q.id);
    try {
      const file = await fetchSectionPdfFile(section.pdf_url);
      // One crop per figure the import recorded for this question — a
      // question with two figures of its own gets both back, in order.
      const parts = storedRegionParts(region);
      const storedPad = Number(region.padding_pct);
      const results = await autoSnip(
        file,
        parts.map((part: any, j: number) => ({ key: `${q.id}#${j}`, page: part.page, bbox: part.bbox })),
        // Number.isFinite (not ||) so a stored padding of 0 stays 0.
        { paddingPct: Number.isFinite(storedPad) ? storedPad : 5 }
      );
      const good = results.filter((res) => res.blob.size > 0);
      if (good.length === 0) {
        throw new Error(results[0]?.warning || "Auto-snip produced no image.");
      }
      // All or nothing: the new crops REPLACE the previous auto-snips, so
      // keeping only the ones that cut would drop a picture that was fine.
      if (good.length < results.length) {
        const bad = results.findIndex((res) => res.blob.size === 0);
        throw new Error(
          `Picture ${bad + 1} of ${results.length} could not be cut${
            results[bad]?.warning ? ` (${results[bad].warning})` : ""
          }. Nothing was changed.`
        );
      }
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not signed in.");
      const newUrls: string[] = [];
      for (let j = 0; j < good.length; j++) {
        newUrls.push(
          await uploadQuestionImage(
            `${user.id}/${examId}/resnip-${q.id}-${j + 1}-${Date.now()}.png`,
            good[j].blob
          )
        );
      }
      const url = newUrls[0];
      const r = {
        warning:
          results
            .map((res) => res.warning || null)
            .filter(Boolean)
            .join("; ") || undefined,
      };
      // Replace only previous AUTO-snips; keep images the creator attached by
      // hand (PdfSnipper crops, uploads, pasted screenshots).
      const isAutoSnipUrl = (u: string) => /\/(auto-snip-|resnip-)/.test(u);
      const existing = (q.image_urls ?? (q.image_url ? [q.image_url] : [])).filter(
        (u) => !isAutoSnipUrl(u)
      );
      const nextUrls = [...newUrls, ...existing];
      const { error: updErr } = await supabase
        .from("parsed_questions")
        .update({ image_urls: nextUrls, image_url: url } as any)
        .eq("id", q.id);
      if (updErr) throw updErr;
      setQuestions((prev) =>
        prev.map((x) => (x.id === q.id ? { ...x, image_urls: nextUrls, image_url: url } : x))
      );
      // Warn when the section PDF changed since the region was recorded —
      // the page/bbox may point at the wrong content in the new document.
      const pdfChanged = region.source_pdf_url && region.source_pdf_url !== section.pdf_url;
      const notes = [
        pdfChanged ? "the section PDF has changed since this region was recorded — double-check the crop" : null,
        r.warning || null,
      ].filter(Boolean).join("; ");
      toast({
        title: "Image snipped",
        description: notes ? `Attached with a note: ${notes}` : "Cropped from the PDF and attached.",
      });
    } catch (error: any) {
      toast({ title: "Auto-snip failed", description: error.message, variant: "destructive" });
    } finally {
      setResnippingId(null);
    }
  };

  /**
   * The uploaded PDF, downloadable under a name that says what it is. Uses the
   * title currently in the form so a renamed-but-unsaved exam still reads right.
   */
  const sectionPdfFileName = useMemo(
    () => pdfDownloadFileName(examTitle || exam?.name, section?.name),
    [examTitle, exam?.name, section?.name],
  );
  const sectionPdfDownloadUrl = useMemo(
    () => pdfDownloadUrl(section?.pdf_url, sectionPdfFileName),
    [section?.pdf_url, sectionPdfFileName],
  );

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0 || !section) return;
    const file = e.target.files[0];

    try {
      toast({ title: "Uploading PDF..." });
      const fileName = `${examId}/${section.id}/${Date.now()}.pdf`;
      const { error: uploadError } = await supabase.storage
        .from("exam-pdfs")
        .upload(fileName, file, { upsert: true });

      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage
        .from("exam-pdfs")
        .getPublicUrl(fileName);

      const { error: updateError } = await supabase
        .from("sections")
        .update({ pdf_url: publicUrl })
        .eq("id", section.id);

      if (updateError) throw updateError;

      setSection({ ...section, pdf_url: publicUrl });
      toast({ title: "PDF Uploaded", description: "You can now snip questions from this PDF." });
    } catch (error: any) {
      toast({ title: "Upload Failed", description: error.message, variant: "destructive" });
    }
  };

  const handleSnip = async (blob: Blob) => {
    if (!section) return;
    try {
      toast({ title: "Uploading snip..." });
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const fileName = `${user.id}/${examId}/${section.id}/snip-${Date.now()}.png`;
      const file = new File([blob], "snip.png", { type: "image/png" });
      const publicUrl = await uploadQuestionImage(fileName, file);

      setNewQuestionImages([...newQuestionImages, publicUrl]);
      toast({ title: "Snip Attached", description: "Image added to new question." });
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    }
  };

  const handleSnipPassage = async (blob: Blob) => {
    if (!section) return;
    try {
      toast({ title: "Uploading passage snip..." });
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const fileName = `${user.id}/${examId}/${section.id}/passage-snip-${Date.now()}.png`;
      const file = new File([blob], "passage-snip.png", { type: "image/png" });
      const publicUrl = await uploadQuestionImage(fileName, file);

      setPassageImage(publicUrl);
      toast({ title: "Passage Snip Attached", description: "Image added to passage." });
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0 || !section) return;
    const file = e.target.files[0];

    try {
      toast({ title: "Uploading image..." });
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const fileName = `${user.id}/${examId}/${section.id}/upload-${Date.now()}.png`;
      const publicUrl = await uploadQuestionImage(fileName, file, file.type || "image/png");

      setNewQuestionImages([...newQuestionImages, publicUrl]);
      toast({ title: "Image Uploaded" });
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    }
  };

  const handlePassageImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0 || !section) return;
    const file = e.target.files[0];

    try {
      toast({ title: "Uploading passage image..." });
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const fileName = `${user.id}/${examId}/${section.id}/passage-${Date.now()}.png`;
      const publicUrl = await uploadQuestionImage(fileName, file, file.type || "image/png");

      setPassageImage(publicUrl);
      toast({ title: "Passage Image Uploaded" });
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    }
  };

  // ─── Per-option images (figure answer choices) ───
  // Busy flag prevents an in-flight upload landing on the wrong row after a
  // concurrent row removal shifted the indices.
  const [optionImageBusy, setOptionImageBusy] = useState(false);

  const handleOptionImageUpload = async (idx: number, file: File) => {
    if (!section || optionImageBusy) return;
    setOptionImageBusy(true);
    try {
      toast({ title: "Uploading option image..." });
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const fileName = `${user.id}/${examId}/${section.id}/option-${Date.now()}-${idx}.png`;
      const publicUrl = await uploadQuestionImage(fileName, file, file.type || "image/png");
      setNewQuestionOptionImages((prev) => {
        const next = [...prev];
        while (next.length <= idx) next.push(null);
        next[idx] = publicUrl;
        return next;
      });
      toast({ title: "Option image attached" });
    } catch (error: any) {
      toast({ title: "Upload failed", description: error.message, variant: "destructive" });
    } finally {
      setOptionImageBusy(false);
    }
  };

  const handleOptionImageRemove = (idx: number) => {
    if (optionImageBusy) return;
    setNewQuestionOptionImages((prev) => prev.map((u, i) => (i === idx ? null : u)));
  };

  // Row removal must drop BOTH arrays at the same index to keep them aligned.
  const handleRemoveOptionRow = (idx: number) => {
    if (optionImageBusy) return;
    setNewQuestionOptions((prev) => prev.filter((_, i) => i !== idx));
    setNewQuestionOptionImages((prev) => prev.filter((_, i) => i !== idx));
  };

  // ─── Snip → answer option ───
  // "Snip & Attach Answer" parks the crop here; SnipOptionDialog is open while
  // it is non-null and decides which option row the image lands on.
  const [pendingOptionSnip, setPendingOptionSnip] = useState<Blob | null>(null);

  const uploadOptionSnip = async (blob: Blob) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user || !section) return null;
    const fileName = `${user.id}/${examId}/${section.id}/option-snip-${Date.now()}.png`;
    const file = new File([blob], "option-snip.png", { type: "image/png" });
    return uploadQuestionImage(fileName, file);
  };

  const handleAttachSnipToOption = async (idx: number) => {
    if (!pendingOptionSnip || optionImageBusy) return;
    setOptionImageBusy(true);
    try {
      toast({ title: "Uploading option snip..." });
      const publicUrl = await uploadOptionSnip(pendingOptionSnip);
      if (!publicUrl) return;
      setNewQuestionOptionImages((prev) => {
        const next = [...prev];
        while (next.length <= idx) next.push(null);
        next[idx] = publicUrl;
        return next;
      });
      setPendingOptionSnip(null);
      toast({ title: "Snip attached", description: `Image added to option ${String.fromCharCode(65 + idx)}.` });
    } catch (error: any) {
      toast({ title: "Upload failed", description: error.message, variant: "destructive" });
    } finally {
      setOptionImageBusy(false);
    }
  };

  // Upload first, then append the row — a failed upload must not leave a stray
  // empty option behind.
  const handleAttachSnipToNewOption = async () => {
    if (!pendingOptionSnip || optionImageBusy) return;
    setOptionImageBusy(true);
    try {
      toast({ title: "Uploading option snip..." });
      const publicUrl = await uploadOptionSnip(pendingOptionSnip);
      if (!publicUrl) return;
      const idx = newQuestionOptions.length;
      setNewQuestionOptions((prev) => [...prev, ""]);
      setNewQuestionOptionImages((prev) => {
        const next = [...prev];
        while (next.length <= idx) next.push(null);
        next[idx] = publicUrl;
        return next;
      });
      setPendingOptionSnip(null);
      toast({ title: "Option added", description: `Option ${String.fromCharCode(65 + idx)} created from the snip.` });
    } catch (error: any) {
      toast({ title: "Upload failed", description: error.message, variant: "destructive" });
    } finally {
      setOptionImageBusy(false);
    }
  };

  const handlePassageImageRemove = () => {
    setPassageImage(null);
  };

  // Language Switcher Handler
  const handleLanguageSwitch = (newLang: string) => {
    if (newLang === activeLanguage) return;

    // Check for unsaved changes
    if (isQuestionDirty() || isDirty) {
      toast({
        title: "Save changes first",
        description: "Please save your current changes before switching languages.",
        variant: "destructive",
      });
      return;
    }

    setActiveLanguage(newLang);

    // A group selection belongs to the tab it was made on: the ids in it are
    // that language's rows, and grouping is edited on the primary tab only —
    // carried across, the checkboxes and click-hijack would follow the creator
    // onto a tab with no way to act on them.
    setGroupSelectMode(false);
    setSelectedForGroup([]);

    // Filter sections for the new language from allSections and sort by updated sort_order
    const langSections = allSections
      .filter(s => s.language === newLang)
      .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
    setSections(langSections);

    // Select the first section in the new language
    const firstSection = langSections[0];
    setSection(firstSection || null);

    if (firstSection) {
      fetchQuestions(firstSection.id);
    } else {
      setQuestions([]);
    }

    // Reset form state
    setEditingQuestionId(null);
    setNewQuestionText("");
    setNewQuestionImages([]);
    setNewQuestionCorrect("");
    setPassageText("");
    setPassageImage(null);
    setNewQuestionOptions(["", "", "", ""]); setNewQuestionOptionImages([null, null, null, null]);
    setExpandedQuestionId(null);
  };

  if (loading) return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-4">
      <div className="h-12 w-12 rounded-2xl bg-primary/10 flex items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
      <p className="text-sm font-medium text-muted-foreground">Loading exam…</p>
    </div>
  );

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="sticky top-0 z-10 h-16 border-b border-border/70 bg-card/85 backdrop-blur-xl px-3 sm:px-6 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
          <Button variant="ghost" size="icon" className="h-9 w-9 rounded-xl shrink-0 text-muted-foreground hover:text-foreground" asChild>
            <Link to="/dashboard?tab=mock" aria-label="Back to dashboard">
              <ArrowLeft className="h-5 w-5" />
            </Link>
          </Button>
          <div className="hidden sm:block h-8 w-px bg-border shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-[15px] sm:text-base font-bold leading-tight truncate max-w-[130px] sm:max-w-md">
                {examTitle || "Untitled Exam"}
              </h1>
              {exam?.is_published ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-success ring-1 ring-inset ring-success/25 shrink-0">
                  <span className="h-1.5 w-1.5 rounded-full bg-success animate-pulse" />
                  Live
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground ring-1 ring-inset ring-border shrink-0">
                  Draft
                </span>
              )}
            </div>
            <p className="hidden sm:block text-[11px] text-muted-foreground truncate">
              {examCategory || "No category"} · {sections.length} section{sections.length === 1 ? "" : "s"}{totalQuestionCount === undefined ? "" : ` · ${totalQuestionCount} question${totalQuestionCount === 1 ? "" : "s"}`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {supportedLanguages.length > 1 ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="hidden sm:flex h-9 rounded-lg text-muted-foreground hover:text-foreground" title="Sit your own paper the way a student will — pick the language to check">
                  <Eye className="mr-2 h-4 w-4" />
                  Student view <ChevronDown className="ml-1 h-3 w-3 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {supportedLanguages.map((lang) => {
                  const langInfo = AVAILABLE_LANGUAGES.find(l => l.code === lang);
                  return (
                    <DropdownMenuItem key={lang} asChild>
                      <Link to={`/exam/${examId}/intro?from=edit&lang=${lang}`}>
                        <span className="mr-2">{langInfo?.flag || "🌐"}</span>
                        {langInfo?.label || lang.toUpperCase()}
                      </Link>
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button variant="ghost" size="sm" className="hidden sm:flex h-9 rounded-lg text-muted-foreground hover:text-foreground" asChild>
              <Link to={`/exam/${examId}/intro?from=edit&lang=${supportedLanguages[0] || 'en'}`} title="Sit your own paper the way a student will">
                <Eye className="mr-2 h-4 w-4" />
                Student view
              </Link>
            </Button>
          )}

          {supportedLanguages.length > 1 ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="sm:hidden h-9 w-9 rounded-lg text-muted-foreground" aria-label="Student view" title="Sit your own paper the way a student will">
                  <Eye className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {supportedLanguages.map((lang) => {
                  const langInfo = AVAILABLE_LANGUAGES.find(l => l.code === lang);
                  return (
                    <DropdownMenuItem key={lang} asChild>
                      <Link to={`/exam/${examId}/intro?from=edit&lang=${lang}`}>
                        <span className="mr-2">{langInfo?.flag || "🌐"}</span>
                        {langInfo?.label || lang.toUpperCase()}
                      </Link>
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button variant="ghost" size="icon" className="sm:hidden h-9 w-9 rounded-lg text-muted-foreground" asChild>
              <Link to={`/exam/${examId}/intro?from=edit&lang=${supportedLanguages[0] || 'en'}`} aria-label="Student view" title="Sit your own paper the way a student will">
                <Eye className="h-4 w-4" />
              </Link>
            </Button>
          )}

          {/* Quick access to Marks and Answer key. Compact ghost buttons
              (h-8, xs text) so two more controls don't crowd the bar; both
              repeat as items in the ⋮ menu below sm, so they are hidden here
              on mobile. Marks carries the same guards as its sidebar card. */}
          <Button
            variant="ghost"
            size="sm"
            disabled={exam?.is_published}
            onClick={() => {
              if (exam?.is_published) return;
              if (isMultiLang && !isPrimaryLanguage) {
                toast({
                  title: "Marks are managed in the primary language",
                  description: `Switch to ${AVAILABLE_LANGUAGES.find(l => l.code === primaryLanguage)?.label || primaryLanguage} to configure marks.`,
                  variant: "destructive",
                });
                return;
              }
              setShowMarksSheet(true);
            }}
            className="hidden sm:flex h-8 rounded-lg px-2.5 text-xs text-muted-foreground hover:text-foreground"
            title={exam?.is_published ? "Unpublish the exam to edit marks" : "Set how right, wrong and skipped answers score"}
          >
            <Scale className="mr-1.5 h-3.5 w-3.5" />
            Marks
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowAnswerKeyDialog(true)}
            className="hidden sm:flex h-8 rounded-lg px-2.5 text-xs text-muted-foreground hover:text-foreground"
            title="View and edit the answer key"
          >
            <ListChecks className="mr-1.5 h-3.5 w-3.5" />
            Answer key
          </Button>

          <Button onClick={handleSaveAll} disabled={saving || exam?.is_published} size="sm" className="hidden sm:flex h-9 rounded-lg px-4 btn-primary-glow" title={exam?.is_published ? "Unpublish to save changes" : ""}>
            <Save className="mr-2 h-4 w-4" />
            Save
          </Button>
          <Button onClick={handleSaveAll} disabled={saving || exam?.is_published} size="icon" className="sm:hidden h-9 w-9 rounded-lg btn-primary-glow" title={exam?.is_published ? "Unpublish to save changes" : ""}>
            <Save className="h-4 w-4" />
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-9 w-9 rounded-lg text-muted-foreground hover:text-foreground">
                <MoreVertical className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => { setPublishAction({ isPublishing: !exam?.is_published }); setShowPublishDialog(true); }}>
                <Globe className="mr-2 h-4 w-4" />
                {exam?.is_published ? "Unpublish" : "Publish"}
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to={`/analytics?examId=${examId}&from=edit`}>
                  <BarChart className="mr-2 h-4 w-4" />
                  Analytics
                </Link>
              </DropdownMenuItem>
              {/* Marks + Answer key also sit as compact buttons in the bar on
                  sm+, so these two menu rows only show on mobile. */}
              <DropdownMenuItem
                className="sm:hidden"
                disabled={!!exam?.is_published}
                onClick={() => {
                  if (exam?.is_published) return;
                  if (isMultiLang && !isPrimaryLanguage) {
                    toast({
                      title: "Marks are managed in the primary language",
                      description: `Switch to ${AVAILABLE_LANGUAGES.find(l => l.code === primaryLanguage)?.label || primaryLanguage} to configure marks.`,
                      variant: "destructive",
                    });
                    return;
                  }
                  setShowMarksSheet(true);
                }}
              >
                <Scale className="mr-2 h-4 w-4" />
                Marks
              </DropdownMenuItem>
              <DropdownMenuItem className="sm:hidden" onClick={() => setShowAnswerKeyDialog(true)}>
                <ListChecks className="mr-2 h-4 w-4" />
                Answer Key
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleShare}>
                <Share2 className="mr-2 h-4 w-4" />
                Share
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleDuplicateExam}>
                <Copy className="mr-2 h-4 w-4" />
                Duplicate
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setShowJsonUploadDialog(true)}
                disabled={!!exam?.is_published}
              >
                <ClipboardPaste className="mr-2 h-4 w-4" />
                Paste from AI
              </DropdownMenuItem>
              {canUseAiImport && (
                <DropdownMenuItem
                  onClick={() => setShowAiImportDialog(true)}
                  disabled={!!exam?.is_published}
                >
                  <Sparkles className="mr-2 h-4 w-4" />
                  Import from PDF
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={handleDeleteExam} className="text-destructive focus:text-destructive">
                <Trash2 className="mr-2 h-4 w-4" />
                Delete Exam
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {/* Language Switcher Bar */}
      {isMultiLang && (
        <div className="sticky top-16 z-[9] border-b border-border/70 bg-card/85 backdrop-blur-xl px-4 sm:px-6 py-2">
          <div className="flex items-center gap-3">
            <Globe className="h-4 w-4 text-primary shrink-0" />
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground hidden sm:inline">Editing in</span>
            {/* Wraps: an exam can carry many languages, and a single row ran off the screen. */}
            <div className="flex min-w-0 flex-wrap gap-1 bg-muted rounded-xl p-1">
              {supportedLanguages.map((langCode) => {
                const langInfo = AVAILABLE_LANGUAGES.find(l => l.code === langCode);
                return (
                  <button
                    key={langCode}
                    onClick={() => handleLanguageSwitch(langCode)}
                    className={`px-3 py-1.5 rounded-lg text-sm font-semibold transition-all flex items-center gap-1 ${
                      activeLanguage === langCode
                        ? "bg-card text-primary shadow-sm ring-1 ring-border/60"
                        : "text-muted-foreground hover:text-foreground hover:bg-card/60"
                    }`}
                  >
                    {langInfo?.label || langCode}
                    {langCode === primaryLanguage && (
                      <span className="text-[9px] font-bold uppercase tracking-wider text-primary bg-primary/10 px-1.5 py-0.5 rounded-full ml-1">Primary</span>
                    )}
                    {langInfo?.nativeLabel && langInfo.nativeLabel !== langInfo.label && langCode !== primaryLanguage && (
                      <span className="ml-1 text-xs opacity-60">({langInfo.nativeLabel})</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Secondary Language Info Banner */}
      {isMultiLang && !isPrimaryLanguage && (
        <div className="border-b border-warning/25 bg-warning/[0.07] px-4 sm:px-6 py-3">
          <div className="container mx-auto max-w-[1600px] flex items-center gap-3">
            <div className="h-7 w-7 rounded-lg bg-warning/15 flex items-center justify-center shrink-0">
              <Lock className="h-3.5 w-3.5 text-warning" />
            </div>
            <p className="text-sm text-foreground/80">
              <span className="font-semibold text-foreground">Secondary language view.</span> You can edit question text, option text, and images. To change question structure, correct answers, or marks,{" "}
              <button
                className="underline font-semibold text-primary hover:text-primary/80"
                onClick={() => handleLanguageSwitch(primaryLanguage)}
              >
                switch to {AVAILABLE_LANGUAGES.find(l => l.code === primaryLanguage)?.label || primaryLanguage} (Primary)
              </button>.
            </p>
          </div>
        </div>
      )}

      <main className="container mx-auto max-w-[1600px] p-4 sm:p-6">
        {exam?.is_published && (
          <div className="rounded-2xl border border-warning/30 bg-warning/[0.07] px-4 py-3.5 flex items-center gap-3.5 mb-6 shadow-sm">
            <div className="h-10 w-10 rounded-xl bg-warning/15 flex items-center justify-center shrink-0">
              <Lock className="h-5 w-5 text-warning" />
            </div>
            <div>
              <p className="font-bold text-sm text-foreground">This exam is live</p>
              <p className="text-sm text-muted-foreground">Editing is disabled to protect test integrity. Unpublish the exam to make changes.</p>
            </div>
          </div>
        )}

        <div className="relative">
          {exam?.is_published && (
            <div 
              className="absolute inset-0 z-[50] cursor-not-allowed" 
              title="Editing is disabled for published exams. Please unpublish first."
            />
          )}
          <div className={`grid grid-cols-12 gap-6 ${exam?.is_published ? "opacity-60 pointer-events-none select-none grayscale-[20%]" : ""}`}>
            {/* Left Sidebar: Exam Details & Sections.
                Minimizes to a thin rail on lg screens, and on lg it sticks under
                the header with its own scrollbar so the long sections list no
                longer forces the whole page to scroll. */}
            <div
              className={`col-span-12 transition-all duration-200 ${
                isSidebarCollapsed ? "lg:col-span-1" : "lg:col-span-3"
              }`}
            >
              {/* Minimized rail — lg only. Click to bring the panel back. */}
              {isSidebarCollapsed && (
                <div
                  className="hidden lg:flex lg:sticky lg:top-[var(--sidebar-top)] flex-col items-center gap-4 rounded-2xl border border-border/50 py-4 shadow-sm"
                  style={sidebarStyle}
                >
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-9 w-9 p-0 rounded-lg text-muted-foreground hover:text-primary"
                    onClick={() => setIsSidebarCollapsed(false)}
                    title="Expand exam setup panel"
                    aria-label="Expand exam setup panel"
                  >
                    <PanelLeftOpen className="h-4 w-4" />
                  </Button>
                  <span className="[writing-mode:vertical-rl] rotate-180 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Exam setup
                  </span>
                  <div className="flex flex-col items-center gap-3 pt-1 text-muted-foreground/70">
                    <FileText className="h-4 w-4" />
                    <Layers className="h-4 w-4" />
                  </div>
                </div>
              )}

              {/* Full panel — self-scrolling, tiled mat behind the cards. */}
              <div
                className={`${isSidebarCollapsed ? "lg:hidden" : ""} rounded-2xl border border-border/50 shadow-sm lg:sticky lg:top-[var(--sidebar-top)] lg:max-h-[var(--sidebar-maxh)] lg:overflow-y-auto lg:overflow-x-hidden [scrollbar-width:thin]`}
                style={sidebarStyle}
              >
                {/* Panel toolbar — lg only. Title + minimize control. */}
                <div className="hidden lg:flex items-center justify-between gap-2 px-3 pt-3 pb-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Exam setup
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 w-8 p-0 rounded-lg text-muted-foreground hover:text-primary"
                    onClick={() => setIsSidebarCollapsed(true)}
                    title="Minimize exam setup panel"
                    aria-label="Minimize exam setup panel"
                  >
                    <PanelLeftClose className="h-4 w-4" />
                  </Button>
                </div>
                <div className="space-y-5 p-2.5 lg:p-1.5">
          <Card className="rounded-2xl border-border/60 shadow-sm overflow-hidden">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 px-5 py-4">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                  <FileText className="h-4 w-4 text-primary" />
                </div>
                <div>
                  <CardTitle className="text-sm font-bold">Exam Details</CardTitle>
                  <p className="text-[11px] text-muted-foreground mt-0.5">What students see first</p>
                </div>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0 rounded-lg text-muted-foreground"
                onClick={() => setIsExamDetailsCollapsed(!isExamDetailsCollapsed)}
              >
                {isExamDetailsCollapsed ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronUp className="h-4 w-4" />
                )}
              </Button>
            </CardHeader>

            {/* Generated text is a snapshot; the paper keeps moving. Flipping
                the mode already toasts about this, but a toast is gone in four
                seconds and the wrong sentence stays for months — and the student
                sees it next to the panel that contradicts it.

                It sits ABOVE the collapse, not inside it, and at the top of the
                card rather than under the field it describes: a warning the
                creator has to scroll to, or expand a card to find, is a warning
                that arrives after the decision it was meant to inform. */}
            {instructionNotice && (
              <div className="px-5 pb-4">
                <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] leading-snug text-muted-foreground">
                      <span className="font-semibold text-foreground">{instructionNotice.headline} </span>
                      {instructionNotice.body}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                      {/* The field this is about is unrendered while the card is
                          collapsed, so "edit it below" would be pointing at
                          nothing. Offer the way back to it instead. */}
                      {isExamDetailsCollapsed && (
                        <button
                          type="button"
                          onClick={() => setIsExamDetailsCollapsed(false)}
                          className="text-[11px] font-semibold text-amber-700 underline hover:text-amber-900 dark:text-amber-400 dark:hover:text-amber-300"
                        >
                          Open Exam Details
                        </button>
                      )}
                      {instructionNotice.dismissible && exam?.id && (
                        <button
                          type="button"
                          onClick={() => {
                            dismissInstructionReview(exam.id);
                            setReviewEpoch((n) => n + 1);
                          }}
                          className="text-[11px] font-semibold text-muted-foreground underline hover:text-foreground"
                        >
                          Dismiss
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {!isExamDetailsCollapsed && (
              <CardContent className="space-y-4 px-5 pb-5 pt-1">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Title <span className="text-destructive">*</span></Label>
                  <Input className="rounded-lg" value={examTitle} onChange={(e) => setExamTitle(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Category <span className="text-destructive">*</span></Label>
                  <CategoryCombobox value={examCategory} onChange={setExamCategory} />
                </div>
                {/* Only for creators the admin granted the field. Everyone else
                    edits the exam exactly as before — no field, no asterisk,
                    and the row keeps whatever it already says. */}
                {canSetPaperType && (
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Paper Type</Label>
                    <PaperTypeSelect
                      value={paperType}
                      onChange={setPaperType}
                      className="rounded-lg"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Optional — students can filter the library by this.
                    </p>
                  </div>
                )}
                {/* Required, and only for a previous-year paper. A paper tagged
                    before this field existed has no year: this is where it
                    gets one, and the save will not go through without it. */}
                {needsPaperYear && (
                  <>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Year <span className="text-destructive">*</span>
                      </Label>
                      <PaperYearSelect
                        value={paperYear}
                        onChange={setPaperYear}
                        className="rounded-lg"
                      />
                      <p className="text-[11px] text-muted-foreground">
                        Which year's paper is this? Students filter by it.
                      </p>
                    </div>
                    {/* Divider between the year field and description. */}
                    <div className="border-t border-border" />
                  </>
                )}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Description <span className="text-destructive">*</span></Label>
                  <TransliterateTextarea
                    lang={activeLanguage}
                    value={examDescriptionTrans[activeLanguage] || ""}
                    onValueChange={(text) => setExamDescriptionTrans((prev) => ({ ...prev, [activeLanguage]: text }))}
                    rows={4}
                    placeholder={`Brief description of the exam in ${AVAILABLE_LANGUAGES.find(l => l.code === activeLanguage)?.label || 'this language'}...`}
                  />
                </div>
                <div className="space-y-1.5">
                  {/* flex-wrap + ml-auto: this column is narrow, and a label
                      plus two or three actions does not fit on one line at
                      every width. The actions drop under the label as a group,
                      still right-aligned, instead of squeezing it. */}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">General Instruction <span className="text-destructive">*</span></Label>
                    <span className="ml-auto inline-flex items-center gap-0.5">
                      <InstructionTemplateAction
                        lang={activeLanguage}
                        value={generalInstructionTrans[activeLanguage] || ""}
                        onFill={(text) => setGeneralInstructionTrans((prev) => ({ ...prev, [activeLanguage]: text }))}
                      />
                      <InstructionPreviewButton
                        heading="General Instructions"
                        lang={activeLanguage}
                        text={generalInstructionTrans[activeLanguage] || ""}
                      />
                    </span>
                  </div>
                  <TransliterateTextarea
                    lang={activeLanguage}
                    value={generalInstructionTrans[activeLanguage] || ""}
                    onValueChange={(text) => setGeneralInstructionTrans((prev) => ({ ...prev, [activeLanguage]: text }))}
                    // Grows for filled-in template text — see rowsForText.
                    // ~40 chars per visual row in this sidebar column.
                    rows={rowsForText(generalInstructionTrans[activeLanguage] || "", 4, 16, 40)}
                    placeholder={`General instructions for all candidates in ${AVAILABLE_LANGUAGES.find(l => l.code === activeLanguage)?.label || 'this language'}...`}
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Exam Instruction</Label>
                    <span className="ml-auto inline-flex items-center gap-0.5">
                      <GenerateExamInstruction
                        lang={activeLanguage}
                        value={examSpecificInstructionTrans[activeLanguage] || ""}
                        onFill={(text) => setExamSpecificInstructionTrans((prev) => ({ ...prev, [activeLanguage]: text }))}
                        collectFacts={collectExamFacts}
                        onError={(message) => toast({ title: "Nothing generated", description: message })}
                      />
                      <InstructionPreviewButton
                        heading="Exam Instructions"
                        lang={activeLanguage}
                        text={examSpecificInstructionTrans[activeLanguage] || ""}
                        // The table and the adjusted text the student page adds
                        // around this box — read fresh on every open.
                        loadPaper={() =>
                          collectPaperPreview({
                            examId: examId ?? null,
                            text: examSpecificInstructionTrans[activeLanguage] || "",
                            lang: activeLanguage,
                            sections,
                            allSections,
                            primaryLanguage,
                            allowSectionSwitching,
                            totalTimeMinutes,
                            timingGroups,
                            resolvedGroupIds,
                          })
                        }
                      />
                    </span>
                  </div>
                  <TransliterateTextarea
                    lang={activeLanguage}
                    value={examSpecificInstructionTrans[activeLanguage] || ""}
                    onValueChange={(text) => setExamSpecificInstructionTrans((prev) => ({ ...prev, [activeLanguage]: text }))}
                    // Grows for generated text — see rowsForText.
                    // ~40 chars per visual row in this sidebar column.
                    rows={rowsForText(examSpecificInstructionTrans[activeLanguage] || "", 4, 16, 40)}
                    placeholder={`Specific instructions for the exam in ${AVAILABLE_LANGUAGES.find(l => l.code === activeLanguage)?.label || 'this language'}...`}
                  />
                </div>
              </CardContent>
            )}
          </Card>

          {/* Marks — its own section between Exam Instruction and Sections.
              Edit opens the same sheet the toolbar button used to; the eye
              previews the resolved scheme. The sheet writes in the primary
              language only, so a non-primary tab is bounced with a toast. */}
          <Card className="rounded-2xl border-border/60 shadow-sm overflow-hidden">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 px-5 py-4">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                  <Scale className="h-4 w-4 text-primary" />
                </div>
                <div>
                  <CardTitle className="text-sm font-bold">Marks</CardTitle>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    How right, wrong and skipped answers score. Preview it, or Edit to change.
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-0.5">
                <button
                  type="button"
                  disabled={exam?.is_published}
                  onClick={() => {
                    if (exam?.is_published) return;
                    if (isMultiLang && !isPrimaryLanguage) {
                      toast({
                        title: "Marks are managed in the primary language",
                        description: `Switch to ${AVAILABLE_LANGUAGES.find(l => l.code === primaryLanguage)?.label || primaryLanguage} to configure marks.`,
                        variant: "destructive",
                      });
                      return;
                    }
                    setShowMarksSheet(true);
                  }}
                  className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md px-2 text-[11px] font-semibold text-primary outline-none transition-colors hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-primary/40 disabled:pointer-events-none disabled:opacity-50"
                  title={exam?.is_published ? "Unpublish the exam to edit marks" : "Set how right, wrong and skipped answers score"}
                >
                  <Edit className="h-3.5 w-3.5" />
                  Edit
                </button>
                <MarksPreviewButton
                  sections={sections}
                  questions={questions}
                  resolveConfig={marksModule.resolveQuestionConfig}
                  totalMaxMarks={marksModule.totalMaxMarks}
                  showMarksInSimulator={marksModule.examConfig?.show_marks_in_simulator ?? true}
                  isScoringEnabled={marksModule.isScoringEnabled}
                  lang={activeLanguage}
                  // "Edit" inside the preview opens the same Marks sheet,
                  // under the same guards as the Edit button beside it.
                  onEdit={() => {
                    if (exam?.is_published) return;
                    if (isMultiLang && !isPrimaryLanguage) {
                      toast({
                        title: "Marks are managed in the primary language",
                        description: `Switch to ${AVAILABLE_LANGUAGES.find(l => l.code === primaryLanguage)?.label || primaryLanguage} to configure marks.`,
                        variant: "destructive",
                      });
                      return;
                    }
                    setShowMarksSheet(true);
                  }}
                  // The student's own paper table (sections, questions,
                  // maximum marks) — read fresh on every open, exactly as
                  // the Exam Instruction preview does.
                  loadPaper={() =>
                    collectPaperPreview({
                      examId: examId ?? null,
                      text: examSpecificInstructionTrans[activeLanguage] || "",
                      lang: activeLanguage,
                      sections,
                      allSections,
                      primaryLanguage,
                      allowSectionSwitching,
                      totalTimeMinutes,
                      timingGroups,
                      resolvedGroupIds,
                    })
                  }
                />
              </span>
            </CardHeader>
          </Card>

          {/* Sections Management */}
          <Card className="rounded-2xl border-border/60 shadow-sm overflow-hidden">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 px-5 py-4">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                  <Layers className="h-4 w-4 text-primary" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <CardTitle className="text-sm font-bold">Sections</CardTitle>
                    <span className="inline-flex items-center justify-center rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-bold text-primary tabular-nums">
                      {sections.length}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Drag to reorder
                    {allowSectionSwitching && (
                      <>
                        {" · "}
                        <span className="text-primary font-semibold">switching on</span>
                      </>
                    )}
                  </p>
                </div>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0 rounded-lg text-muted-foreground"
                onClick={() => setIsSectionsCollapsed(!isSectionsCollapsed)}
              >
                {isSectionsCollapsed ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronUp className="h-4 w-4" />
                )}
              </Button>
            </CardHeader>
            {!isSectionsCollapsed && (
              <CardContent className="space-y-2.5 px-4 pb-4 pt-1">
                {/* How the paper is timed — decides what the rows below mean */}
                <SectionNavigationControl
                  allowSwitching={allowSectionSwitching}
                  totalMinutes={totalTimeMinutes}
                  sectionMinutesSum={sumSectionMinutes(sections)}
                  sectionCount={sections.length}
                  onToggle={handleToggleSectionSwitching}
                  onTotalMinutesChange={handleTotalTimeChange}
                  busy={savingNavMode}
                />

                {/* The control above and the rows below are both rounded, both
                    tinted primary when switching is on, and were 10px apart —
                    they read as one run of cards. This says where the setting
                    ends and the list starts, and labels what is starting. */}
                <div className="flex items-center gap-2.5 pt-2 pb-0.5">
                  <span className="h-px flex-1 bg-border" />
                  <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
                    {sections.length} {sections.length === 1 ? "section" : "sections"}
                  </span>
                  <span className="h-px flex-1 bg-border" />
                </div>

                {/* Timing groups — "these sections share one clock". Structure
                    is edited on the PRIMARY language tab only; other tabs see a
                    read-only mirror and may translate the group's name. While
                    whole-paper switching is on, groups do not apply (the rows
                    are kept, like the section minutes, and come back). */}
                {!allowSectionSwitching && isPrimaryLanguage && sections.length >= 2 && (
                  groupSelectMode ? (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/[0.05] px-2.5 py-2">
                      <span className="min-w-0 text-[11px] font-medium leading-snug text-muted-foreground">
                        {selectedForGroup.length < 2 ? (
                          "Pick 2+ sections to share one clock"
                        ) : (
                          <>
                            {selectedForGroup.length} selected ·{" "}
                            <span className="font-bold tabular-nums text-primary">
                              {sumSectionMinutes(
                                sections.filter((s) => selectedForGroup.includes(s.id))
                              )}{" "}
                              min
                            </span>{" "}
                            pool
                          </>
                        )}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs"
                          onClick={() => {
                            setGroupSelectMode(false);
                            setSelectedForGroup([]);
                          }}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          className="h-7 gap-1 px-2.5 text-xs"
                          disabled={selectedForGroup.length < 2 || savingGroups}
                          onClick={handleCreateGroup}
                        >
                          {savingGroups ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Check className="h-3 w-3" />
                          )}
                          Group{selectedForGroup.length >= 2 ? ` ${selectedForGroup.length}` : ""} sections
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      // hover:bg is explicit because the outline variant's own
                      // hover is solid accent-purple — combined with
                      // hover:text-primary that was purple-on-purple, an
                      // invisible label. Same treatment as Add Section below.
                      className="h-8 w-full gap-1.5 rounded-xl border-dashed text-xs text-muted-foreground hover:border-primary/40 hover:bg-primary/[0.03] hover:text-primary"
                      onClick={() => {
                        setGroupSelectMode(true);
                        setSelectedForGroup([]);
                      }}
                      title="Pick sections that should share one clock — like Session I of a two-session paper. Marks stay per section."
                    >
                      <Hourglass className="h-3.5 w-3.5" />
                      Group sections to share one clock
                    </Button>
                  )
                )}
                {allowSectionSwitching && timingGroups.length > 0 && (
                  <p className="rounded-lg bg-muted/50 px-2.5 py-1.5 text-[11px] leading-snug text-muted-foreground">
                    Timing groups don't apply while the whole paper shares one clock. They come
                    back when section switching is turned off.
                  </p>
                )}
                {!allowSectionSwitching && !isPrimaryLanguage && groupedPaper && (
                  <p className="rounded-lg bg-muted/50 px-2.5 py-1.5 text-[11px] leading-snug text-muted-foreground">
                    Grouping is managed on the{" "}
                    {AVAILABLE_LANGUAGES.find((l) => l.code === primaryLanguage)?.label ||
                      primaryLanguage}{" "}
                    tab. Group names can be translated here.
                  </p>
                )}

                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragEnd={handleSectionDragEnd}
                >
                  <SortableContext
                    items={sections.map((s) => s.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    {sectionRuns.map((run) => {
                      const renderSectionRow = (s: Section) => {
                        const index = sections.findIndex((x) => x.id === s.id);
                        const qCount = sectionQuestionCount(s.id);
                        return (
                      <SortableSectionItem key={s.id} id={s.id} disabled={isMultiLang && !isPrimaryLanguage}>
                        <div
                          className={`relative cursor-pointer transition-all overflow-hidden ${
                            run.group
                              ? // Inside a group: flat rows on the rail — the
                                // container carries the border so the members
                                // don't repeat it.
                                `p-2.5 pl-3 rounded-lg border ${
                                  section?.id === s.id
                                    ? "border-primary/30 bg-background shadow-sm"
                                    : "border-transparent bg-background/70 hover:bg-background"
                                }`
                              : `p-3 pl-4 rounded-xl border ${
                                  section?.id === s.id
                                    ? "border-primary/40 bg-primary/[0.04] shadow-sm ring-1 ring-primary/20"
                                    : "border-border/70 bg-card hover:border-primary/25 hover:bg-muted/40"
                                }`
                          }${
                            groupSelectMode && selectedForGroup.includes(s.id)
                              ? " ring-2 ring-primary/60 border-primary/40"
                              : ""
                          }`}
                          onClick={() => {
                            if (groupSelectMode) {
                              setSelectedForGroup((prev) =>
                                prev.includes(s.id)
                                  ? prev.filter((id) => id !== s.id)
                                  : [...prev, s.id]
                              );
                              return;
                            }
                            handleSectionChange(s.id);
                          }}
                        >
                          {section?.id === s.id && (
                            <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-primary" />
                          )}
                          <div className={`flex flex-col gap-1 ${run.group ? "" : "mb-2"}`}>
                            <span className={`text-[10px] font-bold uppercase tracking-widest ${section?.id === s.id ? "text-primary" : "text-muted-foreground"}`}>Section {index + 1}</span>
                            <div className="flex justify-between items-start gap-2 w-full">
                            {groupSelectMode && (
                              <Checkbox
                                className="mt-1 shrink-0"
                                checked={selectedForGroup.includes(s.id)}
                                onCheckedChange={(checked) =>
                                  setSelectedForGroup((prev) =>
                                    checked === true
                                      ? prev.includes(s.id)
                                        ? prev
                                        : [...prev, s.id]
                                      : prev.filter((id) => id !== s.id)
                                  )
                                }
                                onClick={(e) => e.stopPropagation()}
                              />
                            )}
                            <SectionNameEditor
                              lang={activeLanguage}
                              value={s.name}
                              onValueChange={(text) => handleLocalUpdateSection(s.id, { name: text })}
                              onCommit={(name) => handleUpdateSection(s.id, { name })}
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 rounded-md text-muted-foreground/60 hover:text-destructive hover:bg-destructive/10 shrink-0"
                              onClick={(e) => {
                                e.stopPropagation();
                                e.preventDefault();
                                handleDeleteSectionClick(s.id);
                              }}
                              disabled={isMultiLang && !isPrimaryLanguage}
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                            </div>
                          </div>
                          {/* The row's facts line: how long it runs and how
                              much there is to do. A grouped member has no clock
                              of its own, so the count is all this line carries —
                              which is exactly why it is here and not inside the
                              timing ternary. */}
                          <div className="flex flex-wrap items-center gap-1.5">
                          {allowSectionSwitching ? (
                            // Switching on: the paper has one clock, so this
                            // section has no time of its own to show. The stored
                            // minutes are kept (not zeroed) so turning switching
                            // back off restores the paper as it was.
                            <TooltipProvider delayDuration={200}>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span
                                    // Same size and shape as the editable
                                    // MinutesField it replaces, so the row reads
                                    // as one control changing state.
                                    className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-transparent bg-muted/70 px-2 text-[11px] font-medium text-muted-foreground cursor-help"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <Hourglass className="h-3 w-3" />
                                    Timed as one paper
                                  </span>
                                </TooltipTrigger>
                                <TooltipContent side="bottom" className="max-w-[240px] text-xs">
                                  Section switching is on, so the whole paper shares one clock.
                                  This section's saved {s.time_minutes} min comes back if you
                                  turn switching off.
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          ) : run.group ? (
                            // In a timing group: the group header is the ONLY
                            // clock, so the member row carries no time chrome
                            // at all — a pill repeating "shared clock" on every
                            // row is the container's job said N times. The
                            // stored minutes are kept (not zeroed); the Ungroup
                            // tooltip is where "they come back" is promised.
                            null
                          ) : (
                            <MinutesField
                              minutes={s.time_minutes}
                              onLocalChange={(time_minutes) =>
                                handleLocalUpdateSection(s.id, { time_minutes })
                              }
                              onCommit={(time_minutes) => handleUpdateSection(s.id, { time_minutes })}
                            />
                          )}
                          {/* No chip at all while the count is unknown — a
                              section we have not counted yet must not be
                              described as empty. */}
                          {qCount !== undefined && (
                            <span
                              // Same height and pill shape as the clock beside
                              // it, so the two read as one line of facts about
                              // the section rather than two unrelated bits of UI.
                              className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-transparent bg-muted/60 px-2 text-[11px] font-medium text-muted-foreground"
                              title={
                                qCount === 0
                                  ? "This section has no questions yet"
                                  : `${qCount} question${qCount === 1 ? "" : "s"} in this section`
                              }
                            >
                              <ListChecks className="h-3 w-3 shrink-0" />
                              {qCount === 0 ? (
                                "No questions"
                              ) : (
                                <>
                                  <span className="font-bold tabular-nums text-foreground">
                                    {qCount}
                                  </span>
                                  {qCount === 1 ? "question" : "questions"}
                                </>
                              )}
                            </span>
                          )}
                          </div>
                        </div>
                      </SortableSectionItem>
                        );
                      };

                      if (!run.group) {
                        return run.sections.map(renderSectionRow);
                      }
                      return (
                        // A timing group: one container, one shared clock. The
                        // member rows inside stay individually sortable — the
                        // sortable ids are still the flat section list. The
                        // head strip owns everything the group IS (name, one
                        // clock, the way out); the rail under it owns what the
                        // group CONTAINS. Members carry no clock chrome of
                        // their own — the whole point is that they have none.
                        <div
                          key={`timing-group-${run.group.id}`}
                          className="rounded-2xl border border-primary/30 bg-primary/[0.03] shadow-sm"
                        >
                          <div className="space-y-1 rounded-t-2xl border-b border-primary/15 bg-primary/[0.06] px-3 pb-2 pt-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[10px] font-bold uppercase tracking-widest text-primary">
                                <Hourglass className="h-3 w-3 shrink-0" />
                                Shared clock
                              </span>
                              {isPrimaryLanguage && !groupSelectMode && (
                                <TooltipProvider delayDuration={200}>
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        className="h-6 gap-1 px-1.5 text-[11px] text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                        disabled={savingGroups}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleUngroup(run.group!);
                                        }}
                                      >
                                        <Ungroup className="h-3 w-3" />
                                        Ungroup
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent side="bottom" className="max-w-[240px] text-xs">
                                      Each section gets its own clock again — the minutes they
                                      had before grouping ({run.sections
                                        .map((m) => m.time_minutes)
                                        .join(" + ")}) come back if you ungroup.
                                    </TooltipContent>
                                  </Tooltip>
                                </TooltipProvider>
                              )}
                            </div>
                            <div className="flex items-start justify-between gap-2">
                              <SectionNameEditor
                                lang={activeLanguage}
                                value={
                                  groupNameDrafts[run.group.id] ??
                                  groupDisplayName(run.group, activeLanguage)
                                }
                                onValueChange={(text) =>
                                  setGroupNameDrafts((prev) => ({ ...prev, [run.group!.id]: text }))
                                }
                                onCommit={(name) => handleRenameGroup(run.group!, name)}
                              />
                              <GroupPoolField
                                poolMinutes={run.group.time_minutes ?? null}
                                memberSum={sumSectionMinutes(run.sections)}
                                onCommit={(minutes) => handleGroupPoolChange(run.group!, minutes)}
                                readOnly={!isPrimaryLanguage}
                              />
                            </div>
                          </div>
                          <div className="p-2 pt-2">
                            {/* One rail, all members on it: the bracket says
                                "these hang off one clock" without repeating it
                                on every row. */}
                            <div className="ml-1 space-y-2 border-l-2 border-primary/20 pl-2">
                              {run.sections.map(renderSectionRow)}
                            </div>
                            <p className="flex items-center gap-1.5 px-1 pt-2 text-[10px] font-medium leading-snug text-muted-foreground">
                              <ArrowLeftRight className="h-3 w-3 shrink-0 text-primary/60" />
                              Students move freely between these {run.sections.length} sections —
                              one clock, submitted together.
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </SortableContext>
                </DndContext>
                <div className="pt-1">
                  <Button
                    variant="outline"
                    className="w-full gap-2 rounded-xl border-dashed text-muted-foreground hover:text-primary hover:border-primary/40 hover:bg-primary/[0.03]"
                    onClick={handleAddSection}
                    disabled={addingSection || (isMultiLang && !isPrimaryLanguage)}
                  >
                    <Plus className="h-4 w-4" />
                    Add Section
                  </Button>
                </div>
              </CardContent>
            )}
          </Card>
                </div>
              </div>
            </div>

        {/* Right Content: Questions */}
        <div className={`col-span-12 space-y-5 transition-all duration-200 ${isSidebarCollapsed ? "lg:col-span-11" : "lg:col-span-9"}`}>
          {/* Questions List */}
          <Card className="rounded-2xl border-border/60 shadow-sm overflow-hidden">
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between space-y-2 sm:space-y-0 px-5 py-4 border-b border-border/50 bg-muted/30">
              <div className="flex items-center gap-3 w-full sm:w-auto min-w-0">
                <div className="h-9 w-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                  <ListChecks className="h-4 w-4 text-primary" />
                </div>
                <div className="flex items-center gap-2 min-w-0">
                  <CardTitle className="text-sm font-bold shrink-0">Questions</CardTitle>
                  <span className="inline-flex items-center justify-center rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-bold text-primary tabular-nums shrink-0">
                    {questions.length}
                  </span>
                </div>
                <Select
                  value={section?.id}
                  onValueChange={(value) => handleSectionChange(value)}
                >
                  <SelectTrigger className="h-9 flex-1 sm:w-[340px] rounded-lg bg-card ml-1">
                    <SelectValue placeholder="Select section" />
                  </SelectTrigger>
                  <SelectContent>
                    {sections.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setIsQuestionsCollapsed(!isQuestionsCollapsed)}
                className="self-end sm:self-auto h-8 w-8 p-0 rounded-lg text-muted-foreground"
              >
                {isQuestionsCollapsed ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronUp className="h-4 w-4" />
                )}
              </Button>
            </CardHeader>
            {!isQuestionsCollapsed && (
              <CardContent className="space-y-3 max-h-[520px] overflow-y-auto p-4 sm:p-5">
                {questions.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-10 text-center">
                    <div className="h-12 w-12 rounded-2xl bg-muted flex items-center justify-center mb-3">
                      <HelpCircle className="h-6 w-6 text-muted-foreground/60" />
                    </div>
                    <p className="text-sm font-semibold text-foreground">{section ? "No questions added yet" : "No sections created yet"}</p>
                    <p className="text-xs text-muted-foreground mt-1">{section ? "Snip from a PDF or add one manually below." : "Please create a section first to start adding questions."}</p>
                  </div>
                ) : (
                  <DndContext
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragStart={() => setExpandedQuestionId(null)}
                    onDragEnd={handleDragEnd}
                  >
                    <SortableContext
                      items={questions.map((q: any) => q.id)}
                      strategy={verticalListSortingStrategy}
                    >
                      {questions.map((q, idx) => {
                        const isExpanded = expandedQuestionId === q.id;
                        const questionErrors = getQuestionErrors(q);
                        const hasError = questionErrors.length > 0;
                        // A row is for RECOGNISING a question, not reading it: table
                        // data and images become chips, the prose stays a clamped
                        // line or two. See lib/questionPreview.js for why the old
                        // inline strip printed "&nbsp;" at the reader.
                        const preview = buildQuestionPreview(q.text);
                        const hasQuestionImage =
                          !!q.image_url || (Array.isArray(q.image_urls) && q.image_urls.length > 0) || preview.hasImage;
                        return (
                          <SortableQuestionItem key={q.id} id={q.id} disabled={isMultiLang && !isPrimaryLanguage}>
                            <div id={q.id} className={`border rounded-xl bg-card transition-all hover:shadow-sm ${hasError ? 'border-destructive/40 bg-destructive/[0.02]' : 'border-border/70 hover:border-primary/25'}`}>
                              <div className="flex items-start gap-3.5 p-4 group">
                                <div className={`relative flex items-center justify-center h-9 w-9 rounded-xl font-bold text-sm shrink-0 tabular-nums ${hasError ? 'bg-destructive/10 text-destructive' : 'bg-primary/10 text-primary'}`}>
                                  {idx + 1}
                                  {hasError && (
                                    <span
                                      className="absolute -top-1.5 -right-1.5 flex items-center justify-center"
                                      title="This question has issues: missing text, options, or correct answer"
                                    >
                                      <AlertCircle className="h-4 w-4 text-destructive fill-card" />
                                    </span>
                                  )}
                                </div>
                                <div className="flex-1 space-y-1.5 min-w-0">
                                  {/* The WHOLE question, never truncated: a creator checking a
                                      paper is reading the question, not identifying it, and a row
                                      cut off at two lines hid the half that carried the numbers.
                                      Rows are uneven as a result — that is the trade, made on
                                      purpose. The LaTeX is rendered rather than printed, since
                                      stripping tags leaves the source behind. */}
                                  <p
                                    className={`text-sm leading-snug break-words [&_.katex-display]:inline [&_.katex-display]:m-0 ${preview.isEmpty ? "font-medium italic text-muted-foreground" : "font-medium"}`}
                                    dangerouslySetInnerHTML={{
                                      __html: renderMathInText(preview.isEmpty ? previewFallbackLabel(preview) : preview.text),
                                    }}
                                  />
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="inline-flex items-center rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{q.answer_type}</span>
                                    {topics.visible && <QuestionTopicChip state={topics.stateOf(q)} path={topics.pathOf(q)} source={topics.sourceOf(q)} index={topics.index} busy={topics.busyId === q.id} onChange={(topicId) => topics.setTopic(q, topicId)} />}
                                    {/* The chips are the way back to what the row had to
                                        leave out. Buttons, not labels: naming a hidden table
                                        without offering to show it is its own frustration.
                                        stopPropagation keeps the click off the row behind. */}
                                    {preview.hasTable && (
                                      <button
                                        type="button"
                                        className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground hover:bg-foreground/10 hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                        title="Show this question's table"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setOpenAsset({
                                            kind: "table",
                                            label: `Question ${idx + 1} — Table`,
                                            tables: preview.tables,
                                            images: [],
                                          });
                                        }}
                                      >
                                        <TableIcon className="h-3 w-3" />
                                        Table
                                      </button>
                                    )}
                                    {hasQuestionImage && (
                                      <button
                                        type="button"
                                        className="inline-flex items-center gap-1 rounded-md bg-primary/[0.07] px-1.5 py-0.5 text-[10px] font-semibold text-primary ring-1 ring-inset ring-primary/15 hover:bg-primary/15 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                        title="Show this question's image"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setOpenAsset({
                                            kind: "image",
                                            label: `Question ${idx + 1} — Image`,
                                            tables: [],
                                            images: [
                                              ...questionImageList(q),
                                              ...preview.imageUrls,
                                            ],
                                          });
                                        }}
                                      >
                                        <ImageIcon className="h-3 w-3" />
                                        Image
                                      </button>
                                    )}
                                  </div>
                                  {hasError && (
                                    <p className="text-xs text-destructive font-medium">{questionErrors[0]}</p>
                                  )}
                                </div>
                                {/* Marks Schema Badge */}
                                <div
                                  className="flex items-center gap-1.5 shrink-0 cursor-pointer hover:opacity-80 transition-opacity"
                                  title="Click to edit marks for this question"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (exam?.is_published) {
                                      toast({
                                        title: "Cannot Edit Marks",
                                        description: "Unpublish the exam to edit marks.",
                                        variant: "destructive",
                                      });
                                      return;
                                    }
                                    if (isMultiLang && !isPrimaryLanguage) {
                                      toast({
                                        title: "Marks are managed in the primary language",
                                        description: `Switch to ${AVAILABLE_LANGUAGES.find(l => l.code === primaryLanguage)?.label || primaryLanguage} to configure marks.`,
                                        variant: "destructive",
                                      });
                                      return;
                                    }
                                    setMarksDeepLinkQuestionId(q.id);
                                    setMarksDeepLinkSectionId(section?.id);
                                    setShowMarksSheet(true);
                                  }}
                                >
                                  <MarksQuestionBadge config={marksResolvedConfigs.get(q.id) ?? null} size="sm" />
                                  {marksResolvedConfigs.get(q.id) && (
                                    <Edit className="h-3 w-3 text-muted-foreground/40 group-hover:text-primary transition-colors shrink-0" />
                                  )}
                                </div>
                                <div className="flex gap-1">
                                  {/* Always visible, unlike edit and delete: reading a
                                      question is what a creator does most, and a control
                                      that appears on hover is not there on a touch screen
                                      at all. */}
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10"
                                    title="Preview the whole question with its answer key"
                                    aria-label={`Preview question ${idx + 1}`}
                                    onClick={() => setPreviewQuestionIdx(idx)}
                                  >
                                    <Eye className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground"
                                    onClick={() => setExpandedQuestionId(isExpanded ? null : q.id)}
                                  >
                                    {isExpanded ? (
                                      <ChevronUp className="h-4 w-4" />
                                    ) : (
                                      <ChevronDown className="h-4 w-4" />
                                    )}
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity"
                                    onClick={() => handleEditQuestion(q)}
                                  >
                                    <Edit className="h-4 w-4" />
                                  </Button>
                                  {(!isMultiLang || isPrimaryLanguage) && (
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8 rounded-lg text-destructive hover:bg-destructive/10 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity"
                                      onClick={() => handleDeleteQuestionClick(q.id)}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  )}
                                </div>
                              </div>

                              {isExpanded && (
                                <div className="px-4 pb-4 pt-4 border-t border-dashed border-border/70 space-y-4">
                                  {q.image_url && (
                                    <div className="border border-border/70 rounded-xl p-4 bg-muted/40">
                                      <Label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">Question Image</Label>
                                      <img
                                        src={q.image_url}
                                        alt="Question"
                                        className="max-w-full h-auto rounded-lg"
                                      />
                                    </div>
                                  )}

                                  {/* Auto-snip retry: possible whenever the import stored the AI's
                                      image_region and this section still has its source PDF. */}
                                  {q.image_region?.page && section?.pdf_url && (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      disabled={resnippingId === q.id}
                                      onClick={() => handleAutoResnip(q)}
                                    >
                                      {resnippingId === q.id
                                        ? "Snipping from PDF…"
                                        : q.image_url || (q.image_urls && q.image_urls.length > 0)
                                          ? "Re-snip image from PDF"
                                          : "Auto-snip image from PDF"}
                                    </Button>
                                  )}

                                  {q.text && (() => {
                                    // Extract passage section if present
                                    const passageSectionMatch = q.text.match(/<div class="passage-section">([\s\S]*?)<\/div>\s*<div class="question-section">/);
                                    const questionSectionMatch = q.text.match(/<div class="question-section">([\s\S]*?)<\/div>$/);
                                    const hasPassageSection = passageSectionMatch !== null;

                                    return (
                                      <>
                                        {hasPassageSection && passageSectionMatch && (
                                          <div className="border border-primary/15 rounded-xl p-4 bg-primary/[0.03]">
                                            <Label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-primary">Passage</Label>
                                            <div className="text-sm leading-relaxed" dangerouslySetInnerHTML={{ __html: renderMathInHtml(passageSectionMatch[1]) }} />
                                          </div>
                                        )}
                                        <div>
                                          <Label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">Question Text</Label>
                                          {/* The question as typed: editor markup stripped, LaTeX
                                              left as source. The row above shows how it READS;
                                              this shows what was WRITTEN — which the renderer hides,
                                              since it silently repairs import damage like the eaten
                                              \f of \frac. Styling spans are the editor's noise, not
                                              the author's text, so they come out. */}
                                          <div className="text-sm leading-relaxed p-3.5 bg-muted/40 border border-border/60 rounded-xl break-words">
                                            {htmlToPlainText(
                                              hasPassageSection && questionSectionMatch
                                                ? questionSectionMatch[1]
                                                : q.text
                                            )}
                                          </div>
                                        </div>
                                      </>
                                    );
                                  })()}

                                  <div>
                                    <Label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">Question Type</Label>
                                    <span className="inline-flex items-center rounded-lg bg-muted px-2.5 py-1 text-xs font-semibold text-foreground/80">
                                      {q.answer_type === "single" ? "Multiple Choice (Single)" :
                                        q.answer_type === "multi" ? "Multiple Choice (Multiple)" :
                                          q.answer_type === "numeric" ? "Numeric" : "Text"}
                                    </span>
                                  </div>

                                  {(q.answer_type === "single" || q.answer_type === "multi") && q.options && (
                                    <div>
                                      <Label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">Options</Label>
                                      <div className="space-y-1.5">
                                        {(Array.isArray(q.options) ? q.options : []).map((opt: string, optIdx: number) => (
                                          <div key={optIdx} className="flex items-start gap-2.5 p-2 pl-2.5 bg-muted/40 border border-border/50 rounded-lg">
                                            <span className="flex items-center justify-center h-6 w-6 rounded-md bg-card border border-border/70 font-bold text-[11px] text-muted-foreground shrink-0">{String.fromCharCode(65 + optIdx)}</span>
                                            <div className="min-w-0">
                                              {!isRichTextEmpty(opt) && <span className="text-sm" dangerouslySetInnerHTML={{ __html: renderMathInRichText(opt) }} />}
                                              {Array.isArray(q.option_image_urls) && q.option_image_urls[optIdx] && (
                                                <img
                                                  src={q.option_image_urls[optIdx]!}
                                                  alt={`Option ${String.fromCharCode(65 + optIdx)}`}
                                                  className="max-h-24 rounded-md border border-border/60 mt-1"
                                                />
                                              )}
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  )}

                                  <div>
                                    <div className="flex items-center justify-between mb-2">
                                      <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Correct Answer{q.answer_type === "multi" ? "s" : ""}</Label>
                                      {(!isMultiLang || isPrimaryLanguage) && inlineAnswerQuestionId !== q.id && (
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          className="h-7 w-7 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10"
                                          onClick={() => startInlineAnswerEdit(q)}
                                          title="Edit correct answer"
                                        >
                                          <Edit className="h-4 w-4" />
                                        </Button>
                                      )}
                                    </div>

                                    {inlineAnswerQuestionId === q.id ? (
                                      <div className="space-y-3">
                                        {q.answer_type === "single" ? (
                                          <Select
                                            value={typeof inlineAnswerDraft === "string" ? inlineAnswerDraft : ""}
                                            onValueChange={(val) => setInlineAnswerDraft(val)}
                                          >
                                            {/* Grows with its content: a fraction or a picture is taller than one line. */}
                                            <SelectTrigger className="h-auto min-h-10 text-left [&>span]:block [&>span]:overflow-visible">
                                              <SelectValue placeholder="Select correct option" />
                                            </SelectTrigger>
                                            <SelectContent className="max-w-[var(--radix-select-trigger-width)]">
                                              {(Array.isArray(q.options) ? q.options : []).map((opt: string, idx: number) => {
                                                const hasImage = Array.isArray(q.option_image_urls) && !!q.option_image_urls[idx];
                                                return isOptionFilled(opt, hasImage) ? (
                                                  <SelectItem
                                                    key={idx}
                                                    value={String(idx)}
                                                    // Type-ahead only; the row itself shows what the student sees.
                                                    textValue={`${String.fromCharCode(65 + idx)}. ${!isRichTextEmpty(opt) ? htmlToPlainText(opt) : "(image option)"}`}
                                                  >
                                                    <AnswerOptionLabel
                                                      marker={`${String.fromCharCode(65 + idx)}.`}
                                                      option={opt}
                                                      imageUrl={q.option_image_urls?.[idx]}
                                                    />
                                                  </SelectItem>
                                                ) : null;
                                              })}
                                            </SelectContent>
                                          </Select>
                                        ) : q.answer_type === "multi" ? (
                                          /*
                                            Square tick boxes, sized and rounded explicitly: `rounded-sm`
                                            resolves off --radius (0.875rem), which on a 16px control is a
                                            full circle, so the stock checkbox read as a single-answer radio.
                                          */
                                          <div className="space-y-2 border border-border/70 rounded-xl p-3 bg-muted/30">
                                            <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                                              <ListChecks className="h-3.5 w-3.5" />
                                              Multiple correct — tick every option that is right
                                            </p>
                                            {(Array.isArray(q.options) ? q.options : []).map((opt: string, idx: number) => {
                                              const idxStr = String(idx);
                                              const hasImage = Array.isArray(q.option_image_urls) && !!q.option_image_urls[idx];
                                              const isEmpty = !isOptionFilled(opt, hasImage);
                                              const draftArr = Array.isArray(inlineAnswerDraft) ? inlineAnswerDraft : [];
                                              const isChecked = draftArr.includes(idxStr);
                                              return (
                                                <div key={idx} className={`flex items-start space-x-2 ${isEmpty ? "opacity-40" : ""}`}>
                                                  <Checkbox
                                                    id={`inline-opt-${q.id}-${idx}`}
                                                    className="mt-[3px] h-[18px] w-[18px] rounded-[4px]"
                                                    checked={isChecked}
                                                    onCheckedChange={() => toggleInlineMultiAnswer(idx)}
                                                    disabled={isEmpty}
                                                  />
                                                  <label
                                                    htmlFor={`inline-opt-${q.id}-${idx}`}
                                                    className={`min-w-0 flex-1 text-sm cursor-pointer ${isChecked ? "font-semibold text-foreground" : "font-medium"}`}
                                                  >
                                                    <AnswerOptionLabel
                                                      marker={`${String.fromCharCode(65 + idx)}.`}
                                                      option={opt}
                                                      imageUrl={q.option_image_urls?.[idx]}
                                                      emptyLabel="(empty)"
                                                    />
                                                  </label>
                                                </div>
                                              );
                                            })}
                                            {countFilledOptions(q.options, q.option_image_urls) === 0 && (
                                              <p className="text-sm text-muted-foreground">No options available.</p>
                                            )}
                                          </div>
                                        ) : (
                                          <Input
                                            placeholder="Enter correct answer"
                                            value={typeof inlineAnswerDraft === "string" ? inlineAnswerDraft : ""}
                                            onChange={(e) => setInlineAnswerDraft(e.target.value)}
                                          />
                                        )}
                                        <div className="flex gap-2">
                                          <Button size="sm" className="rounded-lg" onClick={() => saveInlineAnswer(q)} disabled={savingInlineAnswer}>
                                            <Check className="h-4 w-4 mr-1" /> Save
                                          </Button>
                                          <Button size="sm" variant="outline" className="rounded-lg" onClick={cancelInlineAnswerEdit} disabled={savingInlineAnswer}>
                                            <X className="h-4 w-4 mr-1" /> Cancel
                                          </Button>
                                        </div>
                                      </div>
                                    ) : (
                                      <div className="flex items-start gap-2.5 p-3 bg-success/[0.06] border border-success/25 rounded-xl">
                                        {/* Square for multi, circle for single — same grammar as the picker. */}
                                        <span className={`flex items-center justify-center h-5 w-5 bg-success/15 shrink-0 mt-0.5 ${q.answer_type === "multi" ? "rounded-[5px]" : "rounded-full"}`}>
                                          <Check className="h-3 w-3 text-success" />
                                        </span>
                                        {Array.isArray(q.correct_answer) ? (
                                          <div className="space-y-1">
                                            {q.answer_type === "multi" && (
                                              <p className="text-[11px] font-semibold uppercase tracking-wide text-success/80">
                                                All {q.correct_answer.length} must be selected
                                              </p>
                                            )}
                                            {q.correct_answer.map((ans: string, ansIdx: number) => {
                                              const idx = Number(ans);
                                              const resolved = !isNaN(idx) && Array.isArray(q.options) && idx >= 0 && idx < q.options.length
                                                ? `${String.fromCharCode(65 + idx)}. ${renderMathInRichText(q.options[idx] || "")}`
                                                : renderMathInRichText(ans);
                                              return (
                                                <div key={ansIdx} className="text-sm font-semibold text-success" dangerouslySetInnerHTML={{ __html: resolved }} />
                                              );
                                            })}
                                          </div>
                                        ) : (
                                          <p
                                            className="text-sm font-semibold text-success"
                                            dangerouslySetInnerHTML={{
                                              __html: q.correct_answer !== null && q.correct_answer !== undefined && q.correct_answer !== ""
                                                ? (() => { const idx = Number(q.correct_answer); return !isNaN(idx) && Array.isArray(q.options) && idx >= 0 && idx < q.options.length
                                                  ? `${String.fromCharCode(65 + idx)}. ${renderMathInRichText(q.options[idx] || "")}`
                                                  : renderMathInRichText(q.correct_answer); })()
                                                : "Not specified"
                                            }}
                                          />
                                        )}
                                      </div>
                                    )}
                                  </div>

                                  {/* Marking Schema */}
                                  {(() => {
                                    const resolvedConfig = marksResolvedConfigs.get(q.id);
                                    if (!resolvedConfig) return null;
                                    return (
                                      <div>
                                        <Label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">Marking Schema</Label>
                                        <div className="p-3 bg-primary/[0.04] border border-primary/15 rounded-xl">
                                          <div className="flex items-center justify-between">
                                            <div className="flex items-center gap-4">
                                              <div className="flex items-center gap-1.5">
                                                <span className="text-xs font-bold text-success-foreground bg-success rounded-full px-2 py-0.5 tabular-nums">+{formatMarks(resolvedConfig.marks_correct)}</span>
                                                <span className="text-xs text-muted-foreground">Correct</span>
                                              </div>
                                              <div className="flex items-center gap-1.5">
                                                <span className={`text-xs font-bold rounded-full px-2 py-0.5 tabular-nums ${resolvedConfig.marks_wrong > 0 ? 'text-destructive-foreground bg-destructive' : 'bg-muted text-muted-foreground'}`}>−{formatMarks(resolvedConfig.marks_wrong)}</span>
                                                <span className="text-xs text-muted-foreground">Wrong</span>
                                              </div>
                                              {resolvedConfig.marks_skipped > 0 && (
                                                <div className="flex items-center gap-1.5">
                                                  <span className="text-xs font-bold text-white bg-muted-foreground/60 rounded-full px-2 py-0.5 tabular-nums">−{formatMarks(resolvedConfig.marks_skipped)}</span>
                                                  <span className="text-xs text-muted-foreground">Skipped</span>
                                                </div>
                                              )}
                                            </div>
                                            {!exam?.is_published && isPrimaryLanguage && (
                                              <Button
                                                variant="ghost"
                                                size="sm"
                                                className="text-xs text-primary hover:text-primary hover:bg-primary/10 h-7 px-2 rounded-lg"
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  setMarksDeepLinkQuestionId(q.id);
                                                  setMarksDeepLinkSectionId(section?.id);
                                                  setShowMarksSheet(true);
                                                }}
                                              >
                                                <Edit className="h-3 w-3 mr-1" />
                                                Edit Marks
                                              </Button>
                                            )}
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })()}
                                </div>
                              )}
                            </div>
                          </SortableQuestionItem>
                        );
                      })}
                    </SortableContext>
                  </DndContext>
                )}
              </CardContent>
            )}
          </Card>

          {/* Add/Edit Question Form */}
          {!section ? (
            /* No section yet: lock the Add Question card */
            <Card className="rounded-2xl border-border/60 shadow-sm">
              <CardContent className="py-14">
                <div className="text-center space-y-3">
                  <div className="w-14 h-14 bg-warning/15 text-warning rounded-2xl flex items-center justify-center mx-auto">
                    <Layers className="w-6 h-6" />
                  </div>
                  <h3 className="text-lg font-bold">Create a Section First</h3>
                  <p className="text-muted-foreground max-w-md mx-auto text-sm leading-relaxed">
                    Questions live inside sections. Please create a section first to start adding questions.
                  </p>
                  <Button
                    variant="outline"
                    className="mt-2 rounded-lg gap-2"
                    onClick={handleAddSection}
                    disabled={addingSection || (isMultiLang && !isPrimaryLanguage)}
                  >
                    <Plus className="h-4 w-4" />
                    Add Section
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : isMultiLang && !isPrimaryLanguage && !editingQuestionId ? (
            /* Secondary Language: Lock the Add Question card */
            <Card className="rounded-2xl border-border/60 shadow-sm">
              <CardContent className="py-14">
                <div className="text-center space-y-3">
                  <div className="w-14 h-14 bg-warning/15 text-warning rounded-2xl flex items-center justify-center mx-auto">
                    <Lock className="w-6 h-6" />
                  </div>
                  <h3 className="text-lg font-bold">Questions Can Only Be Added in the Primary Language</h3>
                  <p className="text-muted-foreground max-w-md mx-auto text-sm leading-relaxed">
                    New questions must be created in {AVAILABLE_LANGUAGES.find(l => l.code === primaryLanguage)?.label || primaryLanguage}. They will automatically appear here for translation.
                  </p>
                  <Button
                    variant="outline"
                    className="mt-2 rounded-lg"
                    onClick={() => handleLanguageSwitch(primaryLanguage)}
                  >
                    Switch to {AVAILABLE_LANGUAGES.find(l => l.code === primaryLanguage)?.label || primaryLanguage} (Primary)
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
          <Card ref={questionFormRef} className="rounded-2xl border-border/60 shadow-sm overflow-hidden">
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between space-y-3 sm:space-y-0 px-5 py-4 border-b border-border/50 bg-muted/30">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                  {editingQuestionId ? <Edit className="h-4 w-4 text-primary" /> : <Plus className="h-4 w-4 text-primary" />}
                </div>
                <div>
                  <CardTitle className="text-sm font-bold">{editingQuestionId ? "Edit Question" : "Add Question"}</CardTitle>
                  <p className="text-[11px] text-muted-foreground mt-0.5">{editingQuestionId ? "Update the selected question" : "Snip from PDF, write it, or import with AI"}</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground hidden sm:inline-block">Format</span>
                <Select value={questionFormat} onValueChange={setQuestionFormat}>
                  <SelectTrigger className="w-full sm:w-[280px] h-auto py-2 rounded-lg bg-card">
                    <SelectValue placeholder="Select format" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="standard" className="py-2 group">
                      <div className="flex flex-col text-left">
                        <span className="font-bold text-foreground group-focus:text-white">Standard Question</span>
                        <span className="text-xs font-medium text-muted-foreground group-focus:text-white/80">Single question with options</span>
                      </div>
                    </SelectItem>
                    <SelectItem value="passage" className="py-2 group">
                      <div className="flex flex-col text-left">
                        <span className="font-bold text-foreground group-focus:text-white">Passage-based Question</span>
                        <span className="text-xs font-medium text-muted-foreground group-focus:text-white/80">Question linked to a shared passage</span>
                      </div>
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardHeader>
            <CardContent className="p-5">
              <Tabs defaultValue="pdf" className="w-full">
                <TabsList className="grid w-full grid-cols-2 mb-6 h-11 rounded-xl p-1">
                  <TabsTrigger value="pdf" className="rounded-lg text-xs sm:text-sm font-semibold"><span className="sm:hidden">Snip from PDF</span><span className="hidden sm:inline">PDF Snipping/Direct Upload</span></TabsTrigger>
                  <TabsTrigger value="ai" className="gap-1.5 rounded-lg text-xs sm:text-sm font-semibold">
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    Import with AI
                  </TabsTrigger>
                </TabsList>


                <TabsContent value="pdf" className="space-y-6">
                  <div className="space-y-2">
                    <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Upload PDF Document</Label>
                    <div className="flex gap-2">
                      <Button variant="outline" className="w-full h-14 rounded-xl border-dashed text-muted-foreground hover:text-primary hover:border-primary/40 hover:bg-primary/[0.03]" onClick={() => document.getElementById('pdf-upload')?.click()}>
                        <FileText className="mr-2 h-4 w-4" />
                        {section?.pdf_url ? "Change PDF File" : "Select PDF File"}
                        <input
                          id="pdf-upload"
                          type="file"
                          accept=".pdf"
                          className="hidden"
                          onChange={handlePdfUpload}
                        />
                      </Button>
                      {/* Get the uploaded file back — the stored object is named after a
                          timestamp, so the readable name travels in the URL. */}
                      {sectionPdfDownloadUrl && (
                        <Button
                          asChild
                          variant="outline"
                          className="h-14 shrink-0 rounded-xl px-4 font-semibold text-muted-foreground hover:text-primary hover:border-primary/40 hover:bg-primary/[0.03]"
                        >
                          <a
                            href={sectionPdfDownloadUrl}
                            download={sectionPdfFileName}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={`Download ${sectionPdfFileName}`}
                          >
                            <Download className="h-4 w-4 sm:mr-2" />
                            <span className="hidden sm:inline">Download</span>
                          </a>
                        </Button>
                      )}
                    </div>
                  </div>

                  {section?.pdf_url ? (
                    <div className="border border-border/70 rounded-xl overflow-hidden h-[600px] shadow-sm">
                      <Suspense fallback={<div className="flex items-center justify-center h-full text-sm text-muted-foreground">Loading PDF viewer…</div>}>
                        <PdfSnipper
                          pdfUrl={section.pdf_url}
                          onSnip={handleSnip}
                          onSnipPassage={questionFormat === "passage" ? handleSnipPassage : undefined}
                          onSnipOption={
                            (newQuestionType === "single" || newQuestionType === "multi") &&
                            !(isMultiLang && !isPrimaryLanguage && !!editingQuestionId)
                              ? setPendingOptionSnip
                              : undefined
                          }
                        />
                      </Suspense>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center text-center py-14 border border-dashed border-border rounded-xl bg-muted/30">
                      <div className="h-12 w-12 rounded-2xl bg-card border border-border/70 flex items-center justify-center mb-3 shadow-xs">
                        <FileText className="h-6 w-6 text-muted-foreground/60" />
                      </div>
                      <p className="text-sm font-semibold text-foreground">No PDF uploaded</p>
                      <p className="text-xs text-muted-foreground mt-1">Upload a PDF to start snipping questions.</p>
                    </div>
                  )}

                  {questionFormat === "passage" && (
                    <div className="pt-5 border-t border-dashed border-border/70">
                      <h3 className="text-xs font-bold uppercase tracking-widest text-primary mb-4">Passage Details</h3>
                      <div className="space-y-4 mb-6">
                        <div className="space-y-2 mb-4">
                          <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Passage Image</Label>
                          <div className="flex items-center gap-4">
                            <Button variant="outline" className="h-10 rounded-lg border-dashed text-muted-foreground hover:text-primary hover:border-primary/40" onClick={() => document.getElementById('pdf-passage-image-upload')?.click()}>
                              <Upload className="mr-2 h-4 w-4" />
                              Upload Image
                              <input
                                id="pdf-passage-image-upload"
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={handlePassageImageUpload}
                              />
                            </Button>
                            {passageImage && (
                              <span className="text-sm font-medium text-success flex items-center">
                                <Check className="mr-1 h-4 w-4" /> 1 Image attached
                              </span>
                            )}
                          </div>
                          {passageImage && (
                            <div className="mt-2 flex flex-wrap gap-2">
                              <div className="border border-border/70 rounded-xl p-2 bg-muted/40 w-fit relative group">
                                <img src={passageImage} alt="Passage" className="h-32 object-contain rounded-lg" />
                                <button
                                  onClick={handlePassageImageRemove}
                                  className="absolute -top-2 -right-2 bg-destructive text-destructive-foreground rounded-full p-1 shadow-md hover:bg-destructive/90 transition-colors opacity-0 group-hover:opacity-100 focus:opacity-100"
                                  title="Remove image"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                        <div className="space-y-2">
                          <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Passage Text</Label>
                          <RichTextEditor
                            value={passageText}
                            onChange={setPassageText}
                            placeholder="Enter the passage text here..."
                            className="min-h-[150px]"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  <div ref={questionDetailsRef} className="pt-5 border-t border-dashed border-border/70">
                    <div className="flex justify-between items-start mb-0">
                      <h3 className="text-xs font-bold uppercase tracking-widest text-primary">Question Details</h3>
                      {editingQuestionId && (
                        <div className="flex flex-col gap-2">
                          <Button onClick={() => handleUpdateQuestion()} size="sm" className="rounded-lg btn-primary-glow">
                            <Save className="mr-2 h-4 w-4" />
                            Update
                          </Button>
                          <Button variant="outline" onClick={handleCancelEdit} size="sm" className="rounded-lg">
                            Cancel
                          </Button>
                        </div>
                      )}
                    </div>

                    {isMultiLang && !editingQuestionId && (
                      <div className="bg-primary/[0.04] border border-primary/15 text-foreground/80 text-sm p-3.5 rounded-xl flex items-start gap-3 mt-3 mb-4">
                        <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                          <Globe className="h-4 w-4 text-primary" />
                        </div>
                        <div>
                          <p className="font-semibold text-foreground mb-0.5">Multi-Language Exam</p>
                          <p>Adding a new question here will automatically create linked placeholder questions in all other language variants. This keeps your exam structure perfectly synced.</p>
                        </div>
                      </div>
                    )}
                    <QuestionForm
                      text={newQuestionText}
                      setText={setNewQuestionText}
                      type={newQuestionType}
                      setType={setNewQuestionType}
                      options={newQuestionOptions}
                      setOptions={setNewQuestionOptions}
                      correct={newQuestionCorrect}
                      setCorrect={(v) => setNewQuestionCorrect(Array.isArray(v) ? v.map(String) : String(v))}
                      images={newQuestionImages}
                      onImageRemove={(idx) => {
                        const newImages = [...newQuestionImages];
                        newImages.splice(idx, 1);
                        setNewQuestionImages(newImages);
                      }}
                      onImageUpload={handleImageUpload}
                      onAdd={() => (editingQuestionId ? handleUpdateQuestion() : handleAddQuestion())}
                      showImageUpload={true}
                      isEditing={!!editingQuestionId}
                      lang={activeLanguage}
                      lockStructure={isMultiLang && !isPrimaryLanguage && !!editingQuestionId}
                      optionImages={newQuestionOptionImages}
                      onOptionImageUpload={handleOptionImageUpload}
                      onOptionImageRemove={handleOptionImageRemove}
                      onRemoveOption={handleRemoveOptionRow}
                      optionImageBusy={optionImageBusy}
                    />

                    {/* Destination picker for "Snip & Attach Answer" above. */}
                    <SnipOptionDialog
                      blob={pendingOptionSnip}
                      options={newQuestionOptions}
                      optionImages={newQuestionOptionImages}
                      busy={optionImageBusy}
                      onAttach={handleAttachSnipToOption}
                      onAttachToNew={handleAttachSnipToNewOption}
                      onCancel={() => setPendingOptionSnip(null)}
                    />
                  </div>
                </TabsContent>

                <TabsContent value="ai" className="space-y-6">
                  {/* The two bulk routes, where creators add questions. Creators an
                      admin has granted "Import from PDF" get it first (same gate and
                      same disabled rule as the ⋮ menu item); everyone else gets the
                      ChatGPT route, which costs us no Gemini quota. */}
                  <div className="text-center py-10 px-5 border border-primary/15 rounded-2xl bg-gradient-surface">
                    <div className="w-14 h-14 bg-gradient-brand text-white rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-glow">
                      <Sparkles className="w-7 h-7" aria-hidden="true" />
                    </div>
                    {canUseAiImport ? (
                      <>
                        <h3 className="text-lg font-bold mb-1.5">Upload the question paper</h3>
                        <p className="text-sm text-muted-foreground max-w-md mx-auto">
                          AI reads the questions, options and answers from your PDF. You check them before anything is added.
                        </p>
                        <Button
                          className="mt-5 rounded-lg"
                          onClick={() => setShowAiImportDialog(true)}
                          disabled={!!exam?.is_published}
                        >
                          <Upload className="mr-2 h-4 w-4" aria-hidden="true" />
                          Choose PDF
                        </Button>
                        <p className="mt-3 text-xs text-muted-foreground">
                          Questions in Word? In Word, choose File → Save As → PDF first.
                        </p>
                        <p className="mt-4 text-xs text-muted-foreground">
                          Prefer ChatGPT?{" "}
                          <button
                            type="button"
                            className="font-semibold text-primary underline-offset-2 hover:underline disabled:opacity-50 disabled:no-underline"
                            onClick={() => setShowJsonUploadDialog(true)}
                            disabled={!!exam?.is_published}
                          >
                            Paste its reply instead
                          </button>
                        </p>
                      </>
                    ) : (
                      <>
                        <h3 className="text-lg font-bold mb-1.5">Let ChatGPT type your questions</h3>
                        <p className="text-sm text-muted-foreground max-w-md mx-auto">
                          Give ChatGPT our ready-made prompt and your question paper, then paste its reply here. All the questions come in at once, and you check them before anything is added.
                        </p>
                        <Button
                          className="mt-5 rounded-lg"
                          onClick={() => setShowJsonUploadDialog(true)}
                          disabled={!!exam?.is_published}
                        >
                          <ClipboardPaste className="mr-2 h-4 w-4" aria-hidden="true" />
                          Paste from AI
                        </Button>
                        <p className="mt-3 text-xs text-muted-foreground">
                          First time?{" "}
                          <Link
                            to="/json-upload-guide"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-semibold text-primary underline-offset-2 hover:underline"
                          >
                            Get the prompt and the steps
                          </Link>
                        </p>
                      </>
                    )}
                  </div>
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
          )}
        </div>
          </div>
        </div>
      </main>

      {/* Delete Section Confirmation Dialog */}
      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Section</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                <p>
                  Are you sure? This will delete the section and all its questions. This action cannot be undone.
                </p>
                {/* Issue 32: the cascade erases student results. The creator
                    may still choose to — but never again without knowing. */}
                {deleteImpactCount !== null && deleteImpactCount > 0 && (
                  <p className="rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/30 dark:border-red-800 p-3 text-xs font-medium text-red-700 dark:text-red-400">
                    ⚠ {deleteImpactCount} student attempt{deleteImpactCount === 1 ? "" : "s"} exist
                    {deleteImpactCount === 1 ? "s" : ""} on this section. Deleting it permanently erases
                    those results — answers, marks and ranks — and changes those students' scores on this
                    exam. They will not be notified, and this cannot be recovered.
                  </p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setDeleteSectionId(null)}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmDeleteSection} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {deleteImpactCount !== null && deleteImpactCount > 0
                ? `Delete anyway — erase ${deleteImpactCount} attempt${deleteImpactCount === 1 ? "" : "s"}`
                : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Exam Confirmation Dialog */}
      <AlertDialog open={showDeleteExamDialog} onOpenChange={setShowDeleteExamDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Exam</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete "{exam?.name}"? This will permanently delete the exam and all associated data (sections, questions, attempts). This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setShowDeleteExamDialog(false)}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={executeDeleteExam} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete Exam
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Question Confirmation Dialog */}
      <AlertDialog open={showDeleteQuestionDialog} onOpenChange={setShowDeleteQuestionDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Question</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this question? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => { setShowDeleteQuestionDialog(false); setDeleteQuestionId(null); }}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmDeleteQuestion} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete Question
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={blocker.state === "blocked"}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Unsaved Changes</AlertDialogTitle>
            <AlertDialogDescription>
              You have unsaved changes. Do you want to save them before leaving?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => blocker.reset?.()}>Cancel</AlertDialogCancel>
            <Button
              variant="outline"
              onClick={() => blocker.proceed?.()}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Discard Changes
            </Button>
            <AlertDialogAction onClick={async (e) => {
              e.preventDefault(); // Keep dialog interaction controlled
              const success = await handleSaveExam();
              if (success) {
                blocker.proceed?.();
              }
            }}>Save & Leave</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Unsaved Question Changes Dialog (Section Switch) */}
      <AlertDialog open={showUnsavedSectionDialog} onOpenChange={setShowUnsavedSectionDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Unsaved Changes</AlertDialogTitle>
            <AlertDialogDescription>
              You have unsaved changes in the current question. Switching sections will discard these changes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                setShowUnsavedSectionDialog(false);
                setPendingSectionId(null);
              }}
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDiscardAndSwitchSection}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Discard Changes
            </AlertDialogAction>
            <AlertDialogAction
              onClick={handleSaveAndSwitchSection}
            >
              Save & Leave
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Section Reorder Confirmation Dialog */}
      <AlertDialog open={!!pendingSectionReorder} onOpenChange={(open) => !open && setPendingSectionReorder(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reorder Across All Languages</AlertDialogTitle>
            <AlertDialogDescription>
              Changing the section order here will automatically apply the same structural order to this exam in all other languages. Do you want to proceed?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setPendingSectionReorder(null)}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => {
              if (pendingSectionReorder) {
                processSectionReorder(pendingSectionReorder);
              }
            }}>
              Confirm Reorder
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* JSON Upload Dialog */}
      {exam && examId && (
        <JsonUploadDialog
          open={showJsonUploadDialog}
          onOpenChange={setShowJsonUploadDialog}
          examId={examId}
          supportedLanguages={supportedLanguages}
          primaryLanguage={primaryLanguage}
          docsUrl="/json-upload-guide"
          onSectionsChanged={refreshSectionsFromDb}
          dataSource={mockExamJsonSource}
          commitJson={commitJson}
        />
      )}

      {/* Import from PDF — Gemini runs the extraction prompt, then the same
          parse/section/snip/commit path as Upload JSON. Admin-gated. */}
      {exam && examId && canUseAiImport && (
        <AiPdfImportDialog
          open={showAiImportDialog}
          onOpenChange={setShowAiImportDialog}
          examId={examId}
          supportedLanguages={supportedLanguages}
          primaryLanguage={primaryLanguage}
          activeLanguage={activeLanguage}
          onSectionsChanged={refreshSectionsFromDb}
          dataSource={mockExamJsonSource}
          commitJson={commitJson}
        />
      )}

      {/* What a Table / Image chip is showing. One mount for the whole list. */}
      <QuestionAssetDialog asset={openAsset} onClose={() => setOpenAsset(null)} />

      {/* The eye button's full-question preview. Also one mount for the list. */}
      <QuestionPreviewDialog
        question={previewQuestionIdx != null ? (questions[previewQuestionIdx] as PreviewQuestion) ?? null : null}
        label={previewQuestionIdx != null ? `Question ${previewQuestionIdx + 1}` : ""}
        onClose={() => setPreviewQuestionIdx(null)}
        allQuestions={questions as PreviewQuestion[]}
        currentIndex={previewQuestionIdx ?? undefined}
        onNavigate={setPreviewQuestionIdx}
        onEdit={() => {
          if (previewQuestionIdx == null) return;
          const q = questions[previewQuestionIdx];
          setPreviewQuestionIdx(null);
          if (q) handleEditQuestion(q);
        }}
      />

      {/* The whole paper's answer key on one screen — q_no → answer, by section. */}
      {exam && examId && (
        <AnswerKeyDialog
          open={showAnswerKeyDialog}
          onOpenChange={setShowAnswerKeyDialog}
          examId={examId}
          examName={exam.name}
          sections={sections}
          languageLabel={isMultiLang ? (AVAILABLE_LANGUAGES.find(l => l.code === activeLanguage)?.label || activeLanguage) : undefined}
          canEdit={!exam.is_published && (!isMultiLang || isPrimaryLanguage)}
          onSaveAnswer={saveAnswerKeyAnswer}
          onSaveAnswerWithType={saveAnswerKeyAnswerWithType}
          canUploadScreenshot={canUseAiImport}
          editDisabledReason={
            exam.is_published
              ? "Unpublish the exam to edit answers."
              : isMultiLang && !isPrimaryLanguage
                ? "Switch to the primary language to edit answers."
                : undefined
          }
        />
      )}

      {/* Publish Dialog Component */}
      {publishAction && exam && (
        <PublishExamDialog
          open={showPublishDialog}
          onOpenChange={setShowPublishDialog}
          examId={examId!}
          examName={exam.name}
          isPublishing={publishAction.isPublishing}
          onSuccess={(isPublishing, publishedLangs) => {
            setExam(prev => prev ? { ...prev, is_published: isPublishing, published_languages: publishedLangs } as any : null);
          }}
          onInstructionsRegenerated={(translations) => {
            // The dialog wrote the row. This page is holding its own copy, and
            // its next Save would put the old text straight back over the new
            // one — so take the dialog's version as the new baseline, for the
            // field AND for the dirty check that decides whether there is
            // anything to save at all.
            setExamSpecificInstructionTrans(translations);
            initialExamDataRef.current = {
              ...initialExamDataRef.current,
              exam_instruction_translations: translations,
            };
            // Freshly written from the paper — there is nothing left to review.
            if (exam?.id) {
              markInstructionsReviewed(exam.id);
              setReviewEpoch((n) => n + 1);
            }
          }}
          onNavigateToQuestion={async (sectionId, qNo) => {
            setShowPublishDialog(false);

            // Find target section across ALL languages
            const targetSection = allSections.find(s => s.id === sectionId);
            if (!targetSection) return;

            // Switch language if the error is in a different language than currently active
            const targetLang = targetSection.language || "en";
            if (targetLang !== activeLanguage) {
              setActiveLanguage(targetLang);
              const langSections = allSections
                .filter(s => s.language === targetLang)
                .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
              setSections(langSections);
            }

            // Switch to the target section
            setSection(targetSection);

            // Fetch questions for that section directly (state is async, can't rely on it)
            const { data: questionsData } = await supabase
              .from("parsed_questions")
              .select("*")
              .eq("section_id", sectionId)
              .order("q_no", { ascending: true });

            if (!questionsData) return;
            setQuestions(questionsData);

            const target = questionsData.find((q: any) => q.q_no === qNo);
            if (!target) return;

            setTimeout(() => {
              const el = document.getElementById(target.id);
              if (!el) return;
              el.scrollIntoView({ behavior: "smooth", block: "center" });
              el.classList.add("ring-2", "ring-offset-2", "ring-red-400", "transition-shadow");
              setTimeout(() => el.classList.remove("ring-2", "ring-offset-2", "ring-red-400", "transition-shadow"), 3000);
            }, 300);
          }}
        />
      )}

      {/* Marks Config Sheet */}
      <Sheet open={showMarksSheet} onOpenChange={(open) => {
        setShowMarksSheet(open);
        if (!open) {
          // Clear deep-link state when sheet closes
          setMarksDeepLinkQuestionId(undefined);
          setMarksDeepLinkSectionId(undefined);
        }
      }}>
        <SheetContent side="right" className="w-full max-w-lg sm:max-w-xl p-0 overflow-hidden">
          {examId && (
            <MarksConfigPanel
              examId={examId}
              onClose={() => setShowMarksSheet(false)}
              initialQuestionId={marksDeepLinkQuestionId}
              initialSectionId={marksDeepLinkSectionId}
              onConfigChange={marksModule.refresh}
            />
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

