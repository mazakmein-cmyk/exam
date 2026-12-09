/**
 * SectionRemove — "Remove section" from a card's menu (docs/custom-tests-ux.md
 * 11.4). A section's lines always have to go somewhere (nothing picked is ever
 * left out), so the confirmation says where, as its title:
 *
 *   Remove Section 2? Its 3 topics move to Section 1 · Maths.
 *   (Cancel)  [Remove section]
 *
 * With more than two sections the student chooses where ("Move its topics to"
 * and a radio list of the others, the section above picked to begin with); the
 * title follows the choice, so what the button will do is always written above
 * it. With two there is nothing to choose and no list.
 */
import { useId, useRef, useState } from "react";
import { AlertDialog, AlertDialogContent, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { ChoiceMark, useTapGuard } from "@/components/customTests/kit";
import type { CtSectionView } from "@/lib/customTests/setup";
import { cn } from "@/lib/utils";

type RemoveSectionDialogProps = {
    /** The card being removed; null = closed. */
    section: CtSectionView | null;
    /** "Move its topics to" and "Remove section". */
    words: { removeTo: string; remove: string };
    onCancel: () => void;
    onRemove: (key: string, into: string) => void;
};

export function RemoveSectionDialog({ section, words, onCancel, onRemove }: RemoveSectionDialogProps) {
    // The last section shown, so the dialog keeps its words while it fades out.
    const [shown, setShown] = useState<CtSectionView | null>(section);
    if (section && section !== shown) setShown(section);
    const view = section ?? shown;
    const [into, setInto] = useState<string | null>(section?.removeDefault ?? null);
    const name = useId();
    const cancel = useRef<HTMLButtonElement>(null);
    // The dialog opens centred where a menu item was just tapped: its first 400 ms ignore a pointer on Remove (R3).
    const guard = useTapGuard(section?.key ?? null);

    // Every opening starts from the section above (or below, for the first) —
    // set while rendering, so the dialog never paints once with the last choice.
    const openKey = section?.key ?? null;
    const [wasKey, setWasKey] = useState(openKey);
    if (openKey !== wasKey) {
        setWasKey(openKey);
        if (openKey) setInto(section?.removeDefault ?? null);
    }

    const targets = view?.removeTargets ?? [];
    const chosen = targets.find((t) => t.key === into) ?? targets.find((t) => t.key === view?.removeDefault) ?? targets[0] ?? null;

    return (
        <AlertDialog
            open={!!section}
            onOpenChange={(next) => {
                if (!next) onCancel();
            }}
        >
            <AlertDialogContent
                aria-describedby={undefined}
                className="w-[calc(100vw-2rem)] max-w-md gap-5 rounded-2xl sm:w-full"
                // Focus starts on Cancel, so a keyboard or screen reader is inside the dialog (Cancel is a plain
                // Button, not AlertDialogCancel, so Radix would otherwise focus nothing).
                onOpenAutoFocus={(e) => {
                    e.preventDefault();
                    cancel.current?.focus({ preventScroll: true });
                }}
                // The editor puts focus where the topics went (or back on the card's menu).
                onCloseAutoFocus={(e) => e.preventDefault()}
            >
                <AlertDialogHeader className="text-left">
                    <AlertDialogTitle className="min-w-0 font-display text-lg leading-snug [overflow-wrap:anywhere] [text-wrap:pretty]">{chosen?.question ?? ""}</AlertDialogTitle>
                </AlertDialogHeader>

                {targets.length > 1 && (
                    <fieldset className="space-y-1">
                        <legend className="mb-2 font-display text-sm font-semibold text-foreground">{words.removeTo}</legend>
                        {targets.map((t) => {
                            const on = chosen?.key === t.key;
                            return (
                                <label
                                    key={t.key}
                                    className={cn(
                                        "flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-2 py-2 text-sm leading-snug text-foreground",
                                        "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring [@media(hover:hover)]:hover:bg-muted/60",
                                    )}
                                >
                                    <input type="radio" name={name} className="sr-only" checked={on} onChange={() => setInto(t.key)} />
                                    <ChoiceMark kind="radio" checked={on} />
                                    <span className="min-w-0 [overflow-wrap:anywhere] [text-wrap:pretty]">{t.label}</span>
                                </label>
                            );
                        })}
                    </fieldset>
                )}

                <AlertDialogFooter className="gap-2 sm:gap-0">
                    <Button ref={cancel} type="button" variant="outline" className="h-11 rounded-xl hover:bg-background hover:text-foreground [@media(hover:hover)]:hover:bg-muted" onClick={onCancel}>
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        className="h-11 rounded-xl bg-[#6C3EF4] font-semibold text-white hover:bg-[#5B2FE3]"
                        {...guard}
                        onClick={() => {
                            if (view && chosen) onRemove(view.key, chosen.key);
                        }}
                    >
                        {words.remove}
                    </Button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
