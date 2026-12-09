/**
 * SectionsEditor — "Split into sections" on Set up (docs/custom-tests-ux.md
 * 11.1–11.4, words 11.7, under the rules of section 12).
 *
 * ONE IDEA: each section shows what is in it, and every line has Move.
 *
 *   Split into sections                         [ ●  ]
 *   Each section has its own questions. Tap Move to put a topic in another section.
 *   Timer  (●) One for the whole test
 *          ( ) One for each section
 *   ┌ SECTION 1                              (⋯) ┐   ⋯ = "More for Section 1":
 *   │ Maths + Reasoning                          │   Rename · Move section up ·
 *   │ Numerical and Mathematical Ability  (Move) │   Move section down · Remove section
 *   │ 28 questions                               │
 *   │ Show 2 chapters ⌄                          │   opens the line in place
 *   │ Questions [−] 20 [+]                       │
 *   │ of 56 available                            │
 *   └────────────────────────────────────────────┘
 *   ( + Add a section )
 *   Total: 40 questions · 40 min
 *   Start again with one section per subject       only once the student changed it
 *
 * Everything drawn comes from the builder (derived.sections, one card each
 * with its lines and their Move choices; derived.sectionsEditor, the words
 * around them). This file only draws them and keeps what is on screen for a
 * moment: the Undo stub of the last change (six seconds, in the place where
 * the change happened), a card's count line (four seconds), which lines are
 * opened, and where focus goes next.
 *
 * Every change says what it did where the student is looking, with Undo: a
 * move puts its stub under the moved line in its new section, where focus
 * goes, and tints the line for a moment (R10: "Section 7 had nothing left and
 * was removed" too — never a screen away); a section removed leaves its stub
 * in its place; sections switched off leave theirs under the switch. Focus
 * follows: the moved line in its new section, the section moved or made, or
 * the switch.
 *
 * What a screen reader hears: one polite live region, on the page from the
 * start, says the stub's sentence and any count line after each action (a
 * region created already holding its words is often not read, H9). The stub
 * and the count line themselves are plain text.
 *
 * Surfaces: SectionMove (Move: a Drawer below 768 px, a Popover beside the
 * button from 768), SectionAdd ("New section — what goes in it?"),
 * SectionRemove (the confirmation that says where the topics go). None opens
 * another.
 */
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ChevronDown, MoreHorizontal, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { ChoiceMark, NumberField, UndoStub } from "@/components/customTests/kit";
import { OUTLINE_HOVER } from "@/components/customTests/kit/targets";
import { fmtInt, keepTogether, plural } from "@/lib/customTests/format";
import { SECTION_WORDS, flatLines } from "@/lib/customTests/sections";
import type { CtSectionLine } from "@/lib/customTests/sections";
import { SECTION_NAME_MAX } from "@/lib/customTests/setup";
import type { CtSectionsEditor, CtSectionView } from "@/lib/customTests/setup";
import { cn } from "@/lib/utils";
import { useBuilder } from "./BuilderProvider";
import type { CtSectionsActionResult } from "./BuilderProvider";
import { AddSectionSurface } from "./SectionAdd";
import { MoveButton, MoveDrawer } from "./SectionMove";
import { lineCount, partsToggle, useWideSurface } from "./sectionsUi";
import { RemoveSectionDialog } from "./SectionRemove";

/** The block headings' one style (StepSetup's). */
const HEADING = "font-display text-sm font-semibold text-foreground";

/** A quiet word that acts: "Show 3 topics", "Show all 9", "Start again with one section per subject". */
const QUIET =
    "inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-[13px] font-semibold text-[#5B2FE3] transition-colors " +
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted";

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

const STUB_MS = 6000;
const COUNT_MS = 4000;
const FLASH_MS = 2400;

/** Where a stub stands: under the switch, inside a card at a line's place or just under a line, in a card's place in the list, or under the cards. */
type Anchor =
    | { kind: "switch" }
    | { kind: "line"; section: string; index: number }
    | { kind: "after"; section: string; line: string }
    | { kind: "slot"; index: number }
    | { kind: "end" };

/** Where focus goes: the first of these that is on the page. */
type FocusTarget = {
    line?: string | null;
    section?: string | null;
    menu?: string | null;
    switch?: boolean;
    add?: boolean;
    startAgain?: boolean;
    el?: HTMLElement | null;
};

type Stub = { id: number; text: string; undo: () => void; at: Anchor; back: FocusTarget };

// ── One line of a card, opening in place to its parts ───────────────────────

type LineProps = {
    line: CtSectionLine;
    /** The card's title already says this line's name (a section holding one thing): say it once. */
    named?: boolean;
    openIds: ReadonlySet<string>;
    onToggle: (id: string) => void;
    flash: string | null;
    moveWord: string;
    wide: boolean;
    onOpenDrawer: (line: CtSectionLine, from: HTMLButtonElement) => void;
    onPick: (line: CtSectionLine, to: string) => void;
};

function LineItem({ line, named = false, openIds, onToggle, flash, moveWord, wide, onOpenDrawer, onPick }: LineProps) {
    const open = openIds.has(line.id);
    const partsId = useId();
    return (
        <li data-line={line.id}>
            <div
                className={cn(
                    "-mx-2 flex items-start gap-3 rounded-xl px-2 py-1.5 transition-colors duration-700 motion-reduce:transition-none",
                    flash === line.id ? "bg-[#6C3EF4]/[0.08]" : "bg-transparent",
                )}
            >
                <div className="min-w-0 flex-1 pt-1">
                    <p
                        data-line-name={line.id}
                        tabIndex={-1}
                        className={cn("break-words text-sm font-medium leading-snug text-foreground [text-wrap:pretty] focus:outline-none", named && "sr-only")}
                    >
                        {line.name}
                    </p>
                    <p className="text-[13px] tabular-nums leading-snug text-muted-foreground">{lineCount(line)}</p>
                </div>
                {line.canMove && <MoveButton line={line} word={moveWord} wide={wide} onOpenDrawer={onOpenDrawer} onPick={onPick} />}
            </div>
            {line.canOpen && (
                <button type="button" aria-expanded={open} aria-controls={partsId} onClick={() => onToggle(line.id)} className={cn(QUIET, "-ml-2")}>
                    {partsToggle(line, open)}
                    <ChevronDown aria-hidden="true" className={cn("h-4 w-4 transition-transform motion-reduce:transition-none", open && "rotate-180")} />
                </button>
            )}
            {line.canOpen && open && (
                <div id={partsId} className="mb-1 ml-1 border-l border-border/70 pl-3">
                    {line.hiddenNote && <p className="pb-1 pt-1 text-[13px] leading-snug text-muted-foreground [text-wrap:pretty]">{line.hiddenNote}</p>}
                    <ul>
                        {line.parts.map((p) => (
                            <LineItem key={p.id} line={p} openIds={openIds} onToggle={onToggle} flash={flash} moveWord={moveWord} wide={wide} onOpenDrawer={onOpenDrawer} onPick={onPick} />
                        ))}
                    </ul>
                </div>
            )}
        </li>
    );
}

// ── One section card ─────────────────────────────────────────────────────────

type CardProps = {
    s: CtSectionView;
    editor: CtSectionsEditor;
    wide: boolean;
    perSection: boolean;
    maxQuestions: number;
    /** The room for this section's clock: the most the sections may take, less the others'. */
    maxMinutes: number;
    minutesLimit: number;
    countLine: string | null;
    flash: string | null;
    /** A stub inside this card, at this place among its lines. */
    stub: { node: ReactNode; index: number } | null;
    onOpenDrawer: (line: CtSectionLine, from: HTMLButtonElement) => void;
    onPick: (line: CtSectionLine, to: string) => void;
    onMoveSection: (s: CtSectionView, dir: -1 | 1) => void;
    onAskRemove: (s: CtSectionView) => void;
    /** A name, a count or minutes changed by hand: a stub's Undo would throw that away, so the stub goes (R6). */
    onEdit: () => void;
};

function SectionCard({ s, editor, wide, perSection, maxQuestions, maxMinutes, minutesLimit, countLine, flash, stub, onOpenDrawer, onPick, onMoveSection, onAskRemove, onEdit }: CardProps) {
    const b = useBuilder();
    const [editing, setEditing] = useState(false);
    const [typed, setTyped] = useState(s.name);
    const [openIds, setOpenIds] = useState<Set<string>>(() => new Set());
    const [all, setAll] = useState(false);
    const field = useRef<HTMLInputElement>(null);
    const nameButton = useRef<HTMLButtonElement>(null);
    // A menu item that puts focus somewhere else (the name field, the remove dialog).
    const keepMenuFocus = useRef(true);
    const nameId = useId();
    const titleId = useId();
    const hintId = useId();

    useEffect(() => {
        if (editing) field.current?.select();
    }, [editing]);

    const startRename = () => {
        setTyped(s.name);
        setEditing(true);
    };
    /** Enter puts focus back on the name; leaving the field (Tab, a tap elsewhere) leaves it where it went. */
    const commit = (refocus: boolean) => {
        if (typed !== s.name) onEdit();
        b.renameSection(s.key, typed);
        setEditing(false);
        if (refocus) requestAnimationFrame(() => nameButton.current?.focus({ preventScroll: true }));
    };
    const toggle = (id: string) =>
        setOpenIds((was) => {
            const next = new Set(was);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });

    const shown = s.showAll && !all ? s.lines.slice(0, 4) : s.lines;
    const overMessage = s.max >= s.available ? `Only ${plural(s.available, "question", "questions")} — set to ${fmtInt(s.available)}.` : `${fmtInt(maxQuestions)} is the most in one test.`;
    const items: ReactNode[] = shown.map((l) => (
        <LineItem key={l.id} line={l} named={s.lines.length === 1 && l.name === s.name} openIds={openIds} onToggle={toggle} flash={flash} moveWord={editor.move} wide={wide} onOpenDrawer={onOpenDrawer} onPick={onPick} />
    ));
    if (stub) items.splice(Math.min(stub.index, items.length), 0, <li key="stub">{stub.node}</li>);

    return (
        <li data-card={s.key} tabIndex={-1} aria-labelledby={titleId} className={cn("min-w-0 rounded-2xl border border-border/70 bg-card p-3 sm:p-4", FOCUS_RING)}>
            <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                    <p className="pt-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{s.smallLabel}</p>
                    {editing ? (
                        <div className="mt-1 space-y-1" data-keep-visible>
                            <label htmlFor={nameId} className="sr-only">
                                Name of {s.label}
                            </label>
                            <input
                                ref={field}
                                id={nameId}
                                value={typed}
                                maxLength={SECTION_NAME_MAX}
                                autoFocus
                                aria-describedby={hintId}
                                onChange={(e) => setTyped(e.target.value)}
                                onBlur={() => commit(false)}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                        e.preventDefault();
                                        commit(true);
                                    }
                                    if (e.key === "Escape") {
                                        e.preventDefault();
                                        setTyped(s.name);
                                        setEditing(false);
                                        requestAnimationFrame(() => nameButton.current?.focus({ preventScroll: true }));
                                    }
                                }}
                                className="h-11 w-full rounded-xl border border-input bg-background px-3 font-display text-base font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                            />
                            <p id={hintId} className="text-xs text-muted-foreground [text-wrap:pretty]">
                                Up to {SECTION_NAME_MAX} characters. Leave it empty for {s.defaultName}.
                            </p>
                        </div>
                    ) : (
                        <h3 id={titleId} className="m-0">
                            <button
                                ref={nameButton}
                                type="button"
                                aria-label={`${s.label}, ${s.name}. Rename`}
                                onClick={startRename}
                                className="-mx-1 min-h-11 w-[calc(100%+0.5rem)] rounded-lg px-1 text-left font-display text-base font-semibold leading-snug text-foreground [text-wrap:pretty] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                <span className="break-words">{s.name}</span>
                            </button>
                        </h3>
                    )}
                </div>
                <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            data-menu-for={s.key}
                            aria-label={`More for ${s.label}`}
                            className="h-11 w-11 shrink-0 rounded-xl text-muted-foreground hover:bg-transparent hover:text-foreground [@media(hover:hover)]:hover:bg-muted"
                        >
                            <MoreHorizontal aria-hidden="true" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                        align="end"
                        className="min-w-[13rem]"
                        onCloseAutoFocus={(e) => {
                            if (!keepMenuFocus.current) e.preventDefault();
                            keepMenuFocus.current = true;
                        }}
                    >
                        <DropdownMenuItem
                            className="min-h-11"
                            onSelect={() => {
                                keepMenuFocus.current = false;
                                startRename();
                            }}
                        >
                            {editor.menu.rename}
                        </DropdownMenuItem>
                        <DropdownMenuItem className="min-h-11" disabled={!s.canMoveUp} onSelect={() => onMoveSection(s, -1)}>
                            {editor.menu.moveUp}
                        </DropdownMenuItem>
                        <DropdownMenuItem className="min-h-11" disabled={!s.canMoveDown} onSelect={() => onMoveSection(s, 1)}>
                            {editor.menu.moveDown}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            className="min-h-11"
                            disabled={!s.canRemove}
                            onSelect={() => {
                                keepMenuFocus.current = false;
                                onAskRemove(s);
                            }}
                        >
                            {editor.menu.remove}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>

            <ul aria-label={`What is in ${s.label}`} className="mt-1 space-y-1">
                {items}
            </ul>
            {s.showAll && !all && (
                <button type="button" onClick={() => setAll(true)} className={cn(QUIET, "-ml-2")}>
                    {s.showAll}
                    <ChevronDown aria-hidden="true" className="h-4 w-4" />
                </button>
            )}

            <div className="mt-3 space-y-3 border-t border-border/60 pt-3">
                <div>
                    <span aria-hidden="true" className="mb-1 block text-[13px] font-medium text-muted-foreground">
                        Questions
                    </span>
                    <NumberField
                        value={s.count}
                        min={s.min}
                        max={s.max}
                        label={`Questions in ${s.label}, ${s.name}`}
                        overMessage={overMessage}
                        underMessage={s.pins > 0 ? `You chose to always include ${fmtInt(s.pins)}, so at least ${fmtInt(s.pins)}.` : ""}
                        reserveMessage={false}
                        onChange={(v) => {
                            onEdit();
                            return b.setSectionCount(s.key, v);
                        }}
                    />
                    <p className="mt-1 text-[13px] tabular-nums text-muted-foreground">{keepTogether(s.availableLine)}</p>
                    {s.skippedLine && <p className="mt-1 text-[13px] font-medium leading-snug text-[hsl(38_92%_30%)] [text-wrap:pretty]">{s.skippedLine}</p>}
                    {countLine && (
                        <p data-count-line="" className="mt-1 text-[13px] font-medium leading-snug text-[hsl(38_92%_30%)] [text-wrap:pretty]">
                            {countLine}
                        </p>
                    )}
                </div>
                {perSection && (
                    <div>
                        <span aria-hidden="true" className="mb-1 block text-[13px] font-medium text-muted-foreground">
                            Time
                        </span>
                        <NumberField
                            value={s.minutes}
                            min={1}
                            max={Math.max(1, maxMinutes)}
                            unit="min"
                            label={`Minutes for ${s.label}, ${s.name}`}
                            overMessage={`${fmtInt(minutesLimit)} min is the most.`}
                            underMessage=""
                            reserveMessage={false}
                            onChange={(v) => {
                                onEdit();
                                return b.setSectionMinutes(s.key, v);
                            }}
                        />
                        {s.minutesLine && <p className="mt-1 text-[13px] font-medium leading-snug text-[hsl(38_92%_30%)] [text-wrap:pretty]">{s.minutesLine}</p>}
                    </div>
                )}
            </div>
        </li>
    );
}

// ── The editor and the switch above it ──────────────────────────────────────

/**
 * The whole "Split into sections" block of Set up: the switch with its helper
 * line, the note about questions with no topic, and the editor while it is on.
 * The stub of "sections are off" lives here, under the switch, because the
 * editor is gone by then.
 */
export function SectionsBlock() {
    const b = useBuilder();
    const { draft, derived } = b;
    const wide = useWideSurface();
    const switchId = useId();
    const noteId = useId();
    const root = useRef<HTMLDivElement>(null);
    const timingName = useId();

    const [stub, setStub] = useState<Stub | null>(null);
    const stubSeq = useRef(0);
    const [counts, setCounts] = useState<Record<string, string>>({});
    const [flash, setFlash] = useState<string | null>(null);
    const [drawer, setDrawer] = useState<{ line: CtSectionLine; from: HTMLButtonElement } | null>(null);
    const [removeKey, setRemoveKey] = useState<string | null>(null);
    const [adding, setAdding] = useState(false);
    const [focusAsk, setFocusAsk] = useState<{ target: FocusTarget; n: number } | null>(null);
    // What the live region says: emptied, then filled a moment later, so the same sentence twice is said twice.
    const [spoken, setSpoken] = useState("");
    const speakTimer = useRef<number>();
    const speak = useCallback((text: string) => {
        window.clearTimeout(speakTimer.current);
        setSpoken("");
        if (text) speakTimer.current = window.setTimeout(() => setSpoken(text), 60);
    }, []);
    useEffect(() => () => window.clearTimeout(speakTimer.current), []);

    const sections = derived.sections;
    const editor = derived.sectionsEditor;
    const on = !!draft.sections && !!sections && !!editor;

    // ── Focus, after React has drawn the change (and after any surface has let go of it).
    const ask = useCallback((target: FocusTarget) => setFocusAsk((was) => ({ target, n: (was?.n ?? 0) + 1 })), []);
    useEffect(() => {
        if (!focusAsk) return;
        const t = window.setTimeout(() => {
            const box = root.current;
            if (!box) return;
            const q = (sel: string) => box.querySelector<HTMLElement>(sel);
            const esc = (v: string) => (typeof CSS !== "undefined" && CSS.escape ? CSS.escape(v) : v.replace(/"/g, '\\"'));
            const { target } = focusAsk;
            const el =
                (target.line && (q(`[data-move-for="${esc(target.line)}"]`) ?? q(`[data-line-name="${esc(target.line)}"]`))) ||
                (target.el && target.el.isConnected ? target.el : null) ||
                (target.menu && q(`[data-menu-for="${esc(target.menu)}"]`)) ||
                (target.section && q(`[data-card="${esc(target.section)}"]`)) ||
                (target.add && q("[data-add-section]")) ||
                (target.startAgain && (q("[data-start-again]") ?? q("[data-card]"))) ||
                (target.switch && q(`[id="${esc(switchId)}"]`)) ||
                null;
            el?.focus();
        }, 0);
        return () => window.clearTimeout(t);
    }, [focusAsk, switchId]);

    // ── The phone turned (or the window was resized) across 768 px with the Move drawer open: the
    // drawer closes rather than hiding and coming back unasked later, and focus goes to the line's
    // Move (now the other kind of button), never to the page body.
    const drawerNow = useRef(drawer);
    drawerNow.current = drawer;
    const wideSeen = useRef(wide);
    useEffect(() => {
        if (wideSeen.current === wide) return;
        wideSeen.current = wide;
        const open = drawerNow.current;
        if (!open) return;
        setDrawer(null);
        ask({ line: open.line.id });
    }, [wide, ask]);

    // ── The picks changed (a part removed in "Your test", a filter): a stub's
    // Undo would put back sections for picks that are gone, so the provider
    // refuses it. A stub whose Undo does nothing must not stay on screen.
    const picksKey = JSON.stringify([draft.categories, draft.language, draft.nodes, draft.filters]);
    const picksSeen = useRef(picksKey);
    useEffect(() => {
        if (picksSeen.current === picksKey) return;
        picksSeen.current = picksKey;
        setStub(null);
    }, [picksKey]);

    // ── The count lines (4 s) and the tint of a moved line.
    useEffect(() => {
        if (Object.keys(counts).length === 0) return;
        const t = window.setTimeout(() => setCounts({}), COUNT_MS);
        return () => window.clearTimeout(t);
    }, [counts]);
    useEffect(() => {
        if (!flash) return;
        const t = window.setTimeout(() => setFlash(null), FLASH_MS);
        return () => window.clearTimeout(t);
    }, [flash]);

    /** Every sections action ends here: its stub with Undo, its count lines, and focus. */
    const after = (r: CtSectionsActionResult, at: Anchor, back: FocusTarget, next: FocusTarget) => {
        if (!r.ok) return false;
        const shown = r.message && r.undo ? r.message : null;
        if (r.message && r.undo) {
            const undo = r.undo;
            stubSeq.current += 1;
            setStub({ id: stubSeq.current, text: r.message, undo, at: r.off ? { kind: "switch" } : at, back });
        } else {
            setStub(null);
        }
        setCounts(r.counts);
        speak([shown, ...Object.values(r.counts)].filter(Boolean).join(" "));
        ask(r.off ? { switch: true } : next);
        return true;
    };

    const topIndexOf = (s: CtSectionView, id: string) => Math.max(0, s.lines.findIndex((l) => flatLines([l]).some((x) => x.id === id)));

    const move = (line: CtSectionLine, to: string) => {
        const list = sections ?? [];
        const from = list.find((x) => x.key === line.section);
        if (!from) return;
        const r = b.moveLine(line.id, to);
        // The stub (its words and Undo) goes where focus goes: under the moved line in its new section,
        // even when the section it left had nothing left (R10). A line that is not there: under the cards.
        const placed = after(
            r,
            r.focus.section && r.focus.line ? { kind: "after", section: r.focus.section, line: r.focus.line } : { kind: "end" },
            { line: line.id, section: from.key },
            { line: r.focus.line, section: r.focus.section },
        );
        if (placed && !r.off) setFlash(r.focus.line);
    };

    const undoStub = (s: Stub) => {
        s.undo();
        setStub(null);
        // Its sentence is no longer true: the region says nothing more (focus going back is what is read).
        speak("");
        ask(s.back);
    };

    if (!b.tree) return null;

    const offer = derived.offer;
    const removing = removeKey ? (sections ?? []).find((x) => x.key === removeKey) ?? null : null;
    // A minutes field on each card only while a timer for each section is what will be sent.
    const perSection = on && derived.eachTimer;
    const totalMinutes = (sections ?? []).reduce((t, x) => t + x.minutes, 0);

    const stubNode = (s: Stub) => (
        <UndoStub key={s.id} label={s.text} wrap announce={false} ttl={STUB_MS} onUndo={() => undoStub(s)} onExpire={() => setStub((was) => (was?.id === s.id ? null : was))} />
    );

    const cards: ReactNode[] = [];
    if (on && sections && editor) {
        sections.forEach((s, i) => {
            if (stub?.at.kind === "slot" && stub.at.index === i) {
                cards.push(
                    <li key={`stub-${stub.id}`} className="md:col-span-2">
                        {stubNode(stub)}
                    </li>,
                );
            }
            const inside =
                stub?.at.kind === "line" && stub.at.section === s.key
                    ? { node: stubNode(stub), index: stub.at.index }
                    : stub?.at.kind === "after" && stub.at.section === s.key
                      ? { node: stubNode(stub), index: topIndexOf(s, stub.at.line) + 1 }
                      : null;
            cards.push(
                <SectionCard
                    key={s.id}
                    s={s}
                    editor={editor}
                    wide={wide}
                    perSection={perSection}
                    maxQuestions={derived.limits.max_questions}
                    maxMinutes={derived.limits.max_minutes - (totalMinutes - s.minutes)}
                    minutesLimit={derived.limits.max_minutes}
                    countLine={counts[s.key] ?? null}
                    flash={flash}
                    stub={inside}
                    onOpenDrawer={(line, from) => setDrawer({ line, from })}
                    onPick={move}
                    onMoveSection={(x, dir) => {
                        const r = b.moveSection(x.key, dir);
                        after(r, { kind: "end" }, { menu: x.key }, { menu: x.key });
                    }}
                    onAskRemove={(x) => setRemoveKey(x.key)}
                    onEdit={() => setStub(null)}
                />,
            );
        });
        if (stub?.at.kind === "slot" && stub.at.index >= sections.length) {
            cards.push(
                <li key={`stub-${stub.id}`} className="md:col-span-2">
                    {stubNode(stub)}
                </li>,
            );
        }
        // A stub for a card that is no longer here (its place is gone): under the cards.
    }
    const orphan = on && stub && (stub.at.kind === "line" || stub.at.kind === "after") && !(sections ?? []).some((x) => (stub.at.kind === "line" || stub.at.kind === "after") && x.key === stub.at.section);

    return (
        <div ref={root} className="space-y-3">
            {/* The whole row is the switch's label, so the target is the line, not a 44 × 24 pill. */}
            <label
                htmlFor={switchId}
                className={cn(
                    "-mx-2 flex min-h-11 items-start justify-between gap-4 rounded-xl px-2 py-1",
                    offer.enabled || on ? "cursor-pointer [@media(hover:hover)]:hover:bg-muted/50" : "cursor-not-allowed",
                )}
            >
                <span className="min-w-0 space-y-0.5">
                    <span id={`${switchId}-title`} className={cn(HEADING, "block pt-2")}>
                        Split into sections
                    </span>
                    <span id={noteId} className="block text-[13px] leading-snug text-muted-foreground [text-wrap:pretty]">
                        {on ? offer.label ?? editor?.helper : offer.enabled ? SECTION_WORDS.offHelper : offer.reason}
                    </span>
                </span>
                <span className="flex h-11 shrink-0 items-center">
                    <Switch
                        id={switchId}
                        checked={on}
                        disabled={!offer.enabled && !on}
                        aria-labelledby={`${switchId}-title`}
                        aria-describedby={noteId}
                        onCheckedChange={(next) => {
                            setStub(null);
                            setCounts({});
                            b.setSectionsOn(next);
                        }}
                        className="data-[state=checked]:bg-[#6C3EF4]"
                    />
                </span>
            </label>

            {stub?.at.kind === "switch" && stubNode(stub)}
            {on && derived.untaggedNote && <p className="text-[13px] leading-snug text-muted-foreground [text-wrap:pretty]">{derived.untaggedNote}</p>}

            {on && sections && editor && (
                <div className="space-y-4">
                    {draft.time.kind !== "none" && (
                        <fieldset>
                            <legend className={cn(HEADING, "mb-1")}>{editor.timer}</legend>
                            {(
                                [
                                    ["total", editor.timerTotal],
                                    ["sections", editor.timerEach],
                                ] as const
                            ).map(([value, words]) => {
                                const checked = draft.sections?.timing === value;
                                return (
                                    <label
                                        key={value}
                                        className="-mx-2 flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-2 text-sm text-foreground has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring [@media(hover:hover)]:hover:bg-muted/50"
                                    >
                                        <input type="radio" name={timingName} value={value} checked={checked} onChange={() => {
                                                setStub(null);
                                                b.setSectionTiming(value);
                                            }} className="sr-only" />
                                        <ChoiceMark kind="radio" checked={checked} />
                                        <span>{words}</span>
                                    </label>
                                );
                            })}
                            {editor.orderLine && <p className="mt-1 text-[13px] leading-snug text-muted-foreground [text-wrap:pretty]">{editor.orderLine}</p>}
                            {editor.timerNote && <p className="mt-1 text-[13px] leading-snug text-muted-foreground [text-wrap:pretty]">{editor.timerNote}</p>}
                        </fieldset>
                    )}

                    <ol aria-label="Sections" className="grid items-start gap-3 md:grid-cols-2">
                        {cards}
                    </ol>

                    <div className="space-y-1">
                        <Button
                            type="button"
                            variant="outline"
                            data-add-section=""
                            disabled={!editor.canAdd}
                            aria-describedby={editor.addLimit ? `${noteId}-limit` : undefined}
                            onClick={() => setAdding(true)}
                            className={cn("h-12 w-full gap-2 rounded-xl border-border text-sm font-semibold text-foreground", OUTLINE_HOVER)}
                        >
                            <Plus aria-hidden="true" className="h-4 w-4" />
                            {editor.add}
                        </Button>
                        {editor.addLimit && (
                            <p id={`${noteId}-limit`} className="text-[13px] text-muted-foreground">
                                {editor.addLimit}
                            </p>
                        )}
                    </div>

                    {(stub?.at.kind === "end" || orphan) && stub && stubNode(stub)}

                    <p className="text-sm font-medium tabular-nums text-foreground">{keepTogether(editor.total)}</p>
                    {editor.startAgain && (
                        <button
                            type="button"
                            data-start-again=""
                            onClick={() => {
                                const r = b.startSectionsAgain();
                                after(r, { kind: "slot", index: 0 }, { startAgain: true }, { section: sections[0]?.key ?? null });
                            }}
                            className={cn(QUIET, "-ml-2 text-left [text-wrap:pretty]")}
                        >
                            {editor.startAgain}
                        </button>
                    )}

                    <MoveDrawer
                        line={!wide && drawer ? drawer.line : null}
                        onClose={() => {
                            const from = drawer?.from ?? null;
                            setDrawer(null);
                            ask({ line: drawer?.line.id ?? null, el: from });
                        }}
                        onPick={(line, to) => {
                            setDrawer(null);
                            move(line, to);
                        }}
                    />
                    <AddSectionSurface
                        open={adding}
                        wide={wide}
                        sections={sections}
                        words={{ addTitle: editor.addTitle, addButton: editor.addButton, addNeedsTick: editor.addNeedsTick }}
                        onCancel={() => {
                            setAdding(false);
                            ask({ add: true });
                        }}
                        onAdd={(ids) => {
                            const r = b.addSection(ids);
                            if (!r.ok) return;
                            setAdding(false);
                            after(r, { kind: "end" }, { add: true }, { section: r.focus.section });
                        }}
                    />
                    <RemoveSectionDialog
                        section={removing}
                        words={{ removeTo: editor.menu.removeTo, remove: editor.menu.remove }}
                        onCancel={() => {
                            const key = removeKey;
                            setRemoveKey(null);
                            ask({ menu: key });
                        }}
                        onRemove={(key, into) => {
                            const at = sections.findIndex((x) => x.key === key);
                            setRemoveKey(null);
                            const r = b.removeSection(key, into);
                            after(r, { kind: "slot", index: Math.max(0, at) }, { section: key }, { section: r.focus.section });
                        }}
                    />
                </div>
            )}
            {/* The one live region of the sections (H9): on the page before any action, so what it is given
                is read. Last, so the block's spacing is untouched (it is out of the flow anyway). */}
            <p role="status" aria-live="polite" data-sections-said="" className="sr-only">
                {spoken}
            </p>
        </div>
    );
}
