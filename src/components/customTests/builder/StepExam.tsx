/**
 * StepExam — step 1, "Which exam are you preparing for?" (docs/custom-tests-ux.md
 * 3.4, 4.3). Only shown when the bank holds more than one exam.
 *
 *   (SSC 1,132)(Banking 2,140)(Railw… →      groups, scroll sideways
 *   ☑ SSC MTS                       630      whole row ticks
 *   Tick more than one to mix them.
 *   Questions in  (●English)(○Hindi)        only when the ticks share > 1 language
 *
 * A test is one exam group: ticking an exam of another group asks first
 * ("Switch to Banking?") and a yes clears the old group's choices. An exam
 * that shares no language with the ones ticked is refused in place, with the
 * reason, and nothing changes.
 *
 * LanguageControl lives here and is also mounted by StepChoose when this step
 * is skipped (one exam in the bank, more than one language).
 */
import { useId, useState } from "react";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { ExamPickerList, Notice, UndoStub } from "@/components/customTests/kit";
import { useBuilder } from "@/components/customTests/builder/BuilderProvider";
import { findCategory, sharedLanguages } from "@/lib/customTests/tree";
import { languageLabel } from "@/lib/customTests/names";
import type { CtBankGroup } from "@/lib/customTests/types";

export type LanguageControlProps = {
    languages: string[];
    value: string;
    onChange: (code: string) => void;
    className?: string;
};

/** "Questions in (●English)(○Hindi)": radio chips, h-11. */
export const LanguageControl = ({ languages, value, onChange, className }: LanguageControlProps) => {
    const name = useId();
    const labelId = `${name}-label`;
    return (
        <div role="radiogroup" aria-labelledby={labelId} className={cn("flex flex-wrap items-center gap-2", className)}>
            <span id={labelId} className="mr-1 text-sm font-medium text-foreground">
                Questions in
            </span>
            {languages.map((code) => {
                const on = code === value;
                return (
                    <label
                        key={code}
                        className={cn(
                            "inline-flex h-11 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors",
                            "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2",
                            on ? "border-[#6C3EF4] bg-[#6C3EF4]/[0.08] text-[#5B2FE3]" : "border-border bg-card text-foreground hover:border-[#6C3EF4]/40",
                        )}
                    >
                        <input type="radio" name={name} value={code} checked={on} onChange={() => onChange(code)} className="sr-only" />
                        <span aria-hidden="true" className={cn("h-2.5 w-2.5 rounded-full border-2", on ? "border-[#6C3EF4] bg-[#6C3EF4]" : "border-muted-foreground/50")} />
                        {languageLabel(code)}
                    </label>
                );
            })}
        </div>
    );
};

type Conflict = { key: string; group: CtBankGroup };

const StepExam = () => {
    const b = useBuilder();
    const { bank, draft } = b;
    const [refusal, setRefusal] = useState<string | null>(null);
    const [conflict, setConflict] = useState<Conflict | null>(null);
    const [languageStub, setLanguageStub] = useState<{ text: string; label: string } | null>(null);

    const groups = bank?.groups ?? [];
    const languages = sharedLanguages(bank, draft.categories);
    const oldGroup = draft.categories.length ? findCategory(bank, draft.categories[0])?.group.name ?? "" : "";

    const change = (keys: string[]) => {
        // Unticking an exam clears the questions from it you chose to always
        // include; the stub says so, with Undo (the change is labelled with the exams' names).
        const gone = draft.categories.filter((k) => !keys.includes(k)).map((k) => findCategory(bank, k)?.name ?? k).join(", ");
        const r = b.setCategories(keys);
        setRefusal(r.ok ? null : r.message);
        setLanguageStub(r.ok && r.message ? { text: r.message, label: gone } : null);
    };

    const changeLanguage = (code: string) => {
        const r = b.setLanguage(code);
        setLanguageStub(r.message ? { text: r.message, label: languageLabel(code) } : null);
    };

    return (
        <div className="space-y-5">
            <h1 data-step-heading tabIndex={-1} className="font-display text-[22px] font-bold leading-7 text-foreground [text-wrap:balance] focus:outline-none">
                Which exam are you preparing for?
            </h1>

            {/* A list on a phone; from 768 px checkbox cards, 2 then 3 a row (UX 3.4),
                drawn by the kit's own layout option rather than by reaching into its markup. */}
            <ExamPickerList
                groups={groups}
                mode="multi"
                layout="cards"
                selected={draft.categories}
                onChange={change}
                onGroupConflict={(pick) => setConflict(pick)}
            />

            {refusal && <Notice tone="amber" text={refusal} />}

            <p className="text-sm text-muted-foreground [text-wrap:pretty]">Tick more than one to mix them.</p>

            {languages.length > 1 && <LanguageControl languages={languages} value={draft.language} onChange={changeLanguage} />}
            {languageStub && draft.lastChange?.label === languageStub.label && (
                <UndoStub
                    key={languageStub.text}
                    label={languageStub.text}
                    onUndo={() => {
                        b.undo();
                        setLanguageStub(null);
                    }}
                    onExpire={() => setLanguageStub(null)}
                />
            )}

            <AlertDialog open={!!conflict} onOpenChange={(open) => !open && setConflict(null)}>
                <AlertDialogContent className="w-[calc(100%-2rem)] rounded-2xl">
                    <AlertDialogHeader>
                        <AlertDialogTitle>One exam group per test. Switch to {conflict?.group.name}?</AlertDialogTitle>
                        <AlertDialogDescription>Your {oldGroup} choices will be cleared.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel className="h-11 rounded-xl hover:bg-background hover:text-foreground [@media(hover:hover)]:hover:bg-muted">Keep {oldGroup}</AlertDialogCancel>
                        <AlertDialogAction
                            className="h-11 rounded-xl bg-[#6C3EF4] text-white hover:bg-[#5B2FE3]"
                            onClick={() => {
                                if (conflict) b.switchGroup([conflict.key]);
                                setRefusal(null);
                                setConflict(null);
                            }}
                        >
                            Switch
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
};

export default StepExam;
