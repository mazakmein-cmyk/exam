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
 */
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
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
import { ListChecks, Copy, Check, AlertCircle, Loader2, Pencil, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { renderMathInRichText } from "@/lib/renderMath";
import { hasAnswerKey, resolveAnswerIndexes } from "@/lib/answerKey.js";
import { isOptionFilled, htmlToPlainText } from "@/lib/richText";
import { cn } from "@/lib/utils";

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

export default function AnswerKeyDialog({
  open,
  onOpenChange,
  examId,
  examName,
  sections,
  languageLabel,
  canEdit = false,
  onSaveAnswer,
  editDisabledReason,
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
  /** Why editing is unavailable (published / non-primary language). Shown as a hint. */
  editDisabledReason?: string;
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

  // Closing the dialog drops any half-made edit.
  useEffect(() => {
    if (!open) {
      setEditingId(null);
      setDraft("");
      setShowText(false);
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
          <div className="space-y-1">
            {options.map((opt: any, idx: number) => {
              if (!isOptionFilled(opt, optionImages[idx])) return null;
              const idxStr = String(idx);
              const selected = isMulti
                ? Array.isArray(draft) && draft.includes(idxStr)
                : draft === idxStr;
              const plain = htmlToPlainText(opt);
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
                  <span className="min-w-0 flex-1 truncate">
                    {plain || "(image option)"}
                  </span>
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* transition-none: the shared dialog animates height, and this one's
          height jumps when "Show question text" is toggled. */}
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto transition-none">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-6">
            <ListChecks className="h-5 w-5 text-primary" />
            Answer Key
          </DialogTitle>
          <DialogDescription>
            Every question's answer in one place{languageLabel ? ` · ${languageLabel}` : ""}. Choice answers are shown as option numbers; numeric answers as entered.
          </DialogDescription>
        </DialogHeader>

        {/* Toolbar: summary + show-text + copy */}
        {!loading && !error && questions.length > 0 && (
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
          </div>
        )}

        {/* Edit affordance hint */}
        {!loading && !error && questions.length > 0 && (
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

        {loading ? (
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
