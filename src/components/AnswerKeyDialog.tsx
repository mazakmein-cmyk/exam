/**
 * AnswerKeyDialog — the whole paper's answer key on one screen, editable in place.
 *
 * The editor shows answers one question at a time, inside each expanded row.
 * A creator proof-reading a freshly imported paper against the official key
 * (the "ANSWER KEYS" grid every coaching PDF ends with) had no way to see them
 * all together — they had to open every question in every section. This is that
 * missing view: q_no → answer, grouped by section, the way the source key reads.
 *
 * Answers are shown as OPTION NUMBERS (1-based) for choice questions — the
 * universal answer-key convention, and what the imported PDF prints — and as
 * the TYPED VALUE for numeric / short-answer questions (e.g. "2035"). That it
 * resolves the stored key (which may be an index, a letter or option text) is
 * why it leans on the same lib/answerKey helpers the preview uses, so this
 * grid can never disagree with what a candidate is actually graded against.
 *
 * EDIT IN PLACE: when the exam is editable, clicking any answer opens a small
 * picker (option numbers for a choice question, a field for a numeric one) and
 * saves straight away — no round trip to the full question editor. The save is
 * handed back up to the page (onSaveAnswer), which stores the index-based value
 * and fans a multi-language key out to the question's twins, exactly as the
 * per-question inline editor does. Editing is off for a published paper and, on
 * a multi-language paper, off outside the primary language (the key is shared).
 *
 * "Show question text" expands each row to the question and the correct option's
 * text — the "more information" a creator wants when a bare number isn't enough.
 *
 * UPLOAD KEY: typing 75 answers one popover at a time is exactly the chore the
 * printed key should spare. "Upload key" (editable papers only) swaps the grid
 * for an upload view with two ways in: a SCREENSHOT or photo of the key, read
 * by the answer-key-extract function (only for creators with the AI grant, the
 * same one as "Import with AI"), and JSON that ChatGPT wrote with our prompt
 * (everyone; the steps live at /answer-key-json-guide). Both end as the same
 * KeyDoc, and the matching is lib/answerKeyImport's, never this file's: the
 * QUESTION'S own type reads "(4)" first (option 4 on a choice question, the
 * number 4 on a numeric one), and when the value cannot be read that way the
 * KEY WINS and the question's type changes with the answer — "34" on an
 * import's placeholder MCQ (two sentinel options) or on a four-option question
 * makes it a numeric question, two options on a single-choice question make it
 * a multiple-answer one. Nothing is written until the creator has seen the
 * REVIEW — what will change (old → new, a note under every row that changes
 * type), what already matches, and every row that needs a look in plain words
 * — and pressed Save. Saving goes through the same onSaveAnswer as a click on
 * a chip, or through onSaveAnswerWithType for a row that changes type (the
 * page writes the type too, and drops the options when the answer is now
 * typed, since the exam screen shows a row's options whenever it has any), a
 * few at a time, and stops at the first failure so the creator can see how
 * far it got and press Save again for the rest. Questions the key does not
 * name are listed and left as they are, never cleared. Closing the dialog
 * drops the review; a picture still being read when the creator cancels or
 * closes is ignored when it arrives (runId).
 */
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
  type ReactNode,
} from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  ListChecks,
  Copy,
  Check,
  AlertCircle,
  Loader2,
  Pencil,
  X,
  Upload,
  ImageUp,
  FileJson,
  ArrowLeft,
  ArrowRight,
  ExternalLink,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { renderMathInRichText } from "@/lib/renderMath";
import { hasAnswerKey, resolveAnswerIndexes } from "@/lib/answerKey.js";
import { isOptionFilled } from "@/lib/richText";
import AnswerOptionLabel from "@/components/AnswerOptionLabel";
import { cn } from "@/lib/utils";
import {
  ANSWER_KEY_JSON_GUIDE_PATH,
  applyAnswerKeyPlan,
  examHints,
  extractAnswerKeyFromImage,
  parseAnswerKeyJson,
  planAnswerKey,
  prepareImage,
  problemLines,
  retypeLine,
  summaryLine,
  uploadErrorMessage,
  type AnswerType,
  type Plan,
  type PlanRow,
} from "@/lib/answerKeyImport";

type AnswerKeyQuestion = {
  id: string;
  section_id: string;
  q_no: number;
  text: string | null;
  options: any;
  option_image_urls?: any;
  answer_type: string;
  correct_answer: any;
  question_group_id?: string | null;
  is_excluded?: boolean | null;
};

type SectionLite = { id: string; name: string };

/**
 * The key as it belongs on an answer grid: option NUMBER(s) for a choice
 * question, the typed value for a numeric / short answer, and null when no key
 * is set at all (so the caller can flag it rather than print a blank).
 */
function answerLabel(q: AnswerKeyQuestion): string | null {
  if (!hasAnswerKey(q.correct_answer)) return null;
  const options = Array.isArray(q.options) ? q.options : [];
  const idxs = resolveAnswerIndexes(q.correct_answer, options);
  if (idxs.size > 0) {
    return [...idxs].sort((a, b) => a - b).map((i) => i + 1).join(", ");
  }
  // Typed / numeric / dangling key — show it as stored. A dangling choice key
  // (points at no current option) still surfaces here instead of vanishing.
  const values = Array.isArray(q.correct_answer) ? q.correct_answer : [q.correct_answer];
  const parts = values
    .filter((v) => v !== null && v !== undefined && String(v).trim() !== "")
    .map((v) => String(v).trim());
  return parts.length > 0 ? parts.join(", ") : null;
}

/** The correct option(s) rendered as HTML, for the detail view. "" when none. */
function correctOptionHtml(q: AnswerKeyQuestion): string {
  const options = Array.isArray(q.options) ? q.options : [];
  const idxs = resolveAnswerIndexes(q.correct_answer, options);
  if (idxs.size === 0) return "";
  return [...idxs]
    .sort((a, b) => a - b)
    .map((i) => `${i + 1}. ${renderMathInRichText(options[i] ?? "")}`)
    .join("<br/>");
}

/** True when this question is a choice question with at least one real option. */
function isChoiceQuestion(q: AnswerKeyQuestion): boolean {
  if (q.answer_type !== "single" && q.answer_type !== "multi") return false;
  const options = Array.isArray(q.options) ? q.options : [];
  const images = Array.isArray(q.option_image_urls) ? q.option_image_urls : [];
  return options.some((o: any, i: number) => isOptionFilled(o, images[i]));
}

// ── Upload key ───────────────────────────────────────────────────────────

type View = "grid" | "upload" | "reading" | "review" | "saving";

/** A pasted .json file bigger than this is not an answer key. */
const MAX_JSON_FILE_BYTES = 2 * 1024 * 1024;
const JSON_PLACEHOLDER = '{ "sections": [ { "name": "Physics", "answers": { "1": 4, "2": "b", "21": "34" } } ] }';

function readFileText(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsText(file);
  });
}

/** "60 answers", "1 answer". */
function answersWord(n: number): string {
  return `${n} ${n === 1 ? "answer" : "answers"}`;
}

/** A message ready to sit inside a sentence: no trailing full stop. */
function inSentence(message: string): string {
  return message.trim().replace(/[.!]+$/, "");
}

export default function AnswerKeyDialog({
  open,
  onOpenChange,
  examId,
  examName,
  sections,
  languageLabel,
  canEdit = false,
  onSaveAnswer,
  onSaveAnswerWithType,
  editDisabledReason,
  canUploadScreenshot = false,
  onKeyReplaced,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  examId: string;
  examName: string;
  /** Active-language sections, in display order. */
  sections: SectionLite[];
  /** Shown only for a multi-language paper, so the creator knows which variant this is. */
  languageLabel?: string;
  /** When true, answers can be edited in place. */
  canEdit?: boolean;
  /** Persists one answer. Stores the index-based value and syncs language twins. */
  onSaveAnswer?: (
    questionId: string,
    questionGroupId: string | null | undefined,
    value: string | string[],
  ) => Promise<AnswerKeyQuestion | { correct_answer?: any } | null | undefined>;
  /**
   * Upload key only: persists one answer together with a change of the
   * question's type (an uploaded key said "34" for a placeholder MCQ, or two
   * options for a single-choice question). When `clearOptions` is true the
   * options and option images are dropped as well — the answer is typed now.
   * Syncs language twins like onSaveAnswer. Without it, "Upload key" is not
   * offered: a Save that cannot write a type change is never shown.
   */
  onSaveAnswerWithType?: (
    questionId: string,
    questionGroupId: string | null | undefined,
    value: string | string[],
    answerType: AnswerType,
    clearOptions: boolean,
  ) => Promise<AnswerKeyQuestion | { correct_answer?: any; answer_type?: string; options?: any } | null | undefined>;
  /** Why editing is unavailable (published / non-primary language). Shown as a hint. */
  editDisabledReason?: string;
  /** The creator has the AI grant: "Upload key" offers a screenshot as well as JSON. */
  canUploadScreenshot?: boolean;
  /** Called once an uploaded key has been saved in full. */
  onKeyReplaced?: () => void;
}) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [questions, setQuestions] = useState<AnswerKeyQuestion[]>([]);
  const [showText, setShowText] = useState(false);

  // ── In-place answer editing ──────────────────────────────────────────
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<string | string[]>("");
  const [saving, setSaving] = useState(false);

  // ── Upload key ───────────────────────────────────────────────────────
  const [view, setView] = useState<View>("grid");
  const [jsonText, setJsonText] = useState("");
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [savedIds, setSavedIds] = useState<Set<string>>(() => new Set());
  const [saveProgress, setSaveProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
  const [saveFailure, setSaveFailure] = useState<{ saved: number; total: number; message: string } | null>(null);
  /** Bumped by Cancel and by closing: a reply for an older run is ignored. */
  const readRunRef = useRef(0);
  /** Bumped by closing: a save still running then only reports, it no longer drives the view. */
  const saveRunRef = useRef(0);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  // The upload views exist only while the key is editable AND there is a way
  // to write it, type changes included: without both savers "Save N answers"
  // could only do part of the plan, or nothing.
  const canUpload = canEdit && typeof onSaveAnswer === "function" && typeof onSaveAnswerWithType === "function";
  const activeView: View = canUpload ? view : "grid";

  const sectionIds = useMemo(() => sections.map((s) => s.id), [sections]);
  const sectionIdsKey = sectionIds.join(",");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError(false);
      if (sectionIds.length === 0) {
        setQuestions([]);
        setLoading(false);
        return;
      }
      // Page it — PostgREST caps a response at 1000 rows, and a silently
      // truncated page would drop the tail of a big paper's answer key.
      const PAGE = 1000;
      const rows: AnswerKeyQuestion[] = [];
      try {
        for (let from = 0; ; from += PAGE) {
          const { data, error: qErr } = await supabase
            .from("parsed_questions")
            .select(
              "id, section_id, q_no, text, options, option_image_urls, answer_type, correct_answer, question_group_id, is_excluded",
            )
            .in("section_id", sectionIds)
            .order("q_no", { ascending: true })
            .range(from, from + PAGE - 1);
          if (qErr) throw qErr;
          const page = (data || []) as AnswerKeyQuestion[];
          rows.push(...page);
          if (page.length < PAGE) break;
        }
        if (!cancelled) setQuestions(rows);
      } catch (err) {
        console.error("AnswerKeyDialog load error:", err);
        if (!cancelled) {
          setError(true);
          setQuestions([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
    // sectionIdsKey captures the set of sections; examId guards a page reuse.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, examId, sectionIdsKey]);

  // Closing the dialog drops any half-made edit, and any upload or review in
  // progress: it opens on the key grid again.
  useEffect(() => {
    if (!open) {
      setEditingId(null);
      setDraft("");
      setShowText(false);
      readRunRef.current += 1;
      saveRunRef.current += 1;
      setView("grid");
      setJsonText("");
      setJsonError(null);
      setImageError(null);
      setDragOver(false);
      setPlan(null);
      setSavedIds(new Set());
      setSaveProgress({ done: 0, total: 0 });
      setSaveFailure(null);
    }
  }, [open]);

  // Questions grouped per section, in the sections' display order.
  const grouped = useMemo(() => {
    const bySection = new Map<string, AnswerKeyQuestion[]>();
    for (const q of questions) {
      const list = bySection.get(q.section_id);
      if (list) list.push(q);
      else bySection.set(q.section_id, [q]);
    }
    return sections
      .map((s) => ({ section: s, items: (bySection.get(s.id) || []).slice().sort((a, b) => a.q_no - b.q_no) }))
      .filter((g) => g.items.length > 0);
  }, [questions, sections]);

  const stats = useMemo(() => {
    let total = 0;
    let missing = 0;
    for (const q of questions) {
      if (q.is_excluded) continue;
      total += 1;
      if (answerLabel(q) === null) missing += 1;
    }
    return { total, missing };
  }, [questions]);

  const handleCopy = async () => {
    const lines: string[] = [`${examName} — Answer Key`, ""];
    for (const { section, items } of grouped) {
      if (grouped.length > 1) lines.push(section.name);
      const cells = items
        .filter((q) => !q.is_excluded)
        .map((q) => `${q.q_no}. (${answerLabel(q) ?? "—"})`);
      lines.push(cells.join("   "));
      lines.push("");
    }
    try {
      await navigator.clipboard.writeText(lines.join("\n").trim());
      toast({ title: "Answer key copied", description: "Pasted as plain text." });
    } catch {
      toast({ title: "Couldn't copy", description: "Your browser blocked clipboard access.", variant: "destructive" });
    }
  };

  // ── Edit helpers ─────────────────────────────────────────────────────
  const startEdit = (q: AnswerKeyQuestion) => {
    setEditingId(q.id);
    if (q.answer_type === "multi") {
      setDraft(Array.isArray(q.correct_answer) ? q.correct_answer.map(String) : []);
    } else {
      setDraft(q.correct_answer === null || q.correct_answer === undefined ? "" : String(q.correct_answer));
    }
  };

  const cancelEdit = () => {
    setEditingId(null);
    setDraft("");
  };

  const toggleMulti = (idxStr: string) => {
    setDraft((prev) => {
      const arr = Array.isArray(prev) ? [...prev] : [];
      return arr.includes(idxStr) ? arr.filter((v) => v !== idxStr) : [...arr, idxStr];
    });
  };

  const commit = async (q: AnswerKeyQuestion) => {
    if (!onSaveAnswer) return;
    const hasAnswer = Array.isArray(draft)
      ? draft.length > 0
      : String(draft).trim() !== "";
    if (!hasAnswer) {
      toast({ title: "Pick an answer", description: "Choose or enter a correct answer first.", variant: "destructive" });
      return;
    }

    // Normalise to the stored shape: multi keeps an index array (sorted so the
    // grid reads left-to-right), single keeps the index string, a typed answer
    // keeps its trimmed text.
    let value: string | string[];
    if (q.answer_type === "multi") {
      value = (Array.isArray(draft) ? draft : []).slice().sort((a, b) => Number(a) - Number(b));
    } else if (isChoiceQuestion(q)) {
      value = String(draft);
    } else {
      value = String(draft).trim();
    }

    setSaving(true);
    try {
      const updated = await onSaveAnswer(q.id, q.question_group_id ?? null, value);
      const nextCorrect = updated && "correct_answer" in updated ? updated.correct_answer : value;
      setQuestions((prev) => prev.map((x) => (x.id === q.id ? { ...x, correct_answer: nextCorrect } : x)));
      toast({ title: "Saved", description: "Answer updated." });
      cancelEdit();
    } catch (err: any) {
      console.error("AnswerKeyDialog save error:", err);
      toast({ title: "Couldn't save", description: err?.message || "Please try again.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  // The picker shown inside the popover for one question.
  const renderEditor = (q: AnswerKeyQuestion) => {
    const options = Array.isArray(q.options) ? q.options : [];
    const optionImages = Array.isArray(q.option_image_urls) ? q.option_image_urls : [];
    const choice = isChoiceQuestion(q);
    const isMulti = q.answer_type === "multi";
    return (
      <div className="space-y-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Correct answer{isMulti ? "s" : ""} · Q{q.q_no}
        </p>

        {choice ? (
          // Capped, so long options or pictures never push Save off the screen.
          // The dialog behind blocks scrolling outside itself, and this popover
          // is outside it — hence stopping the events here.
          <div
            className="max-h-[45vh] space-y-1 overflow-y-auto"
            onWheel={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
          >
            {options.map((opt: any, idx: number) => {
              if (!isOptionFilled(opt, optionImages[idx])) return null;
              const idxStr = String(idx);
              const selected = isMulti
                ? Array.isArray(draft) && draft.includes(idxStr)
                : draft === idxStr;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => (isMulti ? toggleMulti(idxStr) : setDraft(idxStr))}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-sm transition-colors",
                    selected
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border/70 hover:border-primary/40 hover:bg-muted/50",
                  )}
                >
                  <span
                    className={cn(
                      "grid h-5 w-5 shrink-0 place-items-center rounded-md text-[11px] font-bold",
                      selected ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {idx + 1}
                  </span>
                  <AnswerOptionLabel className="flex-1" option={opt} imageUrl={optionImages[idx]} />
                  {selected && <Check className="ml-auto h-4 w-4 shrink-0 text-primary" />}
                </button>
              );
            })}
          </div>
        ) : (
          <Input
            autoFocus
            value={typeof draft === "string" ? draft : ""}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Enter correct answer"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commit(q);
              }
            }}
          />
        )}

        {isMulti && (
          <p className="text-[11px] text-muted-foreground">Tap every option that is correct.</p>
        )}

        <div className="flex gap-2">
          <Button size="sm" className="rounded-lg" onClick={() => commit(q)} disabled={saving}>
            {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Check className="mr-1 h-4 w-4" />}
            Save
          </Button>
          <Button size="sm" variant="outline" className="rounded-lg" onClick={cancelEdit} disabled={saving}>
            <X className="mr-1 h-4 w-4" />
            Cancel
          </Button>
        </div>
      </div>
    );
  };

  // The per-question edit popover. Written as a plain function (not a nested
  // component used via JSX) so it keeps the SAME <Popover> element type across
  // renders — a `<EditPopover/>` component defined in render gets a new identity
  // every keystroke, which remounts the open popover and drops the Input focus.
  const editPopover = (q: AnswerKeyQuestion, trigger: ReactNode) => (
    <Popover open={editingId === q.id} onOpenChange={(o) => (o ? startEdit(q) : cancelEdit())}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="start" className="w-80">
        {editingId === q.id && renderEditor(q)}
      </PopoverContent>
    </Popover>
  );

  // ── Upload key: reading ──────────────────────────────────────────────

  const openUpload = () => {
    cancelEdit();
    setJsonError(null);
    setImageError(null);
    setView("upload");
  };

  /** A plan with an error never reaches the review; the error is the red line. */
  const enterReview = (next: Plan, showError: (message: string) => void): boolean => {
    if (next.error) {
      showError(next.error);
      return false;
    }
    setPlan(next);
    setSavedIds(new Set());
    setSaveFailure(null);
    setSaveProgress({ done: 0, total: 0 });
    setView("review");
    return true;
  };

  const readJson = (text: string) => {
    setImageError(null);
    const parsed = parseAnswerKeyJson(text);
    if (parsed.ok === false) {
      setJsonError(parsed.message);
      return;
    }
    setJsonError(null);
    enterReview(planAnswerKey(questions, sections, parsed.doc) as Plan, setJsonError);
  };

  const handleJsonFile = async (file: File | undefined | null) => {
    if (!file) return;
    if (file.size > MAX_JSON_FILE_BYTES) {
      setJsonError("This file is too big to be an answer key. Choose the .json file ChatGPT gave you.");
      return;
    }
    let text = "";
    try {
      text = await readFileText(file);
    } catch {
      setJsonError("Could not open this file. Try again, or paste its text instead.");
      return;
    }
    setJsonText(text);
    readJson(text);
  };

  const handleImage = async (file: File | Blob | undefined | null) => {
    if (!file || !canUploadScreenshot || !canUpload) return;
    const run = ++readRunRef.current;
    setImageError(null);
    setJsonError(null);
    setDragOver(false);
    setView("reading");
    try {
      const image = await prepareImage(file);
      if (run !== readRunRef.current) return;
      const doc = await extractAnswerKeyFromImage(image, examHints(sections, questions, examName));
      if (run !== readRunRef.current) return;
      const next = planAnswerKey(questions, sections, doc) as Plan;
      enterReview(next, (message) => {
        setImageError(message);
        setView("upload");
      });
    } catch (err) {
      if (run !== readRunRef.current) return;
      console.error("AnswerKeyDialog image read error:", err);
      setImageError(uploadErrorMessage(err));
      setView("upload");
    }
  };

  // A file dropped in the upload view but off the drop zone (on the JSON card,
  // the header, the dimmed page around the dialog) would make the browser open
  // it in this tab and leave the editor. Take it instead: a picture goes where
  // a picture dropped on the zone goes, anything else is read as the JSON.
  // Listened on window only while the upload view is open.
  const dropElsewhereRef = useRef<(file: File) => void>(() => {});
  dropElsewhereRef.current = (file: File) => {
    if ((file.type || "").toLowerCase().startsWith("image/")) {
      if (canUploadScreenshot) handleImage(file);
      return;
    }
    handleJsonFile(file);
  };
  useEffect(() => {
    if (!open || activeView !== "upload") return;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const onDragOver = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      if (e.defaultPrevented) return; // the drop zone took it
      e.preventDefault();
      const file = e.dataTransfer?.files?.[0];
      if (file) dropElsewhereRef.current(file);
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
    };
  }, [open, activeView]);

  const cancelReading = () => {
    readRunRef.current += 1;
    setView("upload");
  };

  // Ctrl+V anywhere in the upload view takes a pasted screenshot. Text pasted
  // into the JSON box is left to the box.
  const handlePaste = (e: ReactClipboardEvent<HTMLDivElement>) => {
    if (activeView !== "upload" || !canUploadScreenshot) return;
    const items = Array.from(e.clipboardData?.items ?? []);
    const imageItem = items.find((it) => it.kind === "file" && it.type.startsWith("image/"));
    if (!imageItem) return;
    const target = e.target as HTMLElement | null;
    const intoTextBox = target?.tagName === "TEXTAREA" || target?.tagName === "INPUT";
    if (intoTextBox && items.some((it) => it.kind === "string" && it.type === "text/plain")) return;
    const file = imageItem.getAsFile();
    if (!file) return;
    e.preventDefault();
    handleImage(file);
  };

  // ── Upload key: saving ───────────────────────────────────────────────

  const setCount = plan?.counts.set ?? 0;
  const remaining = Math.max(0, setCount - savedIds.size);

  const handleSaveKey = async () => {
    if (!plan || !onSaveAnswer || !onSaveAnswerWithType) return;
    const rows = plan.rows.filter((r) => r.status === "set" && !savedIds.has(r.question.id));
    if (rows.length === 0) return;
    const run = ++saveRunRef.current;
    const total = plan.counts.set;
    const savedNow = new Set(savedIds);
    setSaveFailure(null);
    setSaveProgress({ done: 0, total: rows.length });
    setView("saving");

    // A row that changes the question's type goes through the page's typed
    // saver; every other row through the same saver as a chip click.
    const saveRow = (row: PlanRow) => {
      const id = row.question.id;
      const groupId = row.question.question_group_id ?? null;
      const value = row.value as string | string[];
      return row.retype
        ? onSaveAnswerWithType(id, groupId, value, row.retype.to, row.retype.clearOptions)
        : onSaveAnswer(id, groupId, value);
    };

    const result = await applyAnswerKeyPlan(rows, saveRow, {
      concurrency: 4,
      onSaved: (row: PlanRow, updated: any) => {
        savedNow.add(row.question.id);
        // What the grid shows now: the saved row when the page returned one,
        // else the plan's own values. A type change carries the new type and,
        // when the answer is typed now, the cleared options.
        const saved = updated && typeof updated === "object" ? updated : null;
        const patch: Partial<AnswerKeyQuestion> = {
          correct_answer: saved && "correct_answer" in saved ? saved.correct_answer : row.value,
        };
        if (row.retype) {
          patch.answer_type = typeof saved?.answer_type === "string" ? saved.answer_type : row.retype.to;
          if (row.retype.clearOptions) {
            patch.options = saved && "options" in saved ? saved.options : null;
            patch.option_image_urls = saved && "option_image_urls" in saved ? saved.option_image_urls : null;
          }
        }
        setQuestions((prev) => prev.map((x) => (x.id === row.question.id ? { ...x, ...patch } : x)));
        if (run === saveRunRef.current) setSavedIds(new Set(savedNow));
      },
      onProgress: (done, all) => {
        if (run === saveRunRef.current) setSaveProgress({ done, total: all });
      },
    });

    if (result.failed) {
      console.error("AnswerKeyDialog upload save error:", result.failed.message);
      if (run !== saveRunRef.current) {
        // The dialog was closed meanwhile: say what happened, nothing more.
        toast({
          title: "Answer key only partly saved",
          description: `Saved ${savedNow.size} of ${total}, then it stopped: ${inSentence(result.failed.message)}.`,
          variant: "destructive",
        });
        return;
      }
      setSaveFailure({ saved: savedNow.size, total, message: result.failed.message });
      setView("review");
      return;
    }

    toast({ title: "Answer key updated", description: `${answersWord(savedNow.size)} saved.` });
    onKeyReplaced?.();
    if (run !== saveRunRef.current) return;
    setPlan(null);
    setSavedIds(new Set());
    setSaveFailure(null);
    setView("grid");
  };

  // ── Upload key: views ────────────────────────────────────────────────

  const renderUploadView = () => (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button variant="ghost" size="sm" className="-ml-2 gap-1.5" onClick={() => setView("grid")}>
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to the key
        </Button>
        <h3 className="text-base font-semibold">Upload the answer key</h3>
      </div>
      <p className="text-sm text-muted-foreground">
        The answers you upload replace the ones in this paper. You check a summary first; nothing is saved until
        you press Save.
      </p>

      {canUploadScreenshot ? (
        <section className="space-y-3 rounded-xl border border-border/70 p-4" aria-labelledby="ak-upload-image">
          <h4 id="ak-upload-image" className="flex items-center gap-2 text-sm font-semibold">
            <ImageUp className="h-4 w-4 text-primary" />
            Screenshot or photo
          </h4>
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">
              A picture of the printed answer key, like the ANSWER KEYS grid at the end of a paper. AI reads the
              numbers; you check them before saving.
            </p>
            <p className="text-xs text-muted-foreground">
              If the numbering starts again in each section, include the section headings in the picture.
            </p>
          </div>
          <div
            role="button"
            tabIndex={0}
            data-testid="answer-key-drop-zone"
            onClick={() => imageInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                imageInputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              if (!dragOver) setDragOver(true);
            }}
            onDragLeave={(e) => {
              // Moving onto the zone's own text fires dragleave on the zone too.
              if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
              setDragOver(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              handleImage(e.dataTransfer?.files?.[0]);
            }}
            className={cn(
              "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
              dragOver
                ? "border-primary bg-primary/[0.04]"
                : "border-border [@media(hover:hover)]:hover:border-primary/50 [@media(hover:hover)]:hover:bg-muted/40",
            )}
          >
            <span className="inline-flex items-center gap-1.5 rounded-md border border-input bg-background px-3 py-1.5 text-sm font-medium">
              <Upload className="h-3.5 w-3.5" />
              Choose image
            </span>
            <span className="text-xs text-muted-foreground">or drop it here · or press Ctrl+V to paste a screenshot</span>
          </div>
          <input
            ref={imageInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            aria-label="Choose an image of the answer key"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              handleImage(file);
            }}
          />
          {imageError && (
            <p role="alert" className="flex items-start gap-1.5 text-sm text-destructive">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{imageError}</span>
            </p>
          )}
        </section>
      ) : (
        <p className="text-xs text-muted-foreground">
          Tip: ChatGPT can read a screenshot of the key too; the steps show how.
        </p>
      )}

      <section className="space-y-3 rounded-xl border border-border/70 p-4" aria-labelledby="ak-upload-json">
        <h4 id="ak-upload-json" className="flex items-center gap-2 text-sm font-semibold">
          <FileJson className="h-4 w-4 text-primary" />
          JSON from ChatGPT
        </h4>
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">
            Give ChatGPT (or any AI) our prompt and the answer key; paste its JSON here.
          </p>
          <a
            href={ANSWER_KEY_JSON_GUIDE_PATH}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 [@media(hover:hover)]:hover:underline"
          >
            Get the prompt and the steps
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
        <Textarea
          aria-label="Answer key JSON"
          rows={5}
          className="text-xs"
          placeholder={JSON_PLACEHOLDER}
          value={jsonText}
          aria-invalid={jsonError ? true : undefined}
          onChange={(e) => {
            setJsonText(e.target.value);
            if (jsonError) setJsonError(null);
          }}
        />
        {jsonError && (
          <p role="alert" className="flex items-start gap-1.5 text-sm text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{jsonError}</span>
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => readJson(jsonText)} disabled={jsonText.trim() === ""}>
            Read JSON
          </Button>
          <Button size="sm" variant="outline" className="gap-1.5" onClick={() => jsonInputRef.current?.click()}>
            <Upload className="h-3.5 w-3.5" />
            Choose file
          </Button>
          <input
            ref={jsonInputRef}
            type="file"
            accept=".json,application/json,text/plain"
            className="hidden"
            aria-label="Choose a JSON file of the answer key"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              handleJsonFile(file);
            }}
          />
        </div>
      </section>
    </div>
  );

  const renderReadingView = () => (
    <div className="flex flex-col items-center gap-2 py-12 text-center" role="status" aria-live="polite">
      <Loader2 className="h-6 w-6 animate-spin text-primary" />
      <p className="text-sm font-medium text-foreground">Reading the answer key…</p>
      <p className="text-xs text-muted-foreground">AI usually takes 5 to 20 seconds.</p>
      <Button variant="outline" size="sm" className="mt-2" onClick={cancelReading}>
        Cancel
      </Button>
    </div>
  );

  const renderReviewView = () => {
    if (!plan) return null;
    const isSaving = activeView === "saving";
    const lines = problemLines(plan);
    const setRows = plan.rows.filter((r) => r.status === "set");
    // "Will change" chips grouped by section, in the paper's order.
    const groups: { key: string; name: string; rows: PlanRow[] }[] = [];
    for (const r of setRows) {
      const key = String(r.question.section_id);
      let g = groups.find((x) => x.key === key);
      if (!g) {
        g = { key, name: r.sectionName, rows: [] };
        groups.push(g);
      }
      g.rows.push(r);
    }
    const same = plan.counts.same;
    const saveLabel = isSaving
      ? `Saving ${saveProgress.done} of ${saveProgress.total}…`
      : setCount === 0
        ? "Nothing to save"
        : saveFailure && remaining > 0
          ? `Save the remaining ${remaining}`
          : `Save ${answersWord(setCount)}`;

    return (
      <div className="space-y-4">
        <div className="space-y-1">
          <h3 className="text-base font-semibold">Check before saving</h3>
          <p className="text-sm text-foreground" data-testid="answer-key-summary">
            {summaryLine(plan)}
          </p>
        </div>

        {lines.length > 0 && (
          <section
            className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/[0.05] p-3"
            aria-labelledby="ak-need-a-look"
          >
            <h4
              id="ak-need-a-look"
              className="flex items-center gap-1.5 text-sm font-semibold text-amber-700 dark:text-amber-500"
            >
              <AlertCircle className="h-4 w-4" />
              Need a look
            </h4>
            <ul className="space-y-1 text-sm text-foreground" data-testid="answer-key-need-a-look">
              {lines.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">Only the answers under Will change are saved.</p>
          </section>
        )}

        {setRows.length > 0 && (
          <section className="space-y-2" aria-labelledby="ak-will-change">
            <h4 id="ak-will-change" className="text-sm font-semibold">
              Will change ({setRows.length})
            </h4>
            {retypeLine(plan) && (
              <p className="text-sm text-amber-700 dark:text-amber-500" data-testid="answer-key-retype-line">
                {retypeLine(plan)}
              </p>
            )}
            <div className="space-y-3">
              {groups.map((g) => (
                <div key={g.key} className="space-y-1.5">
                  {groups.length > 1 && g.name && (
                    <h5 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{g.name}</h5>
                  )}
                  <ul
                    className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-1.5"
                    data-testid="answer-key-will-change"
                  >
                    {g.rows.map((r) => {
                      const done = savedIds.has(r.question.id);
                      return (
                        <li
                          key={r.question.id}
                          data-q={r.question.q_no}
                          className={cn(
                            "rounded-lg border px-2 py-1.5 text-sm tabular-nums",
                            done ? "border-emerald-500/40 bg-emerald-500/[0.05]" : "border-border/70 bg-muted/20",
                          )}
                          title={done ? "Saved" : undefined}
                        >
                          <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5">
                            <span className="font-semibold text-muted-foreground">{r.question.q_no}.</span>
                            <span className="break-all text-muted-foreground">{r.oldLabel ?? "—"}</span>
                            <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground" aria-label="becomes" />
                            <span className="break-all font-bold text-foreground">{r.newLabel}</span>
                            {r.note && (
                              <span
                                className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
                                aria-hidden="true"
                              />
                            )}
                            {done && <Check className="ml-auto h-3 w-3 shrink-0 text-emerald-600" aria-label="Saved" />}
                          </div>
                          {r.note && (
                            <p className="mt-0.5 text-[11px] leading-snug text-amber-700 dark:text-amber-500">{r.note}</p>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        )}

        {same > 0 && (
          <section className="space-y-1" aria-labelledby="ak-already-same">
            <h4 id="ak-already-same" className="text-sm font-semibold">
              Already the same ({same})
            </h4>
            <p className="text-sm text-muted-foreground">
              {same === 1
                ? "1 answer already matches the key and is left as it is."
                : `${same} answers already match the key and are left as they are.`}
            </p>
          </section>
        )}

        {/* Sticky to the bottom of the scrolling DialogContent. The content
            has p-6 and sticky stops short of padding, so the footer reaches
            into it (-bottom-6 / -mb-6 / -mx-6) and paints over the gap. */}
        <div className="sticky -bottom-6 z-10 -mx-6 -mb-6 space-y-2 border-t border-border/70 bg-background px-6 pb-6 pt-3">
          {saveFailure && (
            <p role="alert" className="flex items-start gap-1.5 text-sm text-destructive">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Saved {saveFailure.saved} of {saveFailure.total}, then it stopped: {inSentence(saveFailure.message)}. The
                saved answers stay. Press Save again for the rest.
              </span>
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setView("upload")} disabled={isSaving}>
              Back
            </Button>
            <Button size="sm" className="gap-1.5" onClick={handleSaveKey} disabled={isSaving || setCount === 0 || remaining === 0}>
              {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {saveLabel}
            </Button>
          </div>
        </div>
      </div>
    );
  };

  // The upload views stand in for the grid once the paper's questions are in.
  const uploadMode = activeView !== "grid" && !loading && !error && questions.length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* transition-none: the shared dialog animates height, and this one's
          height jumps when "Show question text" is toggled (and between the
          grid and the upload views). */}
      <DialogContent
        className="max-w-3xl max-h-[85vh] overflow-y-auto transition-none"
        onPaste={handlePaste}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-6">
            <ListChecks className="h-5 w-5 text-primary" />
            Answer Key
          </DialogTitle>
          <DialogDescription>
            Every question's answer in one place{languageLabel ? ` · ${languageLabel}` : ""}. Choice answers are shown as option numbers; numeric answers as entered.
          </DialogDescription>
        </DialogHeader>

        {/* Toolbar: summary + show-text + copy + upload key */}
        {!uploadMode && !loading && !error && questions.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border/70 pb-3 text-sm">
            <span className="text-muted-foreground">
              <span className="font-semibold text-foreground">{stats.total}</span>{" "}
              {stats.total === 1 ? "question" : "questions"}
              {stats.missing > 0 && (
                <span className="ml-2 inline-flex items-center gap-1 font-medium text-amber-600 dark:text-amber-500">
                  <AlertCircle className="h-3.5 w-3.5" />
                  {stats.missing} without an answer
                </span>
              )}
            </span>
            <label className="ml-auto flex cursor-pointer items-center gap-2 text-muted-foreground">
              <Switch checked={showText} onCheckedChange={setShowText} />
              Show question text
            </label>
            <Button variant="outline" size="sm" className="gap-1.5" onClick={handleCopy}>
              <Copy className="h-3.5 w-3.5" />
              Copy
            </Button>
            {canUpload && (
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={openUpload}
                title="Replace the answers with a screenshot of the key or a JSON file"
              >
                <Upload className="h-3.5 w-3.5" />
                Upload key
              </Button>
            )}
          </div>
        )}

        {/* Edit affordance hint */}
        {!uploadMode && !loading && !error && questions.length > 0 && (
          <p className="-mt-1 text-xs text-muted-foreground">
            {canEdit ? (
              <>
                <Pencil className="mr-1 inline h-3 w-3" />
                Click any answer to change it.
              </>
            ) : editDisabledReason ? (
              <>Answers are read-only here. {editDisabledReason}</>
            ) : null}
          </p>
        )}

        {uploadMode ? (
          activeView === "upload" ? (
            renderUploadView()
          ) : activeView === "reading" ? (
            renderReadingView()
          ) : (
            renderReviewView()
          )
        ) : loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading answers…
          </div>
        ) : error ? (
          <div className="flex items-center gap-2 py-12 text-sm text-destructive">
            <AlertCircle className="h-4 w-4" />
            Couldn't load the answer key. Please try again.
          </div>
        ) : questions.length === 0 ? (
          <div className="py-12 text-center text-sm text-muted-foreground">
            This exam has no questions yet.
          </div>
        ) : (
          <div className="space-y-6">
            {grouped.map(({ section, items }) => (
              <section key={section.id} className="space-y-2.5">
                {grouped.length > 1 && (
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {section.name}
                  </h3>
                )}

                {showText ? (
                  /* Detail: question text + the correct option's text. */
                  <ul className="space-y-2">
                    {items.map((q) => {
                      const ans = answerLabel(q);
                      const optHtml = correctOptionHtml(q);
                      return (
                        <li
                          key={q.id}
                          className={cn(
                            "rounded-xl border px-3.5 py-2.5",
                            q.is_excluded
                              ? "border-dashed border-border/60 bg-muted/20 opacity-60"
                              : ans === null
                                ? "border-amber-500/40 bg-amber-500/[0.05]"
                                : "border-border/70",
                          )}
                        >
                          <div className="flex items-start gap-3">
                            <span className="mt-0.5 min-w-[2rem] shrink-0 text-sm font-bold tabular-nums text-muted-foreground">
                              {q.q_no}.
                            </span>
                            <div className="min-w-0 flex-1 space-y-1.5">
                              {q.text ? (
                                <div
                                  className="live-prose text-sm text-foreground [&_p]:my-0"
                                  dangerouslySetInnerHTML={{ __html: renderMathInRichText(q.text) }}
                                />
                              ) : (
                                <p className="text-sm italic text-muted-foreground">(image-only question)</p>
                              )}
                              {ans === null ? (
                                <p className="flex items-center gap-1.5 text-sm font-medium text-amber-600 dark:text-amber-500">
                                  <AlertCircle className="h-3.5 w-3.5" />
                                  No answer marked
                                </p>
                              ) : optHtml ? (
                                <div className="flex items-start gap-1.5 text-sm">
                                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                  <span
                                    className="font-medium text-emerald-700 dark:text-emerald-400 [&_p]:my-0"
                                    dangerouslySetInnerHTML={{ __html: optHtml }}
                                  />
                                </div>
                              ) : (
                                <p className="flex items-center gap-1.5 text-sm">
                                  <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                  <span className="font-medium text-emerald-700 dark:text-emerald-400">
                                    Answer: {ans}
                                  </span>
                                </p>
                              )}
                              {q.is_excluded && (
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                  Excluded from scoring
                                </p>
                              )}
                            </div>
                            {canEdit && !q.is_excluded &&
                              editPopover(
                                q,
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 shrink-0 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10"
                                  title="Edit answer"
                                  aria-label={`Edit answer for question ${q.q_no}`}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>,
                              )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  /* Compact: the answer grid — q_no. (answer). */
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] gap-1.5">
                    {items.map((q) => {
                      const ans = answerLabel(q);
                      const chipClass = cn(
                        "flex items-baseline gap-1 rounded-lg border px-2 py-1.5 text-sm tabular-nums",
                        q.is_excluded
                          ? "border-dashed border-border/60 bg-muted/20 text-muted-foreground opacity-60"
                          : ans === null
                            ? "border-amber-500/40 bg-amber-500/[0.05]"
                            : "border-border/70 bg-muted/20",
                      );
                      const body = (
                        <>
                          <span className="font-semibold text-muted-foreground">{q.q_no}.</span>
                          {ans === null ? (
                            <span className="font-medium text-amber-600 dark:text-amber-500">(—)</span>
                          ) : (
                            <span className="font-bold text-foreground">({ans})</span>
                          )}
                        </>
                      );

                      if (!canEdit || q.is_excluded) {
                        return (
                          <div
                            key={q.id}
                            className={chipClass}
                            title={q.is_excluded ? "Excluded from scoring" : undefined}
                          >
                            {body}
                          </div>
                        );
                      }

                      return (
                        <Fragment key={q.id}>
                          {editPopover(
                            q,
                            <button
                              type="button"
                              className={cn(
                                chipClass,
                                "group cursor-pointer text-left transition-colors hover:border-primary/50 hover:bg-primary/[0.04]",
                                editingId === q.id && "border-primary ring-1 ring-primary/30",
                              )}
                              title="Click to edit this answer"
                            >
                              {body}
                              <Pencil className="ml-auto h-3 w-3 self-center text-muted-foreground opacity-0 transition-opacity group-hover:opacity-70" />
                            </button>,
                          )}
                        </Fragment>
                      );
                    })}
                  </div>
                )}
              </section>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
