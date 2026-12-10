/**
 * StepSetup — step 2, "Your test is ready" (docs/custom-tests-ux.md 3.9, under 12).
 *
 * The body of the step only: the builder page draws the frame, the test bar
 * and the purple Start button (which runs useStartFlow from ./StartButton).
 * Every value is already filled in — 25 questions or all of them, the
 * suggested time at the real exam's pace, Exam mode, no sections, an auto name
 * — so Start works the moment the screen opens; each block refines one choice.
 *
 *   Topics        the picks in words, with Change; under them the way to the
 *                 question list ("See the 28 questions") and what the student
 *                 has done there (2 always included · 1 left out)
 *   How many      a number field clamped with its reason, chips inside the
 *                 bounds; with sections on it is their total, read-only
 *   Time          suggested / Set my own / No timer, one row
 *   Mode          Exam or Practice, side by side
 *   More options  closed until asked for (or already used): Split into
 *                 sections with its editor (SectionsBlock, UX 11) and the name
 *
 * What everyone decides — how many, how long, which mode — is on the screen;
 * what few change (sections, the name) is one tap away under "More options",
 * which opens by itself when the test already has sections or a name of the
 * student's own. The step is about one phone screen long.
 *
 * The builder's messages (what step 1 changed here: "Only 31 questions now —
 * set to 31.", "Sections were rebuilt for your new picks.") sit at the top
 * until dismissed; a thin bank's notice sits under the heading (BodyNotices).
 *
 * One heading style for every block: Plus Jakarta 14 px semibold, as the kit's
 * legends. An exam's name never splits across lines ("the real SSC / MTS."):
 * its spaces are no-break spaces wherever it appears in a sentence here.
 */
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronDown, ChevronRight, X } from "lucide-react";
import { ModeCards, Notice, NumberField, SlowHint, TimeControl, TreeSkeleton } from "@/components/customTests/kit";
import { activeFacets } from "@/lib/customTests/draft";
import type { CtTimeChoice } from "@/components/customTests/kit";
import { NBSP, fmtInt, holdPhrase, keepTogether, plural } from "@/lib/customTests/format";
import { avoidLine, displayName, freshLine, TEST_NAME_MAX } from "@/lib/customTests/names";
import { ctRoutes } from "@/lib/customTests/routes";
import { clampCount, filterLabel } from "@/lib/customTests/setup";
import { cn } from "@/lib/utils";
import { useBuilder } from "./BuilderProvider";
import { SectionsBlock } from "./SectionsEditor";
import { ThinNotice } from "./BodyNotices";

/** The block headings' one style (the kit's legends use the same). */
const HEADING = "font-display text-sm font-semibold text-foreground";

/** "SSC MTS" as one word to the eye, inside any sentence (the library's helper). */
const holdName = holdPhrase;

const UNEXPECTED = "Something went wrong. Your choices are kept.";

const LINK =
    "inline-flex h-11 items-center gap-1 rounded-xl px-3 text-sm font-semibold text-[#5B2FE3] transition-colors hover:bg-[#6C3EF4]/10 " +
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const Block = ({ title, children, className }: { title?: string; children: ReactNode; className?: string }) => {
    const id = useId();
    return (
        <section aria-labelledby={title ? id : undefined} className={cn("min-w-0 space-y-2", className)}>
            {/* The same air under the heading as under the kit's legends (Time, Mode): padding, since margins here collapse. */}
            {title && (
                <h2 id={id} className={cn(HEADING, "pb-2")}>
                    {title}
                </h2>
            )}
            {children}
        </section>
    );
};

/** The builder's own notices, each with a way to put it away. */
const Message = ({ text, onDismiss }: { text: string; onDismiss: () => void }) => (
    <div className="relative">
        <Notice tone="amber" text={text} className="pr-12" />
        <button
            type="button"
            aria-label="Close"
            onClick={onDismiss}
            className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-xl text-[hsl(38_92%_30%)] transition-colors hover:bg-[hsl(38_92%_30%/0.1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            <X aria-hidden="true" className="h-4 w-4" />
        </button>
    </div>
);

export function StepSetup() {
    const b = useBuilder();
    const { draft, derived } = b;
    const navigate = useNavigate();

    const [editingName, setEditingName] = useState(false);
    const [typedName, setTypedName] = useState("");
    const nameField = useRef<HTMLInputElement>(null);
    const namePencil = useRef<HTMLButtonElement>(null);
    const nameId = useId();
    const topicsId = useId();
    const moreId = useId();
    // "More options": what the student last chose (null until they tap it), and whether it has opened by itself.
    const [moreChosen, setMoreChosen] = useState<boolean | null>(null);
    const [moreLatched, setMoreLatched] = useState(false);

    useEffect(() => {
        if (editingName) nameField.current?.select();
    }, [editingName]);

    if (!b.tree) {
        if (b.error) {
            return <Notice tone="error" text={UNEXPECTED} actions={[{ label: "Try again", onClick: b.retry }]} />;
        }
        return (
            <div className="space-y-3">
                <TreeSkeleton />
                <SlowHint loading onRetry={b.retry} />
            </div>
        );
    }

    const sectionsOn = !!draft.sections && !!derived.sections;
    const pins = draft.pins.length;
    const { bounds, limits } = derived;
    const today = b.bank?.today ?? null;

    // What a typed number is told when it is clamped: the builder's own wording.
    const ctx = { bounds, drawable: derived.drawable, pins, limits };
    const overMessage = clampCount(bounds.max + 1, ctx, derived.n).message ?? undefined;
    const underMessage = pins > 0 ? clampCount(0, ctx, derived.n).message ?? "" : "";

    const picks =
        derived.parts.length === 0
            ? `Everything in ${derived.categoryLabel}`
            : derived.parts
                  .map((part) => {
                      if (part.full) return part.name;
                      if (part.picks.length === 1) return part.picks[0].name;
                      const noun = part.picks.every((p) => p.level === 3) ? "chapters" : "topics";
                      return `${part.name} (${part.picks.length}${NBSP}${noun})`;
                  })
                  .join(", ");
    // Every line one tap from its control (UX principle 4): a filter a shortcut
    // turned on (Quick 10's "Not seen before") is named here, not only in the bar's count.
    const filterWords = activeFacets(draft.filters)
        .map((facet) => filterLabel(facet, draft.filters, b.tree?.facets ?? null))
        .filter(Boolean);
    const what = holdName([picks, ...filterWords].join(" · "), derived.categoryLabel);

    const timeValue: CtTimeChoice = {
        kind: draft.time.kind,
        minutes: draft.time.kind === "own" ? draft.time.minutes : derived.suggestedMinutes,
    };
    // "each section has its own timer" only while that is what will be sent (setup.ts eachTimer).
    const sectionalMinutes = sectionsOn && derived.eachTimer ? derived.minutes : null;

    const onTime = (next: CtTimeChoice) => {
        if (next.kind === "own") {
            if (draft.time.kind !== "own") b.setTimeKind("own");
            else b.setOwnMinutes(next.minutes);
        } else if (next.kind === "suggested") {
            if (draft.time.kind === "own") b.applySuggestedTime();
            else b.setTimeKind("suggested");
        } else {
            b.setTimeKind("none");
        }
    };

    /** Enter and Escape put focus back on Rename; leaving the field (Tab, a tap elsewhere) leaves it where it went. */
    const backToRename = () => requestAnimationFrame(() => namePencil.current?.focus({ preventScroll: true }));
    const commitName = (refocus: boolean) => {
        b.setName(typedName);
        setEditingName(false);
        if (refocus) backToRename();
    };

    // Built again from a test: say how many can be new when that is fewer than the test (R4).
    // With sections each draws from its own topics: the topics' total is not the reason (freshOf).
    const fresh = derived.fresh !== null && derived.fresh < derived.n ? freshLine(derived.fresh, derived.n, derived.sections ? null : derived.drawable) : null;
    const avoid = draft.fromTest && draft.preferNot.length > 0 ? (fresh ?? avoidLine(draft.preferNot.length)) : null;

    // "of 28 available": what the number above is out of. How many of them are always included is said once, on
    // the Topics card right above ("2 always included · 1 left out"); a number typed under it is refused with its reason.
    const available = `of ${fmtInt(derived.drawable)} available`;
    // Under "See the 28 questions": what the list is for, or — once used — what was done there.
    const removedCount = draft.removed.length;
    const listLine =
        pins > 0 || removedCount > 0
            ? [pins > 0 ? `${fmtInt(pins)} always included` : "", removedCount > 0 ? `${fmtInt(removedCount)} left out` : ""].filter(Boolean).join(" · ")
            : "Always include or leave out any question.";
    // Until the tree for these picks is in, every pin reads as outside them: say nothing rather than something false.
    const pinsOut = b.ready ? derived.pinsOut.length : 0;

    // Open by itself when it holds something of the student's (sections, a name of their own), and then it stays
    // open until they close it: sections that switch themselves off (one section left) must not fold the block
    // away together with the sentence that says so and its Undo.
    const holdsSomething = sectionsOn || draft.nameTouched;
    if (holdsSomething && !moreLatched) setMoreLatched(true);
    const moreOpen = moreChosen ?? (moreLatched || holdsSomething);
    // The bar's count, not the cards': a section with every question left out is skipped, and is not one of them.
    const moreLine =
        sectionsOn && derived.sentSections >= 2
            ? `Split into ${plural(derived.sentSections, "section", "sections")} · Name your test`
            : "Split into sections · Name your test";

    return (
        <div className="space-y-6">
            {b.messages.length > 0 && (
                <div className="space-y-2">
                    {b.messages.map((m) => (
                        <Message key={m.id} text={m.text} onDismiss={() => b.dismissMessage(m.id)} />
                    ))}
                </div>
            )}

            {today && today.left <= 0 && (
                <Notice
                    tone="amber"
                    text={`You've built ${plural(limits.max_tests_per_day, "test", "tests")} today, the daily limit. You can still take any saved test again. New tests open again at midnight.`}
                    actions={[{ label: "Go to my tests", onClick: () => navigate(ctRoutes.hub()) }]}
                />
            )}

            {/* Everything below is already chosen (UX 12 rule 6): the heading says so, and that it can all be changed. */}
            <div className="space-y-1.5">
                <h1 tabIndex={-1} data-step-heading className="font-display text-[22px] font-bold leading-7 text-foreground [text-wrap:balance] focus:outline-none">
                    Your test is ready
                </h1>
                <p className="text-sm text-muted-foreground [text-wrap:pretty]">Start now, or change anything first.</p>
            </div>

            <ThinNotice />

            {/* Topics: what was picked, the way back to change it, and the way to the questions themselves. */}
            <section aria-labelledby={topicsId} data-block="topics" className="overflow-hidden rounded-xl border border-border/60 bg-card">
                <div className="flex items-start gap-1 py-1 pl-4 pr-1">
                    <div className="min-w-0 flex-1 py-2.5">
                        <h2 id={topicsId} className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                            Topics
                        </h2>
                        <p className="mt-0.5 break-words text-[15px] font-medium leading-snug text-foreground [text-wrap:pretty]">{what}</p>
                        {avoid && <p className="mt-1 text-[13px] leading-snug text-muted-foreground [text-wrap:pretty]">{avoid}</p>}
                    </div>
                    <Link to={ctRoutes.builder({ step: "choose" })} state={{ ctFrom: "setup" }} className={cn(LINK, "shrink-0")}>
                        Change
                    </Link>
                </div>
                <Link
                    to={ctRoutes.builder({ step: "questions" })}
                    state={{ ctFrom: "setup" }}
                    className="flex min-h-14 items-center justify-between gap-3 border-t border-border/60 px-4 py-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted/40"
                >
                    <span className="min-w-0">
                        <span className="block text-sm font-semibold text-[#5B2FE3]">
                            See the <span className="tabular-nums">{fmtInt(derived.drawable)}</span> {derived.drawable === 1 ? "question" : "questions"}
                        </span>
                        {/* What the list is for, until the student has used it; then what they did there. */}
                        <span className="mt-0.5 block text-[13px] tabular-nums leading-snug text-muted-foreground [text-wrap:pretty]">{listLine}</span>
                    </span>
                    <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-[#5B2FE3]" />
                </Link>
                {pinsOut > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-x-2 border-t border-[hsl(38_92%_30%/0.15)] bg-[hsl(38_92%_95%)] py-1 pl-4 pr-1 text-[13px] font-medium text-[hsl(38_92%_30%)]">
                        <p className="min-w-0 flex-1 py-1.5 [text-wrap:pretty]">
                            {pinsOut === 1
                                ? "1 question you chose to always include is outside your topics. It's still in your test."
                                : `${fmtInt(pinsOut)} questions you chose to always include are outside your topics. They're still in your test.`}
                        </p>
                        <Link
                            to={ctRoutes.builder({ step: "questions", view: "pinned" })}
                            state={{ ctFrom: "setup" }}
                            className="inline-flex h-11 shrink-0 items-center rounded-xl px-3 text-[13px] font-semibold underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            See them
                        </Link>
                    </div>
                )}
            </section>

            <div className="grid gap-6 md:grid-cols-2 md:gap-8">
                {/* How many */}
                <Block title="How many questions">
                    {sectionsOn ? (
                        <p className="flex min-h-12 items-center text-sm text-foreground">
                            <span className="text-lg font-semibold tabular-nums">{fmtInt(derived.n)}</span>&nbsp;· set by your sections
                        </p>
                    ) : (
                        <>
                            {/* The number and what it is out of on one line: "25 of 28 available". */}
                            <div className="flex flex-wrap items-start gap-x-3">
                                <NumberField
                                    value={derived.n}
                                    min={bounds.min}
                                    max={bounds.max}
                                    label="How many questions"
                                    overMessage={overMessage}
                                    underMessage={underMessage}
                                    // No empty line held under the field: its message shows while the thumb
                                    // is on the field or its − / +, which are above it and do not move.
                                    reserveMessage={false}
                                    onChange={(v) => b.setCount(v)}
                                />
                                <p data-count-of="" className="flex min-h-12 items-center text-[13px] tabular-nums text-muted-foreground">
                                    {keepTogether(available)}
                                </p>
                            </div>
                            {derived.chips.length > 0 && (
                                <div role="group" aria-label="Quick sizes" className="flex flex-wrap gap-2">
                                    {derived.chips.map((chip) => {
                                        const on = chip.value === derived.n;
                                        return (
                                            <button
                                                key={chip.label}
                                                type="button"
                                                aria-pressed={on}
                                                onClick={() => b.setCount(chip.value)}
                                                className={cn(
                                                    "h-11 min-w-[3.25rem] rounded-full border px-4 text-sm font-medium tabular-nums transition-colors duration-150 motion-reduce:transition-none",
                                                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                                                    on
                                                        ? "border-[#6C3EF4] bg-[#6C3EF4]/10 text-[#5B2FE3]"
                                                        : "border-border bg-card text-foreground hover:border-[#6C3EF4]/40",
                                                )}
                                            >
                                                {chip.label}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </>
                    )}
                    {sectionsOn && (
                        <p data-count-of="" className="text-[13px] tabular-nums text-muted-foreground">
                            {keepTogether(available)}
                        </p>
                    )}
                </Block>

                {/* Time */}
                <Block>
                    <TimeControl
                        value={timeValue}
                        onChange={onTime}
                        n={derived.n}
                        suggestedMinutes={derived.suggestedMinutes}
                        paceText={holdName(derived.timeReason, derived.categoryLabel)}
                        maxMinutes={limits.max_minutes}
                        sectionTotalMinutes={sectionalMinutes}
                        // From the draft, not the control's own memory: the "Use N min"
                        // offer must still be there after a visit to step 1 or the list.
                        hint={derived.ownHint}
                    />
                </Block>
            </div>

            {/* Mode */}
            <Block>
                <ModeCards value={draft.mode} onChange={b.setMode} twoUp />
            </Block>

            {/* More options: what few students change. Open when it already holds something of theirs. */}
            <section data-block="more" className="border-t border-border/60 pt-1">
                <button
                    type="button"
                    aria-expanded={moreOpen}
                    aria-controls={moreId}
                    onClick={() => setMoreChosen(!moreOpen)}
                    className="-mx-2 flex min-h-14 w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-xl px-2 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted/40"
                >
                    <span className="min-w-0">
                        <span className={cn(HEADING, "block")}>More options</span>
                        <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground [text-wrap:pretty]">{moreLine}</span>
                    </span>
                    {/* A word on the opener, not a bare chevron (UX 12 rule 4). */}
                    <span className="inline-flex shrink-0 items-center gap-0.5 text-[13px] font-semibold text-[#5B2FE3]">
                        {moreOpen ? "Hide" : "Show"}
                        <ChevronDown aria-hidden="true" className={cn("h-4 w-4 transition-transform duration-200 motion-reduce:transition-none", moreOpen && "rotate-180")} />
                    </span>
                </button>

                <div id={moreId} hidden={!moreOpen} className="space-y-6 pb-1 pt-3">
                    {/* Sections: the switch, its helper line and the editor (SectionsEditor.tsx) */}
                    <Block>
                        <SectionsBlock />
                    </Block>

                    {/* Name */}
                    <Block>
                        {editingName ? (
                            // The field and its hint stay clear of the bar while typing (BuilderFrame).
                            <div className="space-y-1" data-keep-visible>
                                <label htmlFor={nameId} className={HEADING}>
                                    Name
                                </label>
                                <input
                                    ref={nameField}
                                    id={nameId}
                                    value={typedName}
                                    // Room for 80 emoji (two UTF-16 units each); trimName holds it to 80 characters.
                                    maxLength={TEST_NAME_MAX * 2}
                                    autoFocus
                                    onChange={(e) => setTypedName(e.target.value)}
                                    onBlur={() => commitName(false)}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                            e.preventDefault();
                                            commitName(true);
                                        }
                                        if (e.key === "Escape") {
                                            e.preventDefault();
                                            setEditingName(false);
                                            backToRename();
                                        }
                                    }}
                                    className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                                />
                                <p className="text-xs text-muted-foreground [text-wrap:pretty]">
                                    Up to {TEST_NAME_MAX} characters. Leave it empty for {derived.autoName}.
                                </p>
                            </div>
                        ) : (
                            <div className="flex items-start gap-3">
                                <h2 className={cn(HEADING, "w-14 shrink-0 pt-3")}>Name</h2>
                                <p className="min-w-0 flex-1 break-words pt-3 text-sm leading-snug text-foreground [text-wrap:pretty]">{displayName(derived.name, [derived.categoryLabel])}</p>
                                <button
                                    ref={namePencil}
                                    type="button"
                                    aria-label={`Rename test, ${derived.name}`}
                                    onClick={() => {
                                        setTypedName(draft.nameTouched ? draft.name : derived.name);
                                        setEditingName(true);
                                    }}
                                    className={cn(LINK, "shrink-0")}
                                >
                                    Rename
                                </button>
                            </div>
                        )}
                    </Block>
                </div>
            </section>
        </div>
    );
}
