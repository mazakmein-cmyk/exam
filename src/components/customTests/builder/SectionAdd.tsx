/**
 * SectionAdd — "Add a section" opens this one surface (docs/custom-tests-ux.md
 * 11.4): "New section — what goes in it?", every line of the test under the
 * section it is in now, each with a plain on/off tick box. The only tick boxes
 * of the sections editor are here.
 *
 *   - A subject or chapter opens to its parts with "Show 3 topics", as on the
 *     cards. Ticking a line ticks its parts with it; unticking a part unticks
 *     the line above it (it is no longer whole) — so what is ticked always
 *     reads the way it will be moved, and there is no third, part-ticked state.
 *   - A part of a parent whose no-topic questions move with it has no tick box
 *     of its own (amendment 15); the parent's does, and the note says why.
 *   - "Add section" is disabled, with "Tick at least one thing", until
 *     something is ticked. The new section goes last.
 *
 * A bottom Drawer below 768 px, a Dialog from 768. Focus afterwards is the
 * editor's: the new card, or back on "Add a section".
 */
import { useId, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Dialog, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";
import { ChoiceMark, CtDialogContent, DRAWER_STILL } from "@/components/customTests/kit";
import type { CtSectionLine } from "@/lib/customTests/sections";
import type { CtSectionView } from "@/lib/customTests/setup";
import { cn } from "@/lib/utils";
import { lineCount, partsToggle } from "./sectionsUi";

type AddWords = { addTitle: string; addButton: string; addNeedsTick: string };

type AddSectionSurfaceProps = {
    open: boolean;
    wide: boolean;
    sections: CtSectionView[];
    words: AddWords;
    onCancel: () => void;
    onAdd: (lineIds: string[]) => void;
};

/** Parent and children of every line id, for ticking a line with its parts. */
function family(sections: CtSectionView[]) {
    const parent = new Map<string, string>();
    const kids = new Map<string, string[]>();
    const walk = (lines: CtSectionLine[], up: string | null) => {
        for (const l of lines) {
            if (up) parent.set(l.id, up);
            kids.set(
                l.id,
                l.parts.map((p) => p.id),
            );
            walk(l.parts, l.id);
        }
    };
    for (const s of sections) walk(s.lines, null);
    return { parent, kids };
}

const TOGGLE =
    "-ml-2 inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-[13px] font-semibold text-[#5B2FE3] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted";

function TickLine({
    line,
    ticked,
    onToggle,
    openIds,
    onOpen,
}: {
    line: CtSectionLine;
    ticked: ReadonlySet<string>;
    onToggle: (id: string) => void;
    openIds: ReadonlySet<string>;
    onOpen: (id: string) => void;
}) {
    const on = ticked.has(line.id);
    const open = openIds.has(line.id);
    const partsId = useId();
    return (
        <li>
            {line.canMove ? (
                <label
                    className={cn(
                        "flex min-h-11 cursor-pointer items-start gap-3 rounded-xl px-2 py-2.5 text-sm leading-snug",
                        "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring [@media(hover:hover)]:hover:bg-muted/60",
                    )}
                >
                    <input type="checkbox" className="sr-only" checked={on} onChange={() => onToggle(line.id)} data-tick-for={line.id} />
                    <ChoiceMark kind="check" checked={on} className="mt-px" />
                    <span className="min-w-0 flex-1">
                        <span className="block break-words font-medium text-foreground [text-wrap:pretty]">{line.name}</span>
                        <span className="block text-[13px] tabular-nums text-muted-foreground">{lineCount(line)}</span>
                    </span>
                </label>
            ) : (
                <div className="flex min-h-11 items-start gap-3 px-2 py-2.5 text-sm leading-snug">
                    <span aria-hidden="true" className="h-5 w-5 shrink-0" />
                    <span className="min-w-0 flex-1">
                        <span className="block break-words text-foreground [text-wrap:pretty]">{line.name}</span>
                        <span className="block text-[13px] tabular-nums text-muted-foreground">{lineCount(line)}</span>
                    </span>
                </div>
            )}
            {line.canOpen && (
                <div className="pl-10">
                    <button type="button" aria-expanded={open} aria-controls={partsId} onClick={() => onOpen(line.id)} className={TOGGLE}>
                        {partsToggle(line, open)}
                        <ChevronDown aria-hidden="true" className={cn("h-4 w-4 transition-transform motion-reduce:transition-none", open && "rotate-180")} />
                    </button>
                </div>
            )}
            {line.canOpen && open && (
                <div id={partsId} className="ml-4 border-l border-border/70 pl-2">
                    {line.hiddenNote && <p className="px-2 pb-1 pt-1 text-[13px] leading-snug text-muted-foreground [text-wrap:pretty]">{line.hiddenNote}</p>}
                    <ul>
                        {line.parts.map((p) => (
                            <TickLine key={p.id} line={p} ticked={ticked} onToggle={onToggle} openIds={openIds} onOpen={onOpen} />
                        ))}
                    </ul>
                </div>
            )}
        </li>
    );
}

function AddBody({ sections, words, onAdd }: { sections: CtSectionView[]; words: AddWords; onAdd: (lineIds: string[]) => void }) {
    const [ticked, setTicked] = useState<Set<string>>(() => new Set());
    const [openIds, setOpenIds] = useState<Set<string>>(() => new Set());
    const { parent, kids } = useMemo(() => family(sections), [sections]);

    const toggle = (id: string) =>
        setTicked((was) => {
            const next = new Set(was);
            const turnOn = !was.has(id);
            const down = (x: string) => {
                for (const k of kids.get(x) ?? []) {
                    if (turnOn) next.add(k);
                    else next.delete(k);
                    down(k);
                }
            };
            if (turnOn) next.add(id);
            else next.delete(id);
            down(id);
            // Up: a line is ticked exactly when all of its parts are.
            let up = parent.get(id);
            while (up) {
                const all = (kids.get(up) ?? []).every((k) => next.has(k));
                if (all) next.add(up);
                else next.delete(up);
                up = parent.get(up);
            }
            return next;
        });

    const onOpen = (id: string) =>
        setOpenIds((was) => {
            const next = new Set(was);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });

    const none = ticked.size === 0;
    const hintId = useId();

    return (
        <>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 pb-2">
                {sections.map((s) => (
                    <section key={s.id} aria-label={`${s.label} · ${s.name}`}>
                        <h3 className="break-words px-2 pb-1 text-[13px] font-semibold text-muted-foreground [text-wrap:pretty]">
                            {s.label} · {s.name}
                        </h3>
                        <ul>
                            {s.lines.map((l) => (
                                <TickLine key={l.id} line={l} ticked={ticked} onToggle={toggle} openIds={openIds} onOpen={onOpen} />
                            ))}
                        </ul>
                    </section>
                ))}
            </div>
            <div className="space-y-2 border-t border-border/60 px-4 pt-3">
                {none && (
                    <p id={hintId} className="text-[13px] text-muted-foreground">
                        {words.addNeedsTick}
                    </p>
                )}
                <Button
                    type="button"
                    disabled={none}
                    aria-describedby={none ? hintId : undefined}
                    onClick={() => onAdd([...ticked])}
                    className="h-12 w-full rounded-xl bg-[#6C3EF4] font-semibold text-white hover:bg-[#5B2FE3] disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100"
                >
                    {words.addButton}
                </Button>
            </div>
        </>
    );
}

export function AddSectionSurface({ open, wide, sections, words, onCancel, onAdd }: AddSectionSurfaceProps) {
    // Every opening starts with nothing ticked; the body stays drawn while the surface slides away.
    const [round, setRound] = useState(0);
    const [was, setWas] = useState(open);
    if (open !== was) {
        setWas(open);
        if (open) setRound((r) => r + 1);
    }
    const description = "Tick what moves into the new section. It goes last.";
    if (wide) {
        return (
            <Dialog
                open={open}
                onOpenChange={(next) => {
                    if (!next) onCancel();
                }}
            >
                <CtDialogContent
                    className="flex max-h-[calc(100dvh-4rem)] w-[calc(100vw-2rem)] max-w-lg flex-col gap-0 rounded-2xl bg-card px-0 pb-5 pt-0"
                    onCloseAutoFocus={(e) => e.preventDefault()}
                >
                    <div className="px-6 pb-3 pt-6 pr-14">
                        <DialogTitle className="font-display text-lg font-bold leading-snug text-foreground [text-wrap:pretty]">{words.addTitle}</DialogTitle>
                        <DialogDescription className="sr-only">{description}</DialogDescription>
                    </div>
                    <AddBody key={round} sections={sections} words={words} onAdd={onAdd} />
                </CtDialogContent>
            </Dialog>
        );
    }
    return (
        <Drawer
            open={open}
            onOpenChange={(next) => {
                if (!next) onCancel();
            }}
            shouldScaleBackground={false}
            // Without it vaul leaves focus on the page behind the overlay (UX 8, H7): focus starts on the first tick box.
            autoFocus
        >
            <DrawerContent className={cn("flex max-h-[88vh] flex-col bg-card pb-[max(1rem,env(safe-area-inset-bottom))]", DRAWER_STILL)} onCloseAutoFocus={(e) => e.preventDefault()}>
                <div className="px-6 pb-3 pt-3">
                    <DrawerTitle className="font-display text-lg font-bold leading-snug text-foreground [text-wrap:pretty]">{words.addTitle}</DrawerTitle>
                    <DrawerDescription className="sr-only">{description}</DrawerDescription>
                </div>
                <AddBody key={round} sections={sections} words={words} onAdd={onAdd} />
            </DrawerContent>
        </Drawer>
    );
}
