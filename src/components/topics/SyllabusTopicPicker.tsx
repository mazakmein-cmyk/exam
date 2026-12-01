/**
 * SyllabusTopicPicker.tsx — choose ONE topic out of an exam's syllabus
 * (Subject → Chapter → Topic). The body of a popover: the caller owns the
 * trigger, the Popover and what a choice means.
 *
 * Shared by the creator's topic chip (QuestionTopicChip) and the admin
 * console, which is why it is "just the control": it never toasts (creator
 * pages use useToast, the admin console uses sonner), never talks to Supabase,
 * and never decides whether it may be shown. It also never INVENTS — the list
 * is the syllabus as it stands; new entries come from the tagger or the admin.
 *
 * Two modes, one list:
 *   · typing two or more characters searches every subject at once and shows
 *     at most 50 matches, each as the topic with its "Subject › Chapter" under
 *     it — topic names repeat across chapters, so the trail is what tells two
 *     "Introduction"s apart;
 *   · otherwise it is the tree: a subject switcher, then that subject's
 *     chapters with their topics.
 *
 * A syllabus runs to ~2,000 topics, and cmdk mounts every item it is given, so
 * the list is never all of them: one subject at a time, and inside a subject
 * only the first chapters (about 120 topics' worth, plus the chapter of the
 * current value) start open — the rest are one-line rows that open on select.
 *
 * Built like CategoryCombobox: `Command shouldFilter={false}` with our own
 * filtering (cmdk's filter matches an item's `value`, not its label, and
 * re-sorts by score, which would scramble the tree), and node ids as item
 * values because cmdk highlights by value and names are not unique.
 */
import * as React from "react";
import { Check, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { searchTopics, topicPath } from "@/lib/questionTopicTree.js";
import type { TopicIndex, TopicNode, TopicPath } from "@/lib/questionTopics";

export type { TopicIndex, TopicNode, TopicPath };

export type SyllabusTopicPickerProps = {
  /** The syllabus, from `buildTopicIndex(nodes)` in lib/questionTopicTree.js. */
  index: TopicIndex;
  /** The topic set right now — ticked, and where the picker opens. `null` = none. */
  value: string | null;
  /** Called with the chosen topic's id. Choosing the current one calls it too; the caller decides what that means. */
  onSelect: (topicId: string) => void;
  /** Rendered under the list — e.g. the chip's "Let MockSetu decide again". */
  footer?: React.ReactNode;
  /** Shown instead of the built-in wording whenever there is nothing to list. */
  emptyText?: string;
};

const SEARCH_MIN_CHARS = 2;
const SEARCH_LIMIT = 50;
/** Chapters start open until this many topics are on screen; later ones start as one-line rows. */
const BROWSE_TOPIC_BUDGET = 120;
/** Chapter rows are cmdk items too; the prefix keeps their values apart from topic ids. */
const CHAPTER_VALUE_PREFIX = "chapter:";

const NO_RESULTS: TopicPath[] = [];
const NO_TOGGLES: ReadonlyMap<string, boolean> = new Map();

type ChapterRow = { chapter: TopicNode; topics: TopicNode[]; open: boolean };

// `--accent` is the brand purple, so a highlighted row is purple with white
// text: anything muted inside it has to follow the row or it disappears.
const MUTED_IN_ROW = "text-muted-foreground group-data-[selected=true]:text-accent-foreground/80";

export function SyllabusTopicPicker({ index, value, onSelect, footer, emptyText }: SyllabusTopicPickerProps) {
  const current = React.useMemo(() => topicPath(index, value) as TopicPath | null, [index, value]);

  const [query, setQuery] = React.useState("");
  const [subjectId, setSubjectId] = React.useState<string | null>(() => current?.subject.id ?? null);
  const [toggled, setToggled] = React.useState<ReadonlyMap<string, boolean>>(NO_TOGGLES);
  const listRef = React.useRef<HTMLDivElement>(null);
  const tabsRef = React.useRef<HTMLDivElement>(null);

  // The caller usually passes a fresh closure on every render; the rows keep
  // one stable handler and read the latest through a ref.
  const onSelectRef = React.useRef(onSelect);
  onSelectRef.current = onSelect;
  const pick = React.useCallback((topicId: string) => onSelectRef.current(topicId), []);

  const subjects = index.subjects;
  // Survives an index rebuilt under an open picker: a subject that is gone
  // falls back to the first one instead of an empty list.
  const subject = subjects.find((s) => s.id === subjectId) ?? subjects[0] ?? null;

  const trimmed = query.trim();
  const searching = trimmed.length >= SEARCH_MIN_CHARS;
  const results = React.useMemo(
    () => (searching ? (searchTopics(index, trimmed, SEARCH_LIMIT) as TopicPath[]) : NO_RESULTS),
    [index, searching, trimmed],
  );

  const chapters = React.useMemo(() => {
    const rows: ChapterRow[] = [];
    if (!subject) return rows;
    let shown = 0;
    for (const chapter of index.children.get(subject.id) ?? []) {
      const topics = index.children.get(chapter.id) ?? [];
      // A chapter with nothing under it offers nothing to pick.
      if (topics.length === 0) continue;
      const withinBudget = shown < BROWSE_TOPIC_BUDGET;
      if (withinBudget) shown += topics.length;
      const byDefault = withinBudget || chapter.id === current?.chapter.id;
      rows.push({ chapter, topics, open: toggled.get(chapter.id) ?? byDefault });
    }
    return rows;
  }, [index, subject, toggled, current]);

  // Where the keyboard starts: on the current topic, else on the first topic
  // that is on screen — not on a chapter row, where Enter would fold a chapter
  // instead of picking anything. cmdk moves the highlight after that; a switch
  // of subject puts it back on the new subject's first open topic.
  const [highlight, setHighlight] = React.useState(() => {
    if (current) return current.topic.id;
    const firstOpen = chapters.find((row) => row.open);
    return firstOpen ? firstOpen.topics[0].id : "";
  });
  const shownSubjectRef = React.useRef(subject?.id);
  React.useEffect(() => {
    if (shownSubjectRef.current === subject?.id) return;
    shownSubjectRef.current = subject?.id;
    const firstOpen = chapters.find((row) => row.open);
    setHighlight(firstOpen ? firstOpen.topics[0].id : "");
  }, [subject?.id, chapters]);

  const toggleChapter = React.useCallback(
    (itemValue: string) => {
      const chapterId = itemValue.slice(CHAPTER_VALUE_PREFIX.length);
      const row = chapters.find((r) => r.chapter.id === chapterId);
      if (!row) return;
      setToggled((prev) => new Map(prev).set(chapterId, !row.open));
    },
    [chapters],
  );

  const chooseSubject = (id: string) => {
    setSubjectId(id);
    if (listRef.current) listRef.current.scrollTop = 0;
  };

  // With many subjects the strip scrolls sideways; keep the active one in view.
  React.useLayoutEffect(() => {
    const active = tabsRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    active?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [subject?.id, searching]);

  const onTabsKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const at = subjects.findIndex((s) => s.id === subject?.id);
    let next = -1;
    if (e.key === "ArrowRight") next = (at + 1) % subjects.length;
    else if (e.key === "ArrowLeft") next = (at - 1 + subjects.length) % subjects.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = subjects.length - 1;
    else if (e.key === "Enter" || e.key === " ") {
      // The tab's own activation. cmdk listens on the whole Command and would
      // read this Enter as "pick the highlighted topic".
      e.stopPropagation();
      return;
    } else return; // Up / Down still drive the list from here.
    e.preventDefault();
    e.stopPropagation();
    chooseSubject(subjects[next].id);
    e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };

  const nothing = (text: string) => (
    <p className="px-3 py-6 text-center text-sm text-muted-foreground" role="status">
      {emptyText ?? text}
    </p>
  );

  let body: React.ReactNode;
  if (searching) {
    body =
      results.length === 0 ? (
        nothing(`No topic matches “${trimmed}”.`)
      ) : (
        <div className="p-1">
          {results.map((path) => (
            <CommandItem
              key={path.topic.id}
              value={path.topic.id}
              onSelect={pick}
              className="group items-start gap-2"
            >
              <Check
                className={cn("mt-0.5 h-4 w-4 shrink-0", path.topic.id === value ? "opacity-100" : "opacity-0")}
              />
              <span className="min-w-0 flex-1">
                <span className="block break-words font-medium">{path.topic.name}</span>
                <span className={cn("block break-words text-xs", MUTED_IN_ROW)}>
                  {path.subject.name} › {path.chapter.name}
                </span>
              </span>
            </CommandItem>
          ))}
          {results.length >= SEARCH_LIMIT && (
            <p className="px-2 py-2 text-[11px] text-muted-foreground">
              Showing the first {SEARCH_LIMIT} matches — keep typing to narrow it down.
            </p>
          )}
        </div>
      );
  } else if (!subject) {
    body = nothing("This exam's syllabus has no topics yet.");
  } else if (chapters.length === 0) {
    body = nothing(`No topics under ${subject.name} yet.`);
  } else {
    body = (
      <div className="p-1">
        {chapters.map(({ chapter, topics, open }) => (
          <React.Fragment key={chapter.id}>
            <CommandItem
              value={`${CHAPTER_VALUE_PREFIX}${chapter.id}`}
              onSelect={toggleChapter}
              aria-label={`${chapter.name}, ${topics.length} ${topics.length === 1 ? "topic" : "topics"}, ${open ? "expanded" : "collapsed"}`}
              data-chapter-open={open}
              className="gap-1.5 text-xs font-semibold text-muted-foreground"
            >
              <ChevronRight className={cn("h-3.5 w-3.5 shrink-0 transition-transform", open && "rotate-90")} />
              <span className="min-w-0 flex-1 break-words">{chapter.name}</span>
              <span className="shrink-0 font-normal tabular-nums opacity-70">{topics.length}</span>
            </CommandItem>
            {open &&
              topics.map((topic) => (
                <CommandItem key={topic.id} value={topic.id} onSelect={pick} className="gap-2 pl-3">
                  <Check className={cn("h-4 w-4 shrink-0", topic.id === value ? "opacity-100" : "opacity-0")} />
                  <span className="min-w-0 flex-1 break-words">{topic.name}</span>
                </CommandItem>
              ))}
          </React.Fragment>
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      <Command shouldFilter={false} value={highlight} onValueChange={setHighlight} label="Choose a topic">
        <CommandInput placeholder="Search topics…" value={query} onValueChange={setQuery} />
        {!searching && subjects.length > 1 && (
          <div
            ref={tabsRef}
            role="tablist"
            aria-label="Subject"
            className="flex gap-1 overflow-x-auto border-b px-2 py-1.5"
            onKeyDown={onTabsKeyDown}
          >
            {subjects.map((s) => {
              const active = s.id === subject?.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  className={cn(
                    "shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                  onClick={() => chooseSubject(s.id)}
                >
                  {s.name}
                </button>
              );
            })}
          </div>
        )}
        <CommandList ref={listRef} className="max-h-[min(50vh,20rem)]">
          {body}
        </CommandList>
      </Command>
      {footer ? <div className="border-t p-1">{footer}</div> : null}
    </div>
  );
}

export default SyllabusTopicPicker;
