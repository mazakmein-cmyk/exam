/**
 * Overview — is tagging working, how far along is it, and what needs a
 * person:
 *
 *   status     one sentence (on, paused, running, setup unfinished) with Run
 *              now / Pause, the share of questions tagged and what the rest
 *              wait on, resting keys
 *   figures    the numbers that lead somewhere — each opens its part
 *   checklist  reads REAL state: every failing line names the broken link and
 *              its fix, commands copyable
 *   runs       the last ten
 *
 * Health comes from the panel (one admin_topic_tagger_health call it already
 * made); this part adds the edge function's own health answer. While a run is
 * in progress it asks the panel to read health again every few seconds, so the
 * status ends when the run does.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
    ArrowUpRight,
    Check,
    CircleAlert,
    CircleCheck,
    CircleDashed,
    CircleX,
    Copy,
    Hourglass,
    KeyRound,
    LifeBuoy,
    Loader2,
    Pause,
    Play,
    RefreshCw,
    Sparkles,
    Zap,
    type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
    AdminTopicsError,
    describeTopicsError,
    invokeTagger,
    QUESTION_TOPICS_MIGRATION,
    setTaggerEnabled,
    TOPIC_TAGGER_CRON_MIGRATION,
    type TaggerFunctionHealth,
    type TaggerHealth,
    type TaggerRun,
} from "@/lib/adminTopics";
import { starterSummary } from "@/lib/starterSyllabus.js";
import { Chip, ConfirmDialog, DOT, formatCount, IconTile, Panel, plural, StatusDot, timeAgo, type Tone } from "./ui";
import type { Starter } from "./useStarterSyllabus";

type Check = { label: string; state: "ok" | "bad" | "unknown"; detail?: ReactNode; fix?: ReactNode; command?: string };

/** The parts a figure or a checklist line can open. */
export type OverviewTarget = "review" | "attention" | "syllabus" | "starter";

const future = (iso: string | null | undefined) => !!iso && new Date(iso).getTime() > Date.now();
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

// The deploy command, aimed at the project THIS console is talking to. A deploy
// with no target goes to whichever project the CLI happens to be linked to —
// and supabase/config.toml names a different one — where it looks like success.
const PROJECT_REF = (() => {
    try {
        return new URL(import.meta.env.VITE_SUPABASE_URL as string).hostname.split(".")[0] || "";
    } catch {
        return "";
    }
})();
const DEPLOY_COMMAND =
    `npx supabase@latest functions deploy topic-tagger${PROJECT_REF ? ` --remote=${PROJECT_REF}` : ""} --no-verify-jwt --use-api`;

// A run holds its lease for at most 185 s (a 140 s budget plus 45 s). A row
// still open after this was cut off — the platform stopped the function — and
// nothing will ever close it: only the run itself writes finished_at.
const RUN_CUT_OFF_AFTER_MS = 4 * 60_000;

// How often health is read again while a run holds the lease: one small
// admin-only read. Nothing is read on a timer while no run is in progress.
const RUN_WATCH_MS = 10_000;

const wasCutOff = (run: TaggerRun, now: number) => {
    if (run.error || run.finished_at) return false;
    const started = new Date(run.started_at).getTime();
    return Number.isFinite(started) && now - started > RUN_CUT_OFF_AFTER_MS;
};

/** One line for a run: what it did, or why it stopped. */
export function runSummary(run: TaggerRun | undefined | null, now: number = Date.now()): string {
    if (!run) return "No run yet";
    if (run.error) return `Error: ${run.error}`;
    if (!run.finished_at) {
        return wasCutOff(run, now) ? "Did not finish — the function was stopped partway through" : "Running…";
    }
    const parts = [`${run.tagged} tagged`];
    if (run.inherited) parts.push(`${run.inherited} inherited`);
    if (run.failed) parts.push(`${run.failed} failed`);
    if (run.new_nodes) parts.push(plural(run.new_nodes, "new entry", "new entries"));
    if (run.note) parts.push(run.note);
    return parts.join(" · ");
}

/** "* * * * *" is what the cron file installs; say it in words. */
const describeSchedule = (schedule: string | null | undefined) =>
    !schedule ? null : schedule.trim() === "* * * * *" ? "every minute" : `on “${schedule}”`;

const Code = ({ children }: { children: ReactNode }) => (
    <code className="rounded bg-muted px-1 py-0.5 text-[11px] text-foreground [overflow-wrap:anywhere]">{children}</code>
);

function CommandLine({ command }: { command: string }) {
    const [copied, setCopied] = useState(false);
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(command);
            setCopied(true);
            toast.success("Command copied");
            window.setTimeout(() => setCopied(false), 1600);
        } catch {
            toast.error("Could not copy — select the command and copy it by hand");
        }
    };
    return (
        <div className="mt-2 flex items-start gap-1 rounded-lg border border-border/70 bg-background py-1 pl-3 pr-1">
            <code className="min-w-0 flex-1 select-all py-1 font-mono text-[11px] leading-relaxed text-foreground [overflow-wrap:anywhere]">{command}</code>
            <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground" onClick={copy} aria-label="Copy the command">
                {copied ? <Check className="text-emerald-600" /> : <Copy />}
            </Button>
        </div>
    );
}

/** A figure; a button when it leads to the part that deals with it. */
function Figure({ icon, tone, label, value, caption, onClick }: {
    icon: LucideIcon;
    tone: Tone;
    label: string;
    value: ReactNode;
    caption?: ReactNode;
    onClick?: () => void;
}) {
    const inner = (
        <>
            <span className="flex w-full items-center gap-2">
                <IconTile icon={icon} tone={tone} />
                <span className="min-w-0 flex-1 text-xs font-medium leading-tight text-muted-foreground">{label}</span>
                {onClick && <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />}
            </span>
            <span className="mt-3 text-[26px] font-semibold leading-none tracking-tight tabular-nums text-foreground">{value}</span>
            {caption && <span className="mt-1.5 line-clamp-1 text-xs text-muted-foreground">{caption}</span>}
        </>
    );
    const cls = "group flex min-w-0 flex-col items-start rounded-2xl border border-border/70 bg-card p-4 text-left shadow-xs";
    return onClick ? (
        <button type="button" onClick={onClick} className={cn(cls, "transition-all hover:-translate-y-px hover:border-border hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}>
            {inner}
        </button>
    ) : (
        <div className={cls}>{inner}</div>
    );
}

export default function HealthPart({ health, starter, onRefresh, refreshing, onOpenPart }: {
    health: TaggerHealth;
    starter: Starter;
    /** Reads health again and resolves to it (null when the read failed). `quiet`: a read nobody asked for. */
    onRefresh: (opts?: { quiet?: boolean }) => Promise<TaggerHealth | null>;
    refreshing: boolean;
    onOpenPart: (part: OverviewTarget) => void;
}) {
    const [fn, setFn] = useState<{ data?: TaggerFunctionHealth; error?: string; status?: number; code?: string; version?: string | null } | null>(null);
    const [running, setRunning] = useState(false);
    const [toggling, setToggling] = useState(false);
    const [pauseOpen, setPauseOpen] = useState(false);
    const [, setBeat] = useState(0);
    const timers = useRef<number[]>([]);
    const reading = useRef(false);
    const latest = useRef({ onRefresh, refreshing });
    latest.current = { onRefresh, refreshing };

    const loadFunction = async () => {
        try {
            setFn({ data: await invokeTagger("health") });
        } catch (error) {
            const e = error instanceof AdminTopicsError ? error : null;
            setFn({ error: describeTopicsError(error), status: e?.status ?? 0, code: e?.code, version: e?.version ?? null });
        }
    };

    useEffect(() => {
        loadFunction();
        const pending = timers.current;
        return () => pending.forEach(id => window.clearTimeout(id));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const now = Date.now();
    const state = health.state;
    const enabled = state?.enabled !== false;
    const paused = future(state?.paused_until);
    const runInProgress = future(state?.running_until);

    // The run's lease (running_until) is a deadline read off the clock, and the
    // database clears it the moment the run ends — but health is only read when
    // something asks: the re-reads after Run now stop at 35 s, and a run the
    // scheduler started gets none. So while a lease stands, keep reading. Every
    // beat also redraws, so a lease that has simply run out stops counting as a
    // run even when the read fails. The reads are quiet: nobody asked for them,
    // so the Refresh button does not spin and one failure raises no banner.
    useEffect(() => {
        if (!runInProgress) return;
        // From here the beats follow the run: the re-reads still queued after Run now would only double them.
        timers.current.forEach(id => window.clearTimeout(id));
        timers.current.length = 0;
        const beat = () => {
            if (document.hidden) return;
            setBeat(n => n + 1);
            if (reading.current || latest.current.refreshing) return;
            reading.current = true;
            latest.current.onRefresh({ quiet: true }).finally(() => { reading.current = false; });
        };
        const id = window.setInterval(beat, RUN_WATCH_MS);
        // Back on this tab after a while away: catch up now, not at the next beat.
        document.addEventListener("visibilitychange", beat);
        return () => {
            window.clearInterval(id);
            document.removeEventListener("visibilitychange", beat);
        };
    }, [runInProgress]);

    const total = health.questions?.total ?? 0;
    const tagged = health.questions?.tagged ?? 0;
    const untagged = health.questions?.untagged ?? 0;
    const failedFive = health.queue?.needs_attention ?? 0;
    const empty = health.queue?.empty ?? 0;
    const lastRun = health.runs?.[0];
    const resting = (health.keys ?? []).filter(k => future(k.until));
    const http = health.last_http;
    const httpOk = http?.status_code != null && http.status_code >= 200 && http.status_code < 300;
    const schedule = describeSchedule(health.cron?.schedule);

    // "Loaded" is what useStarterSyllabus found IN the database. That an exam by
    // the file's name exists says nothing: the tagger makes an empty entry for
    // the first paper of every category.
    const starterCheck = ((): Check => {
        const label = "Starter syllabus loaded";
        if (!starter.rows) return { label, state: "unknown", detail: "Checking…" };
        if (starter.busy) {
            const at = starter.progress;
            return { label, state: "unknown", detail: at ? `Loading ${at.exam} (${at.done + 1} of ${at.total})…` : "Loading…" };
        }
        // The newest check failed: whatever rows there are describe an earlier moment.
        if (starter.error) return { label, state: "unknown", detail: <>Could not check: {starter.error}</> };
        const { files, loaded, due, idle, unsure, elsewhere } = starterSummary(starter.rows);
        if (files === 0) return { label, state: "unknown", detail: "No starter files in this build" };
        // Due: an exam in use still without its file — its load failed, or has not run yet.
        if (due > 0) {
            return {
                label,
                state: "bad",
                detail: due === 1 ? "1 exam in use is without its starter file" : `${formatCount(due)} exams in use are without their starter files`,
                fix: <button type="button" className="font-medium text-primary hover:underline" onClick={() => onOpenPart("starter")}>Open Starter syllabus: its row has a Load button, and says why if a load failed.</button>,
            };
        }
        // Whether these exams are in use could not be told: never a tick on the strength of that.
        if (unsure > 0) {
            return { label, state: "unknown", detail: `The exam categories could not be read, so ${plural(unsure, "file")} could not be judged — press Refresh to check again` };
        }
        // The rest are left alone on purpose (an exam nobody uses, one renamed or merged away).
        const others = idle + elsewhere;
        return {
            label,
            state: "ok",
            detail: others > 0
                ? `${formatCount(loaded)} of ${plural(files, "file")} in the database; the other ${formatCount(others)} ${others === 1 ? "is" : "are"} left alone — Starter syllabus says why`
                : `${plural(files, "file")} in the database`,
        };
    })();

    const checks: Check[] = [
        { label: "SQL pasted", state: "ok", detail: QUESTION_TOPICS_MIGRATION },
        fn === null
            ? { label: "Function deployed", state: "unknown", detail: "Checking…" }
            : fn.data
                ? { label: "Function deployed", state: "ok", detail: fn.data.version ? `version ${fn.data.version}` : "answers" }
                : {
                    label: "Function deployed",
                    state: "bad",
                    // An answer with a status (401, 503, …) came FROM the function: it is deployed.
                    detail: fn.status && fn.code !== "not_deployed"
                        ? <>Deployed{fn.version ? ` (version ${fn.version})` : ""} but refused: {fn.error}</>
                        : fn.error,
                    ...(fn.status === 401 || fn.status === 403
                        ? { fix: "Sign in again. If it keeps refusing, redeploy it: an older build may not know this request." }
                        : fn.status && fn.code !== "not_deployed"
                            ? { fix: "Check the function's secrets, then redeploy:", command: DEPLOY_COMMAND }
                            : { fix: "Deploy it (see docs/question-topics.md):", command: DEPLOY_COMMAND }),
                },
        !fn?.data
            ? { label: "Gemini keys configured", state: "unknown", detail: "Known once the function answers" }
            : fn.data.key_count > 0
                ? { label: "Gemini keys configured", state: "ok", detail: `${fn.data.key_count} ${fn.data.key_count === 1 ? "key" : "keys"}` }
                : { label: "Gemini keys configured", state: "bad", fix: "Add a Gemini API key to the Edge Function secrets (the same secrets AI import uses)." },
        starterCheck,
        health.cron?.installed === true
            ? { label: "Scheduler installed", state: "ok", detail: schedule ? `runs ${schedule}` : undefined }
            : {
                label: "Scheduler installed",
                state: "bad",
                detail: health.cron?.installed == null ? "pg_cron is not on this database" : "no topic-tagger job",
                fix: <>Paste <Code>{TOPIC_TAGGER_CRON_MIGRATION}</Code>.</>,
            },
        !http || (http.status_code == null && !http.error)
            ? {
                label: "Scheduler reaches the function",
                state: "unknown",
                // A call was made but there is no reply to read: still on its way, or
                // older than the six hours pg_net keeps replies — which is the normal
                // state once the queue has drained and the scheduler has gone quiet.
                detail: http?.at ? `Last call ${timeAgo(http.at)}; its reply is no longer kept (or has not arrived yet)` : "No call recorded yet",
            }
            : httpOk
                ? { label: "Scheduler reaches the function", state: "ok", detail: `HTTP ${http.status_code}${http.at ? `, ${timeAgo(http.at)}` : ""}` }
                : {
                    label: "Scheduler reaches the function",
                    state: "bad",
                    detail: `${http.status_code != null ? `HTTP ${http.status_code}` : "No response"}${http.error ? ` — ${http.error}` : ""}`,
                    fix: <>Check the function URL{state?.function_url ? <> (<Code>{state.function_url}</Code>)</> : null} in the cron migration — supabase/config.toml names a different project than .env.</>,
                },
        enabled && !paused
            ? { label: "Tagging enabled", state: "ok" }
            : {
                label: "Tagging enabled",
                state: "bad",
                detail: !enabled ? "Paused by an admin" : `Paused until ${clock(state!.paused_until!)}${state?.pause_reason ? ` — ${state.pause_reason}` : ""}`,
                fix: !enabled ? "Press Resume." : "It resumes on its own; Run now ignores the pause.",
            },
    ];
    const ready = checks.filter(c => c.state === "ok").length;
    // "Tagging enabled" has its own headline (paused); any other failure means setup is unfinished.
    const setupBroken = checks.some(c => c.state === "bad" && c.label !== "Tagging enabled");

    // Finds the run just started (it takes the lease a moment after the function
    // answers); from then on the watcher above follows it.
    const pollHealth = () => {
        for (const ms of [5000, 15000, 35000]) {
            timers.current.push(window.setTimeout(() => { latest.current.onRefresh({ quiet: true }); }, ms));
        }
    };

    const runNow = async () => {
        setRunning(true);
        try {
            // This page may be minutes old, and the function answers "started"
            // before it finds another run holding the lease. So look again
            // first: a run the scheduler has started since is a run in
            // progress — the watcher above follows it — not one to start.
            // (A read that fails is no reason to refuse: the banner says it failed, and the run starts.)
            const fresh = await onRefresh();
            if (future(fresh?.state?.running_until)) {
                const newest = fresh?.runs?.[0];
                const byScheduler = !!newest && !newest.finished_at && newest.trigger === "cron";
                toast.info(`A tagging run is already in progress${byScheduler ? " (the scheduler started it)" : ""} — it is working through the same queue, so there is nothing more to start.`);
                return;
            }
            await invokeTagger("run");
            toast.success("Tagging run started");
            pollHealth();
        } catch (error) {
            toast.error(describeTopicsError(error));
        } finally {
            setRunning(false);
        }
    };

    const setEnabled = async (next: boolean) => {
        setToggling(true);
        try {
            const result = await setTaggerEnabled(next);
            toast.success(result ? "Tagging resumed" : "Tagging paused");
            await onRefresh();
        } catch (error) {
            toast.error(describeTopicsError(error));
        } finally {
            setToggling(false);
        }
    };

    // ── The headline ────────────────────────────────────────────────────
    const lastRunLine = lastRun ? <>Last run {timeAgo(lastRun.started_at)} — {runSummary(lastRun, now)}</> : "No run has started yet.";
    const status: { tone: Tone; pulse?: boolean; title: string; detail: ReactNode } =
        !enabled ? { tone: "amber", title: "Tagging is paused", detail: "Paused by an admin — new and edited questions wait until you press Resume." }
            : paused ? { tone: "amber", title: `Paused until ${clock(state!.paused_until!)}`, detail: state?.pause_reason ? <>{state.pause_reason} — it resumes on its own.</> : "It resumes on its own; Run now ignores the pause." }
                : runInProgress ? { tone: "violet", pulse: true, title: "A tagging run is in progress", detail: lastRunLine }
                    : setupBroken ? { tone: "rose", title: "Setup is not finished", detail: <>{ready} of {checks.length} checks pass — the checklist below names what is missing and how to fix it.</> }
                        : total > 0 && untagged === 0 ? { tone: "emerald", title: "Every question is tagged", detail: lastRunLine }
                            : { tone: "emerald", pulse: true, title: "Tagging is on", detail: <>{schedule ? <>Runs {schedule}. </> : null}{lastRunLine}</> };

    // ── Where the questions are ─────────────────────────────────────────
    const stuck = Math.min(untagged, failedFive + empty);
    const segments = [
        { key: "ai", label: "Tagged by AI", value: health.questions?.ai ?? 0, dot: DOT.emerald },
        { key: "manual", label: "Set by hand", value: health.questions?.manual ?? 0, dot: DOT.blue },
        { key: "waiting", label: "Waiting", value: Math.max(0, untagged - stuck), dot: "bg-muted-foreground/30" },
        { key: "stuck", label: "Needs attention", value: stuck, dot: DOT.rose },
    ];
    const pct = total ? Math.floor((tagged / total) * 100) : null;

    return (
        <div className="space-y-4">
            {/* ── Status ───────────────────────────────────────────────── */}
            <Panel className="overflow-hidden">
                <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
                    <div className="flex min-w-0 items-start gap-3">
                        <span className="mt-2"><StatusDot tone={status.tone} pulse={status.pulse} /></span>
                        <div className="min-w-0">
                            <h2 className="text-lg font-semibold tracking-tight text-foreground">{status.title}</h2>
                            <p className="mt-0.5 text-sm text-muted-foreground [overflow-wrap:anywhere]">{status.detail}</p>
                        </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <Button
                            size="sm"
                            className="h-9 gap-1.5"
                            onClick={runNow}
                            // The function answers "started" at once and only then finds tagging
                            // switched off or another run holding the lease — and records nothing.
                            disabled={running || !enabled || runInProgress}
                            title={!enabled ? "Tagging is switched off — press Resume first" : runInProgress ? "A run is already in progress" : undefined}
                        >
                            {running ? <Loader2 className="animate-spin" /> : <Zap />}
                            Run now
                        </Button>
                        {enabled ? (
                            <Button variant="outline" size="sm" className="h-9 gap-1.5 bg-background hover:bg-muted hover:text-foreground" onClick={() => setPauseOpen(true)} disabled={toggling}>
                                <Pause /> Pause
                            </Button>
                        ) : (
                            <Button variant="outline" size="sm" className="h-9 gap-1.5 bg-background hover:bg-muted hover:text-foreground" onClick={() => setEnabled(true)} disabled={toggling}>
                                <Play /> Resume
                            </Button>
                        )}
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-9 w-9 text-muted-foreground hover:bg-muted hover:text-foreground"
                            onClick={() => { onRefresh(); loadFunction(); starter.recheck(); }}
                            disabled={refreshing}
                            aria-label="Refresh health"
                            title="Refresh health"
                        >
                            <RefreshCw className={cn(refreshing && "animate-spin")} />
                        </Button>
                    </div>
                </div>

                <div className="border-t border-border/60 px-4 py-4 sm:px-5">
                    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
                        <p className="flex items-baseline gap-2">
                            <span className="text-[32px] font-semibold leading-none tracking-tight tabular-nums text-foreground">{pct === null ? "—" : `${pct}%`}</span>
                            <span className="text-sm text-muted-foreground">of questions tagged</span>
                        </p>
                        <p className="text-xs tabular-nums text-muted-foreground">{formatCount(tagged)} of {formatCount(total)}</p>
                    </div>
                    <div
                        className="mt-3 flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-muted"
                        role="img"
                        aria-label={segments.map(s => `${s.label}: ${formatCount(s.value)}`).join(", ")}
                    >
                        {total > 0 && segments.filter(s => s.value > 0).map(s => (
                            <span key={s.key} className={cn("h-full transition-[width] duration-700", s.dot)} style={{ width: `${(s.value / total) * 100}%` }} />
                        ))}
                    </div>
                    <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5">
                        {segments.map(s => (
                            <li key={s.key} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                <span className={cn("h-2 w-2 rounded-full", s.dot)} />
                                {s.label}
                                <span className="font-semibold tabular-nums text-foreground">{formatCount(s.value)}</span>
                            </li>
                        ))}
                    </ul>
                </div>

                {(resting.length > 0 || (paused && state?.pause_reason)) && (
                    <div className="flex items-start gap-2.5 border-t border-amber-500/20 bg-amber-50/60 px-4 py-3 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200 sm:px-5">
                        <KeyRound className="mt-px h-3.5 w-3.5 shrink-0" />
                        <div className="min-w-0 space-y-0.5 [overflow-wrap:anywhere]">
                            {paused && state?.pause_reason && <p>Paused until {clock(state.paused_until!)}: {state.pause_reason}</p>}
                            {resting.length > 0 && (
                                <p>Resting keys: {resting.map(k => `${k.slot} until ${clock(k.until)}${k.reason ? ` (${k.reason})` : ""}`).join(" · ")}</p>
                            )}
                        </div>
                    </div>
                )}
            </Panel>

            {/* ── Figures ──────────────────────────────────────────────── */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Figure
                    icon={Sparkles}
                    tone={health.review_pending > 0 ? "amber" : "neutral"}
                    label="Awaiting review"
                    value={formatCount(health.review_pending)}
                    caption="new entries from AI"
                    onClick={() => onOpenPart("review")}
                />
                <Figure
                    icon={LifeBuoy}
                    tone={failedFive + empty > 0 ? "rose" : "neutral"}
                    label="Needs attention"
                    value={formatCount(failedFive + empty)}
                    caption={`${formatCount(failedFive)} failed · ${formatCount(empty)} empty`}
                    onClick={() => onOpenPart("attention")}
                />
                <Figure icon={Hourglass} tone="neutral" label="Waiting to be tagged" value={formatCount(untagged)} caption={`${formatCount(health.queue?.due)} due now`} />
                <Figure
                    icon={Zap}
                    tone="violet"
                    label="Gemini calls today"
                    value={formatCount(health.calls_today)}
                    caption={resting.length > 0 ? `${plural(resting.length, "key")} resting` : "across all keys"}
                />
            </div>

            {/* ── Setup checklist ──────────────────────────────────────── */}
            <Panel className="overflow-hidden">
                <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border/60 px-4 py-3 sm:px-5">
                    <h2 className="text-sm font-semibold text-foreground">Setup</h2>
                    <span className="text-xs text-muted-foreground">Every link from the database to Gemini, read live · {ready} of {checks.length} pass</span>
                    <div className="ml-auto flex items-center gap-1" aria-hidden="true">
                        {checks.map(c => (
                            <span key={c.label} className={cn("h-1.5 w-4 rounded-full", c.state === "ok" ? "bg-emerald-500" : c.state === "bad" ? "bg-rose-500" : "bg-muted-foreground/25")} />
                        ))}
                    </div>
                </header>
                {/* Nothing wrong: two quiet columns. Something wrong: one column, room for the fix. */}
                <ol className={cn(checks.some(c => c.state === "bad") ? "divide-y divide-border/60" : "grid gap-x-6 py-1.5 sm:grid-flow-col sm:grid-rows-[repeat(4,auto)]")}>
                    {checks.map((c, i) => (
                        <li key={c.label} className={cn("flex items-start gap-3 px-4 py-2.5 sm:px-5", c.state === "bad" && "bg-rose-50/50 dark:bg-rose-500/[0.06]")}>
                            {c.state === "ok" ? (
                                <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-label="OK" />
                            ) : c.state === "bad" ? (
                                <CircleX className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-label="Not OK" />
                            ) : (
                                <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-label="Unknown" />
                            )}
                            <div className="min-w-0 flex-1 text-sm">
                                <div className="flex flex-wrap items-baseline gap-x-2">
                                    <span className="text-[11px] tabular-nums text-muted-foreground/70">{i + 1}.</span>
                                    <span className="font-medium text-foreground">{c.label}</span>
                                    {c.detail && <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{c.detail}</span>}
                                </div>
                                {c.state === "bad" && c.fix && <div className="mt-1 text-xs text-foreground/80 [overflow-wrap:anywhere]">{c.fix}</div>}
                                {c.state === "bad" && c.command && <CommandLine command={c.command} />}
                            </div>
                        </li>
                    ))}
                </ol>
            </Panel>

            {/* ── Recent runs ──────────────────────────────────────────── */}
            <Panel className="overflow-hidden">
                <header className="flex items-center gap-2.5 border-b border-border/60 px-4 py-3 sm:px-5">
                    <h2 className="text-sm font-semibold text-foreground">Last runs</h2>
                    {(health.runs ?? []).length > 0 && <span className="text-xs text-muted-foreground">newest first</span>}
                </header>
                {(health.runs ?? []).length === 0 ? (
                    <p className="px-4 py-8 text-center text-sm text-muted-foreground">No run has started yet. Press Run now, or wait for the scheduler.</p>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="border-b border-border/60 bg-muted/40 text-xs text-muted-foreground">
                                <tr>
                                    <th scope="col" className="py-2 pl-4 pr-3 font-medium sm:pl-5">Started</th>
                                    <th scope="col" className="px-3 py-2 font-medium">Trigger</th>
                                    <th scope="col" className="px-3 py-2 text-right font-medium">Claimed</th>
                                    <th scope="col" className="px-3 py-2 text-right font-medium">Tagged</th>
                                    <th scope="col" className="px-3 py-2 text-right font-medium">Failed</th>
                                    <th scope="col" className="px-3 py-2 text-right font-medium">Calls</th>
                                    <th scope="col" className="py-2 pl-3 pr-4 font-medium sm:pr-5">Result</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border/60">
                                {health.runs.slice(0, 10).map(r => {
                                    const cutOff = wasCutOff(r, now);
                                    const open = !r.error && !r.finished_at && !cutOff;
                                    const RunIcon = r.error || cutOff ? CircleX : open ? Loader2 : r.failed ? CircleAlert : CircleCheck;
                                    return (
                                        <tr key={r.id} className="transition-colors hover:bg-muted/30">
                                            <td className="whitespace-nowrap py-2.5 pl-4 pr-3 sm:pl-5" title={new Date(r.started_at).toLocaleString("en-IN")}>
                                                <span className="flex items-center gap-2 text-muted-foreground">
                                                    <RunIcon
                                                        className={cn(
                                                            "h-3.5 w-3.5 shrink-0",
                                                            r.error ? "text-rose-600" : cutOff ? "text-amber-600" : open ? "animate-spin text-violet-500" : r.failed ? "text-amber-500" : "text-emerald-600"
                                                        )}
                                                        aria-hidden="true"
                                                    />
                                                    {timeAgo(r.started_at)}
                                                </span>
                                            </td>
                                            <td className="px-3 py-2.5"><Chip>{r.trigger}</Chip></td>
                                            <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">{formatCount(r.claimed)}</td>
                                            <td className="px-3 py-2.5 text-right font-medium tabular-nums text-foreground">{formatCount(r.tagged + (r.inherited || 0))}</td>
                                            <td className={cn("px-3 py-2.5 text-right tabular-nums", r.failed ? "font-medium text-amber-600" : "text-muted-foreground")}>{formatCount(r.failed)}</td>
                                            <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">{formatCount(r.gemini_calls)}</td>
                                            <td className={cn("min-w-[12rem] py-2.5 pl-3 pr-4 text-xs sm:pr-5 [overflow-wrap:anywhere]", r.error ? "text-rose-600" : cutOff ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
                                                {runSummary(r, now)}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </Panel>

            <ConfirmDialog
                open={pauseOpen}
                onOpenChange={setPauseOpen}
                title="Pause tagging?"
                description="New and edited questions stay untagged until you press Resume. Nothing already tagged changes."
                confirmLabel="Pause"
                onConfirm={() => setEnabled(false)}
            />
        </div>
    );
}
