/**
 * InstructionPreviewButton.tsx — the eye on an instruction field's label row.
 * One click shows the text the way a student reads it before starting.
 *
 * Why it exists: the editor's instruction fields are narrow boxes that scroll
 * after a few lines, and the text in them is not what students see — a line
 * written as "[green] You have answered" is a green tile on the exam page, and
 * the Exam Instructions panel opens with a table of the paper's sections,
 * questions, marks and clocks that is in no text box at all. Proofreading in
 * the box means proofreading something the candidate never looks at, and
 * imagining the rest.
 *
 * It renders with InstructionText, PaperTable and the exam page's own panel
 * classes (ExamIntro), so the two cannot drift into showing different things.
 * If the panel there is restyled, restyle PANEL_CLASS with it.
 *
 * The table and the adjusted text come from the caller's `loadPaper`, asked
 * each time the preview opens — the paper may have changed since the last
 * look, and a preview showing yesterday's question counts is the fatigue this
 * button exists to remove. A field with no paper behind it (General
 * Instruction, the create dialog) simply passes none.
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
import InstructionText from "@/components/exam/InstructionText";
import PaperTable, { type PaperTableRow } from "@/components/exam/PaperTable";

/**
 * ExamIntro's instruction panel. Exported so the Marks preview can wrap its
 * student table in the very same panel — if this is restyled, both previews
 * move together and neither drifts from the exam page.
 */
export const PANEL_CLASS = "rounded-xl border border-[#6C3EF4]/20 bg-[#6C3EF4]/5 p-4 space-y-3";

/** What the exam page puts in this panel besides the stored text. */
export type InstructionPaperView = {
  rows: PaperTableRow[];
  showTime: boolean;
  /** The text as the candidate reads it (generated lines reconciled with the paper). */
  text: string;
};

type Props = {
  /** The heading students see over this text, e.g. "General Instructions". */
  heading: string;
  /** The field's current text — what is in the box now, saved or not. */
  text: string;
  /** Language of the text: table headings follow it, and Hindi is announced as Hindi. */
  lang?: string;
  /**
   * The paper's side of the panel. Called on every open. Throwing is fine: the
   * preview then shows the text alone and says the table could not be read.
   */
  loadPaper?: () => Promise<InstructionPaperView>;
};

export default function InstructionPreviewButton({ heading, text, lang = "en", loadPaper }: Props) {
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

  const shownText = paper ? paper.text : text;
  const hasText = shownText.trim() !== "";
  const hasTable = !!paper && paper.rows.length > 0;

  return (
    <>
      <button
        type="button"
        onClick={() => onOpenChange(true)}
        // Its own classes, not FILL_ACTION_CLASS plus overrides: that class
        // carries px-2, which beats a later px-0 and squeezes the icon to 8px.
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-primary outline-none transition-colors hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-primary/40"
        title="Preview — see this the way students will"
        aria-label={`Preview ${heading}`}
      >
        <Eye className="h-4 w-4" />
      </button>

      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex max-h-[85vh] w-[calc(100vw-2rem)] max-w-3xl flex-col gap-4 rounded-lg">
          <DialogHeader>
            <DialogTitle>{heading}</DialogTitle>
            <DialogDescription>This is how students see it before they start.</DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {loading ? (
              <p className="flex items-center justify-center gap-2 p-6 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading…
              </p>
            ) : hasText || hasTable ? (
              <div className={PANEL_CLASS} lang={lang}>
                {hasTable && <PaperTable rows={paper!.rows} lang={lang} showTime={paper!.showTime} />}
                {hasText ? (
                  <InstructionText
                    text={shownText}
                    className="max-w-4xl text-sm leading-relaxed text-muted-foreground"
                  />
                ) : (
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    Nothing written in the box yet — students see only this table.
                  </p>
                )}
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                Nothing written yet. Type in the box, then open this again.
              </p>
            )}
            {failed && (
              <p className="mt-3 text-xs text-muted-foreground">
                Couldn't load the paper's table just now, so only the text is shown. Close this and
                open it again to retry.
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
