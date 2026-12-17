/**
 * CustomTestsAskSettings — the admin Settings card for "Create custom test with
 * AI", under the Custom tests card and in its style (docs/custom-tests-ask.md
 * 6.3, 11; plan 16).
 *
 *   Who sees it     Off / Testers only / On, with what each does.
 *   Tester e-mails  student accounts; added and removed one at a time (each is
 *                   its own call, not part of Save); a refusal in plain words.
 *   Two limits      messages per student per day (0..100) and for the site per
 *                   day (0..5000), checked before anything is sent.
 *   One Save        enabled only once something differs from what the database
 *                   holds, sending only the "ask" settings that changed.
 *   Check           one tiny real request on each key (the edge function), with
 *                   rest between two presses; the function's version against
 *                   the site's, the model, the request form, each key.
 *   Today and Last 7 days   figures only: nothing here switches anything off.
 *
 * Loads by itself (src/lib/customTests/ask/admin.ts, the one file that calls
 * the three admin functions). Without 20261210000000_custom_tests_ask.sql the
 * card is one calm line naming the file, with no controls; a read that failed
 * says only that and offers Try again; an account that is not the admin is
 * told so in the database's own sentence.
 *
 * Words come from ask/copy.ts (the deck's admin lines) and ASK_ADMIN_EXTRA in
 * admin.ts (the few lines the deck does not have). 360 px first: the figures
 * sit in a table that scrolls inside the card rather than push the page wide.
 */
import { Fragment, useCallback, useContext, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertCircle, DatabaseZap, Loader2, RefreshCw, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import * as C from "@/lib/customTests/ask/copy";
import {
    ASK_ADMIN_EXTRA as X_,
    ASK_LIMIT_KEYS,
    ASK_LIMIT_LABELS,
    ASK_MIGRATION,
    ASK_SWITCH_LABELS,
    askCheckRows,
    askDraftFrom,
    askLastGood,
    askLimitProblem,
    askLimitRange,
    askOwnKeyNote,
    askPatchFrom,
    askStatsView,
    askVersionMatches,
    loadAskAdmin,
    runAskCheck,
    saveAskSettings,
    setAskTester,
    type AskAdminLoadResult,
    type AskCheckOutcome,
    type AskDraft,
    type AskLimitKey,
} from "@/lib/customTests/ask/admin";
import { ASK_CHECK_REST_MS, ASK_FUNCTION_VERSION, ASK_SWITCHES, type AskSettings } from "@/lib/customTests/ask/types";

const CARD = "min-w-0 rounded-2xl border border-border/70 bg-card shadow-xs";
const NOTE = "text-xs text-muted-foreground [overflow-wrap:anywhere]";
const WARN = "rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-200 [overflow-wrap:anywhere]";

const PanelHeader = () => (
    <header className="flex items-start gap-3 border-b border-border/60 p-4 sm:p-5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Sparkles className="h-4 w-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-foreground">{C.adminTitle}</h2>
        </div>
    </header>
);

/** A line with `code` spans written between backticks, as adminNeedsSql writes it. */
const WithCode = ({ text }: { text: string }) => (
    <>
        {text.split(/`([^`]+)`/).map((part, i) =>
            i % 2 === 1 ? (
                <code key={i} className="rounded bg-muted px-1 py-0.5 text-xs text-foreground">
                    {part}
                </code>
            ) : (
                <Fragment key={i}>{part}</Fragment>
            ),
        )}
    </>
);

export default function CustomTestsAskSettings() {
    // Read softly, not with useQueryClient (which throws without a provider): the
    // card needs a client only to refresh the custom-test screens' cached gate after a save.
    const queryClient = useContext(QueryClientContext) ?? null;
    const uid = useId();
    const [load, setLoad] = useState<AskAdminLoadResult | null>(null);
    const [loading, setLoading] = useState(true);
    const [saved, setSaved] = useState<AskSettings | null>(null);
    const [draft, setDraft] = useState<AskDraft | null>(null);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [testers, setTesters] = useState<{ email: string }[]>([]);
    const [typedEmail, setTypedEmail] = useState("");
    const [testerBusy, setTesterBusy] = useState(false);
    const [testerError, setTesterError] = useState<string | null>(null);
    const [checking, setChecking] = useState(false);
    const [resting, setResting] = useState(false);
    const [outcome, setOutcome] = useState<AskCheckOutcome | null>(null);
    const alive = useRef(true);
    const restTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const fetchCard = useCallback(async () => {
        setLoading(true);
        const result = await loadAskAdmin();
        if (!alive.current) return;
        setLoad(result);
        if (result.ok && result.stats) {
            setSaved(result.stats.settings);
            setDraft(askDraftFrom(result.stats.settings));
            setTesters(result.stats.testers);
            setSaveError(null);
        }
        setLoading(false);
    }, []);

    useEffect(() => {
        alive.current = true;
        fetchCard();
        return () => {
            alive.current = false;
            if (restTimer.current) clearTimeout(restTimer.current);
        };
    }, [fetchCard]);

    const patch = saved && draft ? askPatchFrom(draft, saved) : {};
    const dirty = Object.keys(patch).length > 0;

    const edit = (next: Partial<AskDraft>) => {
        setDraft((d) => (d ? { ...d, ...next } : d));
        setSaveError(null);
    };

    const handleSave = async () => {
        if (!dirty || saving || !draft || !saved) return;
        // A limit that is not a whole number inside its range never leaves the page.
        const problem = askLimitProblem(draft);
        if (problem) {
            setSaveError(problem);
            return;
        }
        setSaving(true);
        setSaveError(null);
        try {
            const result = await saveAskSettings(patch, queryClient);
            if (!alive.current) return;
            if (!result.ok) {
                setSaveError(result.message || X_.saveFailed);
                return;
            }
            setSaved(result.settings);
            setDraft(askDraftFrom(result.settings));
            toast.success(X_.saved);
        } finally {
            if (alive.current) setSaving(false);
        }
    };

    const changeTester = async (email: string, on: boolean) => {
        if (testerBusy || !email.trim()) return;
        setTesterBusy(true);
        setTesterError(null);
        try {
            const result = await setAskTester(email, on);
            if (!alive.current) return;
            if (!result.ok) {
                setTesterError(result.message || X_.testerFailed);
                return;
            }
            setTesters(result.testers);
            if (on) setTypedEmail("");
        } finally {
            if (alive.current) setTesterBusy(false);
        }
    };

    const runCheck = async () => {
        if (checking || resting) return;
        setChecking(true);
        setResting(true);
        restTimer.current = setTimeout(() => {
            restTimer.current = null;
            if (alive.current) setResting(false);
        }, ASK_CHECK_REST_MS);
        const result = await runAskCheck();
        if (!alive.current) return;
        setOutcome(result);
        setChecking(false);
    };

    const enterTo = (act: () => void) => (e: KeyboardEvent) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        act();
    };

    if (loading && !load) {
        return (
            <section className={CARD} aria-busy="true" aria-label={C.adminTitle}>
                <PanelHeader />
                <div className="space-y-4 p-4 sm:p-5">
                    <Skeleton className="h-11 w-full rounded-xl" />
                    <Skeleton className="h-11 w-full rounded-xl" />
                    <div className="grid gap-4 sm:grid-cols-2">
                        <Skeleton className="h-[68px] w-full rounded-lg" />
                        <Skeleton className="h-[68px] w-full rounded-lg" />
                    </div>
                    <Skeleton className="h-4 w-3/4 rounded" />
                </div>
            </section>
        );
    }

    if (!load?.ok || !load.stats || !draft || !saved) {
        const missing = load?.reason === "missing-migration";
        const denied = load?.reason === "denied";
        return (
            <section className={CARD} aria-label={C.adminTitle}>
                <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                    <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-300">
                        {missing ? <DatabaseZap className="h-5 w-5" aria-hidden /> : <AlertCircle className="h-5 w-5" aria-hidden />}
                    </span>
                    <p className="font-medium text-foreground [overflow-wrap:anywhere]">
                        {missing ? <WithCode text={C.adminNeedsSql(ASK_MIGRATION)} /> : X_.loadFailed}
                    </p>
                    {denied && load?.message && <p className="mt-1 max-w-md text-sm text-muted-foreground [overflow-wrap:anywhere]">{load.message}</p>}
                    {!missing && !denied && (
                        <Button variant="outline" onClick={fetchCard} disabled={loading} className="mt-4 h-11 gap-2">
                            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin motion-reduce:animate-none")} aria-hidden />
                            {X_.tryAgain}
                        </Button>
                    )}
                </div>
            </section>
        );
    }

    const view = askStatsView(load.stats);
    const reply = outcome?.ok ? outcome.reply : null;
    const ownKeyRefused = askOwnKeyNote(view.ownKeyRefused, reply);

    return (
        <section className={CARD} aria-label={C.adminTitle}>
            <PanelHeader />
            <div className="space-y-5 p-4 sm:p-5">
                {/* Who sees it */}
                <fieldset className="min-w-0">
                    <legend className="text-sm font-medium text-foreground">{C.adminSwitchLabel}</legend>
                    <div className="mt-2 grid grid-cols-3 gap-2">
                        {ASK_SWITCHES.map((mode) => {
                            const on = draft.mode === mode;
                            return (
                                <label
                                    key={mode}
                                    className={cn(
                                        "flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-2 text-center text-sm font-medium leading-tight focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2",
                                        on ? "border-primary bg-primary/10 text-primary" : "border-input bg-background text-foreground hover:bg-accent",
                                        saving && "cursor-not-allowed opacity-60",
                                    )}
                                >
                                    <input
                                        type="radio"
                                        name={`${uid}-mode`}
                                        value={mode}
                                        checked={on}
                                        onChange={() => edit({ mode })}
                                        disabled={saving}
                                        className="sr-only"
                                    />
                                    {ASK_SWITCH_LABELS[mode]}
                                </label>
                            );
                        })}
                    </div>
                    <p className={cn("mt-2", NOTE)}>{C.adminSwitchHelp}</p>
                </fieldset>

                {/* Tester e-mails */}
                <div className="min-w-0 border-t border-border/60 pt-4">
                    <Label htmlFor={`${uid}-tester`} className="text-sm font-medium text-foreground">
                        {C.adminTestersLabel}
                    </Label>
                    <p className={cn("mt-0.5", NOTE)}>{C.adminTestersHelp}</p>
                    {testers.length === 0 ? (
                        <p className="mt-2 text-sm text-muted-foreground">{X_.noTesters}</p>
                    ) : (
                        <ul className="mt-2 divide-y divide-border/60 rounded-lg border border-border/60">
                            {testers.map((t) => (
                                <li key={t.email} className="flex min-h-11 items-center justify-between gap-2 pl-3">
                                    <span className="min-w-0 text-sm text-foreground [overflow-wrap:anywhere]">{t.email}</span>
                                    <button
                                        type="button"
                                        onClick={() => changeTester(t.email, false)}
                                        disabled={testerBusy}
                                        aria-label={X_.removeLabel(t.email)}
                                        className="flex h-11 w-11 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-50"
                                    >
                                        <X className="h-4 w-4" aria-hidden />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                    <div className="mt-2 flex gap-2">
                        <Input
                            id={`${uid}-tester`}
                            type="email"
                            inputMode="email"
                            autoComplete="off"
                            value={typedEmail}
                            placeholder={X_.addPlaceholder}
                            onChange={(e) => {
                                setTypedEmail(e.target.value);
                                setTesterError(null);
                            }}
                            onKeyDown={enterTo(() => changeTester(typedEmail, true))}
                            disabled={testerBusy}
                            className="h-11 min-w-0 flex-1 bg-background"
                        />
                        <Button type="button" onClick={() => changeTester(typedEmail, true)} disabled={testerBusy || !typedEmail.trim()} className="h-11 shrink-0 gap-2">
                            {testerBusy && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />}
                            {X_.add}
                        </Button>
                    </div>
                    <p role="alert" className="mt-1 min-h-[20px] text-sm text-red-600 dark:text-red-400 [overflow-wrap:anywhere]">
                        {testerError && <WithCode text={testerError} />}
                    </p>
                </div>

                {/* Two limits */}
                <div className="border-t border-border/60 pt-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                        {ASK_LIMIT_KEYS.map((key: AskLimitKey) => {
                            const id = `${uid}-${key}`;
                            return (
                                <div key={key} className="min-w-0">
                                    <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">
                                        {ASK_LIMIT_LABELS[key]}
                                    </Label>
                                    <Input
                                        id={id}
                                        name={key}
                                        type="text"
                                        inputMode="numeric"
                                        autoComplete="off"
                                        value={draft[key]}
                                        onChange={(e) => edit({ [key]: e.target.value } as Partial<AskDraft>)}
                                        onKeyDown={enterTo(handleSave)}
                                        disabled={saving}
                                        aria-describedby={`${id}-range`}
                                        className="mt-1.5 h-11 w-full bg-background tabular-nums"
                                    />
                                    <p id={`${id}-range`} className="mt-1 text-xs text-muted-foreground tabular-nums">
                                        {askLimitRange(key)}
                                    </p>
                                </div>
                            );
                        })}
                    </div>
                    <p className={cn("mt-3", NOTE)}>{C.adminCountsAgain}</p>
                </div>

                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <p role="alert" className="min-h-[20px] text-sm text-red-600 dark:text-red-400 [overflow-wrap:anywhere]">
                        {saveError && (
                            <span className="inline-flex items-start gap-1.5">
                                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                                <span>
                                    <WithCode text={saveError} />
                                </span>
                            </span>
                        )}
                    </p>
                    <div className="flex shrink-0 items-center gap-2 sm:justify-end">
                        {dirty && (
                            <Button
                                type="button"
                                variant="ghost"
                                onClick={() => {
                                    setDraft(askDraftFrom(saved));
                                    setSaveError(null);
                                }}
                                disabled={saving}
                                className="h-11 flex-1 sm:flex-none"
                            >
                                {X_.discard}
                            </Button>
                        )}
                        <Button type="button" onClick={handleSave} disabled={!dirty || saving} className="h-11 flex-1 gap-2 sm:min-w-[96px] sm:flex-none">
                            {saving && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />}
                            {saving ? X_.saving : X_.save}
                        </Button>
                    </div>
                </div>

                {/* Check */}
                <div className="min-w-0 border-t border-border/60 pt-4">
                    <div className="flex flex-wrap items-center gap-3">
                        <Button type="button" variant="outline" onClick={runCheck} disabled={checking || resting} className="h-11 gap-2">
                            {checking && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />}
                            {checking ? C.adminChecking : C.adminCheck}
                        </Button>
                        {resting && !checking && <p className={NOTE}>{X_.checkRest}</p>}
                    </div>

                    {outcome && !outcome.ok && (
                        <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400 [overflow-wrap:anywhere]">
                            {outcome.message}
                        </p>
                    )}

                    {reply && (
                        <dl className="mt-3 space-y-2 text-sm" data-check>
                            <div>
                                <dt className="text-xs font-medium text-muted-foreground">{C.adminCheckVersion}</dt>
                                <dd className="text-foreground [overflow-wrap:anywhere]">
                                    {reply.version} ·{" "}
                                    {askVersionMatches(reply) ? (
                                        C.adminCheckVersionSame
                                    ) : (
                                        <span className="text-amber-700 dark:text-amber-300">
                                            {`${C.adminCheckVersionDiffers} (${X_.siteVersion(ASK_FUNCTION_VERSION)})`}
                                        </span>
                                    )}
                                </dd>
                            </div>
                            <div>
                                <dt className="text-xs font-medium text-muted-foreground">{C.adminCheckModel}</dt>
                                <dd className="text-foreground [overflow-wrap:anywhere]">{reply.model}</dd>
                                {reply.model_ignored && <dd className={cn("mt-1", WARN)}>{C.adminCheckModelIgnored}</dd>}
                            </div>
                            <div>
                                <dt className="text-xs font-medium text-muted-foreground">{C.adminCheckForm}</dt>
                                <dd className="text-foreground [overflow-wrap:anywhere]">{reply.form}</dd>
                            </div>
                            <div>
                                <dt className="text-xs font-medium text-muted-foreground">{C.adminCheckKeys}</dt>
                                <dd>
                                    <ul className="mt-1 divide-y divide-border/60 rounded-lg border border-border/60">
                                        {askCheckRows(reply).map((k) => (
                                            <li key={k.slot} data-key={k.slot} className="flex min-h-11 flex-col justify-center gap-0.5 px-3 py-1.5">
                                                <span className="text-xs font-medium text-foreground [overflow-wrap:anywhere]">{k.secret}</span>
                                                <span className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                                                    {k.state === "missing" && C.adminKeyMissing}
                                                    {k.state === "answered" && `${C.adminKeyPresent} · ${C.adminKeyAnswered}${k.modelVersion ? ` · ${k.modelVersion}` : ""}`}
                                                    {k.state === "silent" && `${C.adminKeyPresent} · ${C.adminKeyNoAnswer}${k.status != null ? ` · ${X_.statusOf(k.status)}` : ""}`}
                                                </span>
                                            </li>
                                        ))}
                                    </ul>
                                </dd>
                            </div>
                        </dl>
                    )}

                    {ownKeyRefused && <p className={cn("mt-3", WARN)}>{C.adminNoteOwnKeyRefused}</p>}

                    <p className="mt-3 text-sm [overflow-wrap:anywhere]">
                        <span className="text-xs font-medium text-muted-foreground">{C.adminCheckLastGood}: </span>
                        <span className="text-foreground">{askLastGood(load.stats.state)}</span>
                    </p>
                </div>

                {/* Today and the last seven days */}
                <div className="min-w-0 border-t border-border/60 pt-4">
                    <p className={NOTE}>{C.adminStatsNote}</p>
                    <div className="mt-2 overflow-x-auto">
                        <table className="w-full min-w-[260px] table-fixed text-sm tabular-nums">
                            <colgroup>
                                <col />
                                <col className="w-[72px]" />
                                <col className="w-[72px]" />
                            </colgroup>
                            <thead>
                                <tr className="text-xs text-muted-foreground">
                                    <td />
                                    <th scope="col" className="px-1 py-1 text-right font-medium">
                                        {C.adminToday}
                                    </th>
                                    <th scope="col" className="px-1 py-1 text-right font-medium">
                                        {C.adminLastSeven}
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {view.rows.map((r) => (
                                    <Fragment key={r.id}>
                                        <tr data-row={r.id} className="border-t border-border/40 align-top">
                                            <th
                                                scope="row"
                                                className={cn(
                                                    "py-1.5 pr-2 text-left [overflow-wrap:anywhere]",
                                                    r.kind === "sub" ? "pl-4 font-normal text-muted-foreground" : r.kind === "group" ? "font-semibold text-foreground" : "font-normal text-foreground",
                                                )}
                                            >
                                                {r.label}
                                            </th>
                                            <td className="px-1 py-1.5 text-right text-foreground">{r.text[0]}</td>
                                            <td className="px-1 py-1.5 text-right text-foreground">{r.text[1]}</td>
                                        </tr>
                                        {r.note && (
                                            <tr data-note={r.id}>
                                                <td colSpan={3} className="pb-2 pr-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                                                    {r.note}
                                                </td>
                                            </tr>
                                        )}
                                    </Fragment>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {view.heaviest.length > 0 && (
                        <div className="mt-4">
                            <p className="text-xs font-medium text-muted-foreground">{C.adminHeaviest}</p>
                            <ol className="mt-1 divide-y divide-border/60 rounded-lg border border-border/60" data-heaviest>
                                {view.heaviest.map((h, i) => (
                                    <li key={`${h.email}-${i}`} className="flex min-h-11 items-center justify-between gap-3 px-3 text-sm">
                                        <span className="min-w-0 text-foreground [overflow-wrap:anywhere]">{h.email}</span>
                                        <span className="shrink-0 text-muted-foreground tabular-nums">{h.calls.toLocaleString("en-IN")}</span>
                                    </li>
                                ))}
                            </ol>
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
}
