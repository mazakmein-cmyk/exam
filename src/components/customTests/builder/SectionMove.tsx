/**
 * SectionMove — the one verb of the sections editor (docs/custom-tests-ux.md
 * 11.3): a line's Move button and the one small surface it opens, "Move
 * Percentage to", listing every other section by number and name and "A new
 * section". One tap moves the line and closes the surface.
 *
 *   - From 768 px the surface is a Popover beside the button (MoveButton owns
 *     it: the button is its trigger, so Escape and a tap outside give focus
 *     back to the button by themselves).
 *   - Below 768 px it is a bottom Drawer with 52 px rows (MoveDrawer). There is
 *     one for the whole editor, not one per line, so a line that moves away
 *     never takes an open drawer down with it; the editor remembers which
 *     button opened it and gives focus back there on Escape.
 *
 * After a move the surface does not hand focus back to the Move button (that
 * line has gone to another section): the editor puts focus on the moved line
 * in its new place instead.
 *
 * Also here: MoveChoices (the list of buttons both surfaces show).
 */
import { useId, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { DRAWER_STILL, useTapGuard, type TapGuard } from "@/components/customTests/kit";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { NEW_SECTION } from "@/lib/customTests/sections";
import type { CtMoveChoice, CtSectionLine } from "@/lib/customTests/sections";
import { cn } from "@/lib/utils";
import { MOVE_BUTTON } from "./sectionsUi";

/**
 * "Section 2 · English Language and Comprehension" … "+ A new section": a list of buttons.
 * `guard` is the kit's tap guard of the surface that holds them (R3): the drawer rises
 * under the finger that tapped Move, so a double tap's second tap must not choose for it.
 */
export function MoveChoices({ choices, onPick, tall, guard }: { choices: CtMoveChoice[]; onPick: (to: string) => void; tall: boolean; guard?: TapGuard }) {
    return (
        <ul className="space-y-1" {...guard}>
            {choices.map((c) => (
                <li key={c.to}>
                    <button
                        type="button"
                        data-move-to={c.to}
                        onClick={() => onPick(c.to)}
                        className={cn(
                            "flex w-full items-center gap-2 rounded-xl px-3 text-left text-sm font-medium leading-snug text-foreground transition-colors [text-wrap:pretty]",
                            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted",
                            tall ? "min-h-[52px] py-3" : "min-h-11 py-2.5",
                            c.to === NEW_SECTION && "text-[#5B2FE3]",
                        )}
                    >
                        {c.to === NEW_SECTION && <Plus aria-hidden="true" className="h-4 w-4 shrink-0" />}
                        <span className="min-w-0 break-words">{c.label}</span>
                    </button>
                </li>
            ))}
        </ul>
    );
}

type MoveButtonProps = {
    line: CtSectionLine;
    /** "Move". */
    word: string;
    wide: boolean;
    /** Below 768 px: open the editor's one drawer for this line. */
    onOpenDrawer: (line: CtSectionLine, from: HTMLButtonElement) => void;
    /** From 768 px: the popover's choice. */
    onPick: (line: CtSectionLine, to: string) => void;
};

export function MoveButton({ line, word, wide, onOpenDrawer, onPick }: MoveButtonProps) {
    const [open, setOpen] = useState(false);
    const picked = useRef(false);
    const titleId = useId();
    const label = `${word} ${line.name}`;

    if (!wide) {
        return (
            <button type="button" data-move-for={line.id} aria-label={label} aria-haspopup="dialog" onClick={(e) => onOpenDrawer(line, e.currentTarget)} className={MOVE_BUTTON}>
                {word}
            </button>
        );
    }

    return (
        <Popover
            open={open}
            onOpenChange={(next) => {
                if (next) picked.current = false;
                setOpen(next);
            }}
        >
            <PopoverTrigger asChild>
                <button type="button" data-move-for={line.id} aria-label={label} className={MOVE_BUTTON}>
                    {word}
                </button>
            </PopoverTrigger>
            <PopoverContent
                align="end"
                side="bottom"
                collisionPadding={16}
                aria-labelledby={titleId}
                className="w-80 max-w-[calc(100vw-2rem)] rounded-2xl p-2"
                // After a move the line is somewhere else: the editor focuses it there.
                onCloseAutoFocus={(e) => {
                    if (picked.current) e.preventDefault();
                }}
            >
                <p id={titleId} className="break-words px-3 pb-1 pt-2 font-display text-sm font-semibold text-foreground [text-wrap:pretty]">
                    {line.moveTitle}
                </p>
                <MoveChoices
                    choices={line.moveTo}
                    tall={false}
                    onPick={(to) => {
                        picked.current = true;
                        setOpen(false);
                        onPick(line, to);
                    }}
                />
            </PopoverContent>
        </Popover>
    );
}

type MoveDrawerProps = {
    /** The line whose Move was tapped; null = closed. */
    line: CtSectionLine | null;
    onClose: (picked: boolean) => void;
    onPick: (line: CtSectionLine, to: string) => void;
};

/** Below 768 px: "Move Percentage to" as a bottom drawer, one for the whole editor. */
export function MoveDrawer({ line, onClose, onPick }: MoveDrawerProps) {
    // Re-armed each time the drawer opens (for a line): its first 400 ms ignore a pointer (R3).
    const guard = useTapGuard(line?.id ?? null);
    // The last line shown, so the drawer keeps its words while it slides away.
    const [shown, setShown] = useState<CtSectionLine | null>(line);
    if (line && line !== shown) setShown(line);
    const picked = useRef(false);
    const list = useRef<HTMLDivElement>(null);
    const view = line ?? shown;

    return (
        <Drawer
            open={!!line}
            onOpenChange={(next) => {
                if (!next) onClose(picked.current);
            }}
            shouldScaleBackground={false}
        >
            <DrawerContent
                // Never taller than the screen: with large text and many sections the choices scroll (H15).
                className={cn("flex max-h-[85dvh] flex-col bg-card pb-[max(1rem,env(safe-area-inset-bottom))]", DRAWER_STILL)}
                // Focus on the first choice, so a keyboard user is one Enter from moving the line.
                onOpenAutoFocus={(e) => {
                    picked.current = false;
                    e.preventDefault();
                    list.current?.querySelector<HTMLButtonElement>("[data-move-to]")?.focus();
                }}
                // Focus goes back by the editor's hand: to the Move button, or after a move to the moved line.
                onCloseAutoFocus={(e) => e.preventDefault()}
            >
                {/* The title and a visible Close stay put (UX 8); the choices under them scroll. */}
                <div className="mx-auto flex w-full max-w-lg shrink-0 items-start gap-1 px-4 pt-2">
                    <DrawerTitle className="min-w-0 flex-1 break-words pb-2 pl-3 pt-2.5 font-display text-base font-semibold leading-snug text-foreground [text-wrap:pretty]">
                        {view?.moveTitle ?? ""}
                    </DrawerTitle>
                    <button
                        type="button"
                        aria-label="Close"
                        onClick={() => onClose(false)}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted [@media(hover:hover)]:hover:text-foreground"
                    >
                        <X aria-hidden="true" className="h-5 w-5" />
                    </button>
                </div>
                <DrawerDescription className="sr-only">Tap a section to move it there.</DrawerDescription>
                <div ref={list} className="mx-auto min-h-0 w-full max-w-lg overflow-y-auto overscroll-contain px-4">
                    {view && (
                        <MoveChoices
                            choices={view.moveTo}
                            tall
                            guard={guard}
                            onPick={(to) => {
                                picked.current = true;
                                onPick(view, to);
                            }}
                        />
                    )}
                </div>
            </DrawerContent>
        </Drawer>
    );
}
