/**
 * ChangeRunDialog — "Change mode or time" on the test page (UX 3.10): Set
 * up's Mode cards and Time control in a dialog, (Cancel) [Save], saved with
 * custom_test_update. The questions never change here.
 *
 * A test of two or more sections may also run a clock per section ("Timer:
 * One for each section", section 12's words for what was "Section timing:
 * Each section"), each section's minutes set on its own row; a test of one section
 * has only the one clock, so the choice is not offered.
 *
 * A sitting already begun keeps the time it started with (the server's rule);
 * the change applies from the next one.
 */
import { useId, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
// By file: the 44 px close the shadcn one lacks.
import CtDialogContent from "@/components/customTests/kit/CtDialogContent";
// By file, not through the kit's index, which would bring the question renderer and KaTeX to the test page.
import ModeCards from "@/components/customTests/kit/ModeCards";
import NumberField from "@/components/customTests/kit/NumberField";
import TimeControl from "@/components/customTests/kit/TimeControl";
import { useCtUpdate } from "@/hooks/use-custom-tests";
import { isCtApiError, isRefused } from "@/lib/customTests/api";
import { fmtInt } from "@/lib/customTests/format";
import { shortName } from "@/lib/customTests/names";
import type { CtLimits, CtMode, CtTestDetail } from "@/lib/customTests/types";
import { cn } from "@/lib/utils";
import { initialRunTime, timingPatch, type CtRunTime, NETWORK, PAUSED_LINE, UNEXPECTED } from "./testModel";
import { OUTLINE_HOVER } from "@/components/customTests/kit/targets";

export type ChangeRunDialogProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    test: CtTestDetail;
    /** Questions the next sitting will ask: what the suggestion is for. */
    available: number;
    /** Suggested minutes for `count` questions at the exam's pace. */
    suggest: (count: number) => number;
    paceText: string;
    limits: CtLimits;
};

type Form = { mode: CtMode; time: CtRunTime; perSection: boolean; sectionMinutes: number[] };

const SEGMENT =
    "h-auto min-h-11 flex-1 rounded-lg px-3 py-2 text-sm font-semibold leading-tight [text-wrap:balance] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none";

const ChangeRunDialog = ({ open, onOpenChange, test, available, suggest, paceText, limits }: ChangeRunDialogProps) => {
    const update = useCtUpdate();
    const timingLabel = useId();
    const suggested = suggest(available);
    const several = test.sections.length >= 2;

    const fresh = (): Form => {
        const start = initialRunTime(test, suggested, limits.max_minutes);
        return { mode: test.mode, ...start };
    };
    const [form, setForm] = useState<Form>(fresh);
    const [error, setError] = useState<string | null>(null);

    // Each opening starts from the test as saved, set while rendering so the
    // dialog never paints a stale choice first.
    const [wasOpen, setWasOpen] = useState(open);
    if (open !== wasOpen) {
        setWasOpen(open);
        if (open) {
            setForm(fresh());
            setError(null);
        }
    }

    const busy = update.isPending;
    const sectionTotal = form.sectionMinutes.reduce((t, m) => t + m, 0);
    const perSection = several && form.perSection;

    const setSectionMinutes = (i: number, minutes: number) =>
        setForm((f) => ({ ...f, sectionMinutes: f.sectionMinutes.map((m, j) => (j === i ? minutes : m)) }));

    const choosePerSection = (on: boolean): void =>
        setForm((f) => {
            if (!on) return { ...f, perSection: false };
            // Sections that never had a clock of their own start at their
            // suggestion, scaled down together when they would pass the most
            // a test may run (the builder's rule, UX 4.7).
            let minutes = f.sectionMinutes;
            if (test.timing !== "sections") {
                minutes = test.sections.map((s, i) => suggest(test.available_by_section[i] ?? s.count));
                const total = minutes.reduce((t, m) => t + m, 0);
                if (total > limits.max_minutes) minutes = minutes.map((m) => Math.max(1, Math.floor((m * limits.max_minutes) / total)));
            }
            return { ...f, perSection: true, sectionMinutes: minutes, time: f.time.kind === "none" ? f.time : { kind: "suggested", minutes: suggested } };
        });

    const save = async () => {
        if (busy) return;
        setError(null);
        const timing = timingPatch(form.time, suggested, perSection, form.sectionMinutes);
        try {
            const result = await update.mutateAsync({ testId: test.id, patch: { mode: form.mode, timing } });
            if (isRefused(result)) {
                setError(result.reason === "not_enabled" ? PAUSED_LINE : UNEXPECTED);
                return;
            }
            onOpenChange(false);
        } catch (e) {
            setError(isCtApiError(e) && e.kind === "network" ? NETWORK : UNEXPECTED);
        }
    };

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (!next && busy) return;
                onOpenChange(next);
            }}
        >
            <CtDialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-lg gap-5 overflow-y-auto rounded-2xl">
                <DialogHeader className="text-left">
                    <DialogTitle className="font-display text-lg">Change mode or time</DialogTitle>
                    <DialogDescription className="sr-only">Choose how this test runs the next time you take it.</DialogDescription>
                </DialogHeader>

                <ModeCards value={form.mode} onChange={(mode) => setForm((f) => ({ ...f, mode }))} disabled={busy} />

                {several && (
                    <div className="space-y-2">
                        <p id={timingLabel} className="text-sm font-semibold text-foreground">
                            Timer
                        </p>
                        <div role="radiogroup" aria-labelledby={timingLabel} className="flex gap-1 rounded-xl bg-muted p-1">
                            {[
                                { on: false, label: "One for the whole test" },
                                { on: true, label: "One for each section" },
                            ].map((option) => {
                                const checked = form.perSection === option.on;
                                return (
                                    <button
                                        key={option.label}
                                        type="button"
                                        role="radio"
                                        aria-checked={checked}
                                        disabled={busy}
                                        onClick={() => choosePerSection(option.on)}
                                        className={cn(SEGMENT, checked ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
                                    >
                                        {option.label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}

                <TimeControl
                    value={form.time}
                    onChange={(time) => setForm((f) => ({ ...f, time }))}
                    n={available}
                    suggestedMinutes={suggested}
                    paceText={paceText}
                    maxMinutes={limits.max_minutes}
                    sectionTotalMinutes={perSection ? sectionTotal : null}
                    disabled={busy}
                />

                {perSection && form.time.kind !== "none" && (
                    <ul aria-label="Minutes for each section" className="divide-y divide-border/60 rounded-xl border border-border/60">
                        {test.sections.map((section, i) => {
                            const others = sectionTotal - form.sectionMinutes[i];
                            return (
                                <li key={`${section.name}-${i}`} className="space-y-2 px-3 py-3">
                                    <p className="text-sm font-medium leading-snug text-foreground">
                                        <span className="font-semibold tabular-nums text-muted-foreground">{i + 1}</span> {section.name}
                                        <span className="whitespace-nowrap text-muted-foreground"> · {fmtInt(section.count)} Q</span>
                                    </p>
                                    <NumberField
                                        value={form.sectionMinutes[i]}
                                        min={1}
                                        max={Math.max(1, limits.max_minutes - others)}
                                        unit="min"
                                        label={`Minutes for ${shortName(section.name)}`}
                                        overMessage={`${fmtInt(limits.max_minutes)} min is the most.`}
                                        disabled={busy}
                                        onChange={(m) => setSectionMinutes(i, m)}
                                    />
                                </li>
                            );
                        })}
                    </ul>
                )}

                {error && (
                    <p role="alert" className="text-sm font-medium text-[hsl(0_72%_38%)]">
                        {error}
                    </p>
                )}

                <DialogFooter className="gap-2 sm:gap-0">
                    <Button type="button" variant="outline" className={cn("h-11 rounded-xl", OUTLINE_HOVER)} onClick={() => onOpenChange(false)} disabled={busy}>
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        onClick={save}
                        aria-disabled={busy || undefined}
                        className="h-11 min-w-[7rem] rounded-xl bg-[#6C3EF4] font-semibold text-white hover:bg-[#5B2FE3]"
                    >
                        {busy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" />}
                        Save
                    </Button>
                </DialogFooter>
            </CtDialogContent>
        </Dialog>
    );
};

export default ChangeRunDialog;
