/**
 * QuestionTopicChip.tsx — the topic of a question, as a chip on its row in the
 * Edit Exam page's question list, and the way to change it.
 *
 * Topics are assigned in the background, a minute or two after a question is
 * saved, so the chip has to be honest about time as well as about the answer:
 *
 *   tagged    "Chapter › Topic" (the subject is one hover away, in the title)
 *   pending   "Tagging…" — it is on its way
 *   stalled   "No topic yet" — the tagger could not place it, or the page
 *             stopped waiting; either way it is still trying on the server
 *   unknown / empty   nothing at all. No chip while the database has no topic
 *             column, and none for a question with nothing in it to classify:
 *             a chip that promises a tag the row cannot get is worse than none.
 *
 * Every chip that does render opens the picker — a creator can always set the
 * topic by hand, from the existing list only, without waiting for the tagger.
 * A topic they set is marked as theirs and offers the way back ("Let MockSetu
 * decide again").
 *
 * Rendering this component at all is a decision the CALLER makes
 * (useQuestionTopics().visible — the admin's per-creator grant). It is a
 * hand-rolled <button> like the row's Table and Image chips, not a <Badge>
 * (which renders a <div> and cannot sit inside a button), and it stops its
 * click from reaching the row behind. Semantic colour tokens only.
 */
import * as React from "react";
import { Loader2, Pin, Sparkles, Tag, Undo2 } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SyllabusTopicPicker } from "@/components/topics/SyllabusTopicPicker";
import type { TopicIndex, TopicPath, TopicSource, TopicState } from "@/lib/questionTopics";

export type { TopicIndex, TopicPath, TopicSource, TopicState };

export type QuestionTopicChipProps = {
  /** From `useQuestionTopics().stateOf(q)`. */
  state: TopicState;
  /** Subject / chapter / topic when `state` is "tagged"; null otherwise. */
  path: TopicPath | null;
  /** Who set the topic. "manual" shows the marker and offers the way back. */
  source: TopicSource | null;
  /** The exam's syllabus, for the picker. */
  index: TopicIndex | null;
  /** A change to THIS question is being saved. */
  busy?: boolean;
  /** A topic id chosen from the list, or `null` for "let MockSetu decide again". */
  onChange: (topicId: string | null) => void;
};

const PENDING_TITLE =
  "MockSetu is assigning a topic. This usually takes a minute or two. Click to choose one yourself.";
const STALLED_TITLE =
  "MockSetu could not classify this question yet and will keep trying. Click to choose a topic.";

const CHIP =
  "inline-flex max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-70 aria-disabled:cursor-default aria-disabled:opacity-70";
// A set topic reads as content; a missing one as an empty, outlined slot.
const CHIP_TAGGED = "bg-muted text-foreground/80 hover:bg-foreground/10 hover:text-foreground";
const CHIP_WAITING =
  "text-muted-foreground ring-1 ring-inset ring-border hover:bg-muted hover:text-foreground";

export function QuestionTopicChip({ state, path, source, index, busy = false, onChange }: QuestionTopicChipProps) {
  const [open, setOpen] = React.useState(false);

  if (state === "unknown" || state === "empty") return null;

  // "tagged" without a path cannot be drawn; it reads as still on its way.
  const tagged = state === "tagged" && !!path;
  const stalled = state === "stalled";
  const manual = tagged && source === "manual";

  const trail = tagged ? `${path.subject.name} › ${path.chapter.name} › ${path.topic.name}` : "";
  const title = tagged ? trail : stalled ? STALLED_TITLE : PENDING_TITLE;
  const label = tagged
    ? `Topic: ${trail}${manual ? " (set by you)" : ""}. Change topic`
    : stalled
      ? "No topic yet. Choose a topic"
      : "Topic is being assigned. Choose one yourself";

  const choose = (topicId: string) => {
    setOpen(false);
    // Re-picking what the creator already set changes nothing. Picking what
    // the TAGGER chose is a real act: it makes the topic theirs, so a later
    // re-tag leaves it alone.
    if (manual && topicId === path.topic.id) return;
    onChange(topicId);
  };

  return (
    <Popover open={open && !!index && !busy} onOpenChange={setOpen} modal={true}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`${CHIP} ${tagged ? CHIP_TAGGED : CHIP_WAITING}`}
          title={title}
          aria-label={label}
          aria-busy={busy || undefined}
          // Busy is aria-disabled, not `disabled`: the popover hands focus back
          // to this button as it closes, and a disabled button would drop it
          // to <body> — a keyboard user would lose their place in the list.
          aria-disabled={busy || undefined}
          disabled={!index}
          data-topic-state={tagged ? "tagged" : stalled ? "stalled" : "pending"}
          onClick={(e) => {
            // The row behind is clickable; the chip's click is the chip's.
            e.stopPropagation();
            // A prevented click is one Radix's trigger does not act on.
            if (busy) e.preventDefault();
          }}
        >
          {busy ? (
            <Loader2 className="h-3 w-3 shrink-0 animate-spin" aria-hidden="true" />
          ) : tagged || stalled ? (
            <Tag className="h-3 w-3 shrink-0" aria-hidden="true" />
          ) : (
            <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
          )}
          {tagged ? (
            <>
              <span className="max-w-[9rem] truncate">{path.chapter.name}</span>
              <span className="opacity-50" aria-hidden="true">
                ›
              </span>
              <span className="max-w-[12rem] truncate">{path.topic.name}</span>
              {manual && (
                <span className="inline-flex shrink-0 text-primary" title="Set by you" data-topic-manual="">
                  <Pin className="h-3 w-3" aria-hidden="true" />
                </span>
              )}
            </>
          ) : stalled ? (
            "No topic yet"
          ) : (
            "Tagging…"
          )}
        </button>
      </PopoverTrigger>
      {/* Portaled (question rows are stacking contexts inside a scroll box),
          but React still bubbles its clicks to the row — stop them here too. */}
      <PopoverContent
        align="start"
        sideOffset={6}
        className="w-[min(22rem,calc(100vw-1.5rem))] p-0"
        onClick={(e) => e.stopPropagation()}
      >
        {index && (
          <SyllabusTopicPicker
            index={index}
            value={tagged ? path.topic.id : null}
            onSelect={choose}
            footer={
              manual ? (
                <button
                  type="button"
                  className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => {
                    setOpen(false);
                    onChange(null);
                  }}
                >
                  <Undo2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Let MockSetu decide again
                </button>
              ) : undefined
            }
          />
        )}
      </PopoverContent>
    </Popover>
  );
}

export default QuestionTopicChip;
