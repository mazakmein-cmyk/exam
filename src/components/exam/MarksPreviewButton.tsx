/**
 * MarksPreviewButton.tsx — the eye on the Marks row's label, the twin of
 * InstructionPreviewButton one field up.
 *
 * Why it exists: the scoring scheme lives in a right-hand sheet the creator has
 * to open to see, and even there it is a form, not a plain statement of "a right
 * answer is worth +4, a wrong one −1". This shows the scheme the way it scores
 * the paper, and — so the creator proofreads what the candidate actually sees —
 * it opens with the student's own paper table (sections, questions, maximum
 * marks) in the exam page's panel, exactly like the Exam Instruction preview.
 * The real PaperTable and the shared PANEL_CLASS are reused, so this preview and
 * the student page cannot drift apart.
 *
 * The section schemes (+4 / −1 / skipped) are not on the student table — that is
 * a creator-only detail — so they are summarised below it: one line when every
 * section scores the same, a per-section list when they differ.
 *
 * The paper table is read fresh from the live paper on every open (loadPaper),
 * the same contract the instruction preview uses; a paper with no scheme set
 * (scoring off) still shows its sections, with a note that students see no marks.
 */
import { useRef, useState } from "react";
import { Eye, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatMarks, type ScoringConfig } from "@/services/scoringEngine";
import PaperTable from "@/components/exam/PaperTable";
import { PANEL_CLASS, type InstructionPaperView } from "@/components/exam/InstructionPreviewButton";

type SectionLite = { id: string; name: string };
type QuestionLite = { id: string; section_id: string };

type Props = {
  sections: SectionLite[];
  questions: QuestionLite[];
  /** The live resolver from the Marks Module — null when scoring is off. */
  resolveConfig: (questionId: string, sectionId: string) => ScoringConfig | null;
  /** Sum of every question's correct-mark, from the module. */
  totalMaxMarks: number;
  /** Does the simulator show a running score to candidates? */
  showMarksInSimulator: boolean;
  /** examConfig !== null — the scheme has been set up at all. */
  isScoringEnabled: boolean;
  /** Language of the preview: the student table's headings follow it. */
  lang?: string;
  /**
   * Opens the Marks editor. When given, the "Edit" word in the preview text
   * becomes a link that closes this preview and opens that editor; without it,
   * "Edit" stays plain text naming the button to look for.
   */
  onEdit?: () => void;
  /**
   * The student's paper table, read from the live paper on every open — the
   * same contract InstructionPreviewButton uses. Throwing is fine: the preview
   * then shows the scheme alone and says the table could not be read.
   */
  loadPaper?: () => Promise<InstructionPaperView>;
};

/** The fields that make two schemes "the same scheme" for a section summary. */
function sameScheme(a: ScoringConfig, b: ScoringConfig): boolean {
  return (
    a.marks_correct === b.marks_correct &&
    a.marks_wrong === b.marks_wrong &&
    a.marks_skipped === b.marks_skipped &&
    a.mcq_mode === b.mcq_mode &&
    a.mcq_wrong_penalty === b.mcq_wrong_penalty
  );
}

type SectionView = {
  id: string;
  name: string;
  count: number;
  /** One scheme if the section's questions share it; null if they differ. */
  scheme: ScoringConfig | null;
  /** True when the questions carry more than one scheme. */
  mixed: boolean;
};

function buildSectionViews(
  sections: SectionLite[],
  questions: QuestionLite[],
  resolveConfig: Props["resolveConfig"]
): SectionView[] {
  return sections.map((s) => {
    const qs = questions.filter((q) => q.section_id === s.id);
    let scheme: ScoringConfig | null = null;
    let mixed = false;
    for (const q of qs) {
      const c = resolveConfig(q.id, s.id);
      if (!c) continue;
      if (scheme === null) scheme = c;
      else if (!sameScheme(scheme, c)) {
        mixed = true;
        break;
      }
    }
    // No questions yet (or none resolved): show the section default by resolving
    // against a question id that can't have an override.
    if (scheme === null && !mixed) scheme = resolveConfig("", s.id);
    return { id: s.id, name: s.name, count: qs.length, scheme: mixed ? null : scheme, mixed };
  });
}

/**
 * The one scheme every section shares, or null if any section is mixed or the
 * sections score differently. Lets the common "+4/−1 everywhere" paper collapse
 * to a single line instead of repeating the section list the table already shows.
 */
function uniformScheme(views: SectionView[]): ScoringConfig | null {
  let shared: ScoringConfig | null = null;
  for (const v of views) {
    if (v.mixed) return null;
    if (!v.scheme) continue;
    if (shared === null) shared = v.scheme;
    else if (!sameScheme(shared, v.scheme)) return null;
  }
  return shared;
}

/** +4 green pill. */
function Correct({ value }: { value: number }) {
  return (
    <span className="rounded-full bg-success px-2 py-0.5 text-xs font-bold tabular-nums text-success-foreground">
      +{formatMarks(value)}
    </span>
  );
}

/** −1 red pill, or a muted "0" when there is no penalty. */
function Penalty({ value, label }: { value: number; label: string }) {
  if (value <= 0) {
    return (
      <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-bold tabular-nums text-muted-foreground">
        {label} 0
      </span>
    );
  }
  return (
    <span className="rounded-full bg-destructive px-2 py-0.5 text-xs font-bold tabular-nums text-destructive-foreground">
      {label} −{formatMarks(value)}
    </span>
  );
}

function SchemePills({ scheme }: { scheme: ScoringConfig }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Correct value={scheme.marks_correct} />
      <Penalty value={scheme.marks_wrong} label="wrong" />
      {scheme.marks_skipped !== 0 && <Penalty value={-scheme.marks_skipped} label="skipped" />}
    </div>
  );
}

/** The scheme detail under the student table: collapses when uniform. */
function SchemeDetail({ views }: { views: SectionView[] }) {
  const shared = uniformScheme(views);
  if (shared) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-border/60 bg-card px-4 py-3">
        <span className="text-sm font-semibold text-foreground">Every question</span>
        <SchemePills scheme={shared} />
      </div>
    );
  }
  return (
    <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60 bg-card">
      {views.map((v) => (
        <div
          key={v.id || v.name}
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-2.5"
        >
          <p className="min-w-0 truncate text-sm font-semibold text-foreground">{v.name}</p>
          {v.mixed ? (
            <span className="text-xs font-medium text-muted-foreground">Varies by question</span>
          ) : v.scheme ? (
            <SchemePills scheme={v.scheme} />
          ) : (
            <span className="text-xs font-medium text-muted-foreground">—</span>
          )}
        </div>
      ))}
    </div>
  );
}

export default function MarksPreviewButton({
  sections,
  questions,
  resolveConfig,
  totalMaxMarks,
  showMarksInSimulator,
  isScoringEnabled,
  lang = "en",
  loadPaper,
  onEdit,
}: Props) {
  const [open, setOpen] = useState(false);
  const [paper, setPaper] = useState<InstructionPaperView | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  // A load belongs to the open that asked for it; closing (or reopening)
  // orphans it so a slow answer cannot land in a later preview.
  const epochRef = useRef(0);

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    const epoch = ++epochRef.current;
    setPaper(null);
    setFailed(false);
    setLoading(false);
    if (!next || !loadPaper) return;
    setLoading(true);
    loadPaper()
      .then((view) => {
        if (epoch === epochRef.current) setPaper(view);
      })
      .catch(() => {
        if (epoch === epochRef.current) setFailed(true);
      })
      .finally(() => {
        if (epoch === epochRef.current) setLoading(false);
      });
  };

  const views = buildSectionViews(sections, questions, resolveConfig);
  const hasTable = !!paper && paper.rows.length > 0;

  // Close the preview, then open the editor only once this dialog has finished
  // animating out. Two Radix modals overlapping can leave the body
  // pointer-locked after the second closes, so they must never be up together.
  const handleEdit = () => {
    setOpen(false);
    if (onEdit) window.setTimeout(onEdit, 260);
  };
  const editEl = onEdit ? (
    <button
      type="button"
      onClick={handleEdit}
      className="rounded-sm font-semibold text-primary underline underline-offset-2 outline-none transition-colors hover:text-primary/80 focus-visible:ring-2 focus-visible:ring-primary/40"
    >
      Edit
    </button>
  ) : (
    <span className="font-semibold text-foreground">Edit</span>
  );

  return (
    <>
      <button
        type="button"
        onClick={() => onOpenChange(true)}
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-primary outline-none transition-colors hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-primary/40"
        title="Preview — see the scoring the way students will"
        aria-label="Preview Marks"
      >
        <Eye className="h-4 w-4" />
      </button>

      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex max-h-[85vh] w-[calc(100vw-2rem)] max-w-2xl flex-col gap-4 rounded-lg">
          <DialogHeader>
            <DialogTitle>Marks</DialogTitle>
            <DialogDescription>This is how students see the paper scored before they start.</DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {loading ? (
              <p className="flex items-center justify-center gap-2 p-6 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading…
              </p>
            ) : (
              <div className={PANEL_CLASS} lang={lang}>
                {hasTable && <PaperTable rows={paper!.rows} lang={lang} showTime={paper!.showTime} />}

                {isScoringEnabled ? (
                  <>
                    <SchemeDetail views={views} />
                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      <span className="font-semibold text-foreground">
                        {formatMarks(totalMaxMarks)} marks total.
                      </span>{" "}
                      {showMarksInSimulator
                        ? "The score is shown to students during the test. "
                        : "The score is hidden from students during the test. "}
                      <span className="font-semibold">wrong</span> is the penalty for a wrong answer and{" "}
                      <span className="font-semibold">skipped</span> for one left blank — 0 means no penalty.
                      Open {editEl} to change the scheme or set marks on a single question.
                    </p>
                  </>
                ) : (
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    No scoring scheme yet — students see no marks for this paper. Click {editEl} to set how
                    right, wrong and skipped answers score.
                  </p>
                )}
              </div>
            )}

            {failed && (
              <p className="mt-3 text-xs text-muted-foreground">
                Couldn't load the paper's table just now, so only the scheme is shown. Close this and open
                it again to retry.
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
