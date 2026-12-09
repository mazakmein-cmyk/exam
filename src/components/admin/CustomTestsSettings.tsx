/**
 * CustomTestsSettings — the admin Settings card for custom tests, the tests
 * students build from the question bank (docs/custom-tests.md).
 *
 *   Custom tests    the switch. Off, every /custom-tests page says "paused";
 *                   nothing is deleted.
 *   Sharing links   off hides Share and stops links from opening.
 *   Four limits     questions and minutes per test, new tests per student
 *                   per day, saved tests per student.
 *   Usage           one line from admin_custom_test_stats.
 *
 * One Save for the whole form, enabled only once something differs from what
 * the database holds, and sending only what changed (the setter merges, so a
 * second admin's change to another field is not overwritten). The database
 * validates: a bad value comes back as its own sentence and is shown as it
 * is, with the admin's typing kept.
 *
 * Loads by itself (src/lib/customTests/admin.ts). On a database without
 * 20261204000000_custom_tests.sql the card is one calm line naming the file,
 * like the Exam groups card; a read that failed says only that, and offers
 * Try again.
 */
import { useCallback, useContext, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertCircle, DatabaseZap, ListChecks, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
    CT_LIMIT_KEYS,
    CT_LIMIT_RANGES,
    CUSTOM_TESTS_MIGRATION,
    formatCustomTestsUsage,
    loadCustomTestsAdmin,
    saveCustomTestsSettings,
    type CtAdminLoadResult,
    type CtAdminValues,
    type CtLimitKey,
} from "@/lib/customTests/admin";

const CARD = "min-w-0 rounded-2xl border border-border/70 bg-card shadow-xs";

const LIMIT_LABELS: Record<CtLimitKey, { label: string; unit: string; note?: string }> = {
    max_questions: { label: "Questions per test", unit: "questions" },
    max_minutes: { label: "Minutes per test", unit: "minutes" },
    max_tests_per_day: { label: "New tests per student per day", unit: "tests", note: "Counts again from midnight, India time." },
    max_saved: { label: "Saved tests per student", unit: "tests" },
};

/** What the form holds: the switches as they are, the limits as typed. */
type Draft = { enabled: boolean; sharing: boolean } & Record<CtLimitKey, string>;

const draftFrom = (v: CtAdminValues): Draft => ({
    enabled: v.enabled,
    sharing: v.sharing,
    max_questions: String(v.max_questions),
    max_minutes: String(v.max_minutes),
    max_tests_per_day: String(v.max_tests_per_day),
    max_saved: String(v.max_saved),
});

/**
 * Only what changed. A typed number goes as a number; anything else goes as
 * typed, so the database's own sentence says what is wrong with it rather
 * than the card guessing.
 */
const patchFrom = (draft: Draft, saved: CtAdminValues, everything = false): Record<string, unknown> => {
    const patch: Record<string, unknown> = {};
    if (everything || draft.enabled !== saved.enabled) patch.enabled = draft.enabled;
    if (everything || draft.sharing !== saved.sharing) patch.sharing = draft.sharing;
    for (const key of CT_LIMIT_KEYS) {
        const typed = draft[key].trim();
        if (!everything && typed === String(saved[key])) continue;
        const n = Number(typed);
        patch[key] = typed !== "" && Number.isFinite(n) ? n : typed;
    }
    return patch;
};

const PanelHeader = ({ status }: { status?: "on" | "off" | null }) => (
    <header className="flex items-start gap-3 border-b border-border/60 p-4 sm:p-5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <ListChecks className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-foreground">Custom tests</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
                Tests students build from every published paper. No ranks, no marks.
            </p>
        </div>
        {/* On is what the first switch already says; only a paused feature earns a word up here. */}
        {status === "off" && (
            <span className="shrink-0 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
                Paused
            </span>
        )}
    </header>
);

/** A switch whose whole row is the target: the label toggles it too. */
const SwitchRow = ({ id, label, line, checked, onChange, disabled }: {
    id: string;
    label: string;
    line: string;
    checked: boolean;
    onChange: (next: boolean) => void;
    disabled?: boolean;
}) => (
    <div className="flex min-h-11 items-start justify-between gap-4">
        <div className="min-w-0">
            <Label htmlFor={id} className="cursor-pointer text-sm font-medium text-foreground">
                {label}
            </Label>
            <p id={`${id}-line`} className="mt-0.5 text-sm text-muted-foreground">
                {line}
            </p>
        </div>
        {/* The 24 px switch sits in a 44 px box that is its label, so a thumb anywhere in it toggles it. */}
        <label htmlFor={id} className="flex h-11 w-12 shrink-0 cursor-pointer items-center justify-end">
            <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} aria-describedby={`${id}-line`} />
        </label>
    </div>
);

export default function CustomTestsSettings() {
    // Read softly, not with useQueryClient (which throws without a provider):
    // the card needs a client only to refresh the custom-test screens' cached
    // gate after a save, and the console must not break where there is none.
    const queryClient = useContext(QueryClientContext) ?? null;
    const uid = useId();
    const [load, setLoad] = useState<CtAdminLoadResult | null>(null);
    const [loading, setLoading] = useState(true);
    const [saved, setSaved] = useState<CtAdminValues | null>(null);
    const [draft, setDraft] = useState<Draft | null>(null);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);
    const alive = useRef(true);

    const fetchCard = useCallback(async () => {
        setLoading(true);
        const result = await loadCustomTestsAdmin();
        if (!alive.current) return;
        setLoad(result);
        if (result.ok) {
            setSaved(result.values);
            setDraft(draftFrom(result.values));
            setSaveError(null);
        }
        setLoading(false);
    }, []);

    useEffect(() => {
        alive.current = true;
        fetchCard();
        return () => {
            alive.current = false;
        };
    }, [fetchCard]);

    // With the row gone every value is sent, so the row comes back whole.
    const rowMissing = !!load?.ok && !!load.rowMissing;
    const patch = saved && draft ? patchFrom(draft, saved, rowMissing) : {};
    const dirty = Object.keys(patch).length > 0;

    const edit = (next: Partial<Draft>) => {
        setDraft((d) => (d ? { ...d, ...next } : d));
        setSaveError(null);
    };

    const handleSave = async (e?: FormEvent) => {
        e?.preventDefault();
        if (!dirty || saving) return;
        setSaving(true);
        setSaveError(null);
        try {
            const result = await saveCustomTestsSettings(patch, queryClient);
            if (!alive.current) return;
            if (!result.ok) {
                // Kept on the card, beside Save, until the next edit: the admin
                // fixes the field while reading why.
                setSaveError(result.message || "Failed to save the custom test settings");
                return;
            }
            setSaved(result.values);
            setDraft(draftFrom(result.values));
            if (rowMissing) setLoad((l) => (l ? { ...l, rowMissing: false } : l));
            toast.success(
                result.values.enabled === saved?.enabled
                    ? "Custom test settings saved"
                    : result.values.enabled
                        ? "Custom tests are on"
                        : "Custom tests are paused",
            );
        } finally {
            if (alive.current) setSaving(false);
        }
    };

    if (loading && !load) {
        return (
            <section className={CARD} aria-busy="true" aria-label="Custom tests">
                <PanelHeader />
                <div className="space-y-4 p-4 sm:p-5">
                    <Skeleton className="h-11 w-full rounded-xl" />
                    <Skeleton className="h-11 w-full rounded-xl" />
                    <div className="grid gap-4 sm:grid-cols-2">
                        {CT_LIMIT_KEYS.map((key) => <Skeleton key={key} className="h-[68px] w-full rounded-lg" />)}
                    </div>
                    <Skeleton className="h-4 w-3/4 rounded" />
                </div>
            </section>
        );
    }

    if (!load?.ok) {
        const missing = load?.reason === "missing-migration";
        return (
            <section className={CARD} aria-label="Custom tests">
                <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                    <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-300">
                        {missing ? <DatabaseZap className="h-5 w-5" /> : <AlertCircle className="h-5 w-5" />}
                    </span>
                    <p className="font-medium text-foreground [overflow-wrap:anywhere]">
                        {missing ? (
                            <>Custom tests need <code className="rounded bg-muted px-1 py-0.5 text-xs text-foreground">{CUSTOM_TESTS_MIGRATION}</code></>
                        ) : (
                            "Custom tests could not be loaded"
                        )}
                    </p>
                    <p className="mt-1 max-w-md text-sm text-muted-foreground [overflow-wrap:anywhere]">
                        {missing
                            ? "Until it is pasted students see no Custom tab and no custom-test page."
                            : load?.message}
                    </p>
                    {!missing && (
                        <Button variant="outline" onClick={fetchCard} disabled={loading} className="mt-4 h-10 gap-2">
                            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin motion-reduce:animate-none")} />
                            Try again
                        </Button>
                    )}
                </div>
            </section>
        );
    }

    return (
        <section className={CARD} aria-label="Custom tests">
            {/* Without its row students see nothing at all: no On to claim. */}
            <PanelHeader status={rowMissing ? null : saved?.enabled ? "on" : "off"} />
            <form className="space-y-5 p-4 sm:p-5" onSubmit={handleSave} noValidate>
                {rowMissing && (
                    <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-200 [overflow-wrap:anywhere]">
                        The <code className="rounded bg-muted px-1 text-xs text-foreground">custom_tests</code> row is missing from app_settings, so
                        students see no Custom tab. Save puts it back with the values below.
                    </p>
                )}
                <div className="space-y-3">
                    <SwitchRow
                        id={`${uid}-enabled`}
                        label="Students can build tests"
                        // Said as what Off does, like the line under Sharing: read
                        // beside a switch that is on, "Students see 'paused'" told
                        // the admin the feature was paused when it was not.
                        line="Off: students see 'Custom tests are paused'. Saved tests and results are kept."
                        checked={draft.enabled}
                        onChange={(enabled) => edit({ enabled })}
                        disabled={saving}
                    />
                    <SwitchRow
                        id={`${uid}-sharing`}
                        label="Sharing links"
                        line="Off hides Share and stops links from opening. They work again when it is back on."
                        checked={draft.sharing}
                        onChange={(sharing) => edit({ sharing })}
                        disabled={saving}
                    />
                </div>

                <div className="grid gap-4 border-t border-border/60 pt-4 sm:grid-cols-2">
                    {CT_LIMIT_KEYS.map((key) => {
                        const { min, max } = CT_LIMIT_RANGES[key];
                        const { label, unit, note } = LIMIT_LABELS[key];
                        const id = `${uid}-${key}`;
                        return (
                            <div key={key} className="min-w-0">
                                <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">
                                    {label}
                                </Label>
                                <Input
                                    id={id}
                                    name={key}
                                    type="number"
                                    inputMode="numeric"
                                    min={min}
                                    max={max}
                                    step={1}
                                    value={draft[key]}
                                    onChange={(e) => edit({ [key]: e.target.value } as Partial<Draft>)}
                                    disabled={saving}
                                    aria-describedby={`${id}-range`}
                                    className="mt-1.5 h-11 w-full bg-background tabular-nums"
                                />
                                <p id={`${id}-range`} className="mt-1 text-xs text-muted-foreground tabular-nums">
                                    {min}–{max} {unit}.{note ? ` ${note}` : ""}
                                </p>
                            </div>
                        );
                    })}
                </div>

                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <p role="alert" className="min-h-[20px] text-sm text-red-600 dark:text-red-400 [overflow-wrap:anywhere]">
                        {saveError && (
                            <span className="inline-flex items-start gap-1.5">
                                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                                <span>{saveError}</span>
                            </span>
                        )}
                    </p>
                    <div className="flex shrink-0 items-center gap-2 sm:justify-end">
                        {dirty && !rowMissing && (
                            <Button
                                type="button"
                                variant="ghost"
                                onClick={() => { setDraft(draftFrom(saved)); setSaveError(null); }}
                                disabled={saving}
                                className="h-11 flex-1 sm:flex-none"
                            >
                                Discard
                            </Button>
                        )}
                        <Button type="submit" disabled={!dirty || saving} className="h-11 flex-1 gap-2 sm:min-w-[96px] sm:flex-none">
                            {saving && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />}
                            {saving ? "Saving..." : "Save"}
                        </Button>
                    </div>
                </div>

                <p className="border-t border-border/60 pt-4 text-xs text-muted-foreground tabular-nums [overflow-wrap:anywhere]">
                    {load.stats ? formatCustomTestsUsage(load.stats) : load.statsError || "Usage could not be loaded."}
                </p>
            </form>
        </section>
    );
}
