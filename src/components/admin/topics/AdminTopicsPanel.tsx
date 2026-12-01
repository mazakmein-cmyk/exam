/**
 * AdminTopicsPanel — the admin console's "Topics" area (lazy-loaded by
 * src/pages/AdminDashboard.tsx). Five parts behind one segmented control:
 *
 *   Overview     is tagging working: status, progress, figures, the setup
 *                checklist, Run now / Pause, last runs
 *   New from AI  the review queue (approve / rename / merge / reject)
 *   Syllabus     one exam's tree, edited by hand
 *   Attention    questions the tagger gave up on, set by hand or retried
 *   Starter      load the bundled starter syllabi
 *
 * The first call is admin_topic_tagger_health. If that function does not
 * exist the migration was never pasted, and the whole area is ONE calm card
 * naming the file — not five panels of red errors. The panel unmounts on a
 * tab switch (Radix), so nothing here needs to survive one; the chosen part is
 * remembered per browser for convenience.
 *
 * Two things live here, above the parts, because more than one part shows
 * them: health (the Overview follows a run with it, the switcher's badges
 * count from it) and the starter syllabus (useStarterSyllabus: the Overview's
 * checklist line and the Starter part give the same answer, and an exam in use
 * that holds nothing from its file gets it loaded when the panel opens). The
 * three parts that list syllabus entries are shown only while no starter load
 * is running: a load changes what they list.
 */
import { useEffect, useRef, useState } from "react";
import { BookOpen, DatabaseZap, Gauge, LifeBuoy, ListTree, RefreshCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
    describeTopicsError,
    fetchTaggerHealth,
    isTopicsBackendMissing,
    QUESTION_TOPICS_MIGRATION,
    type TaggerHealth,
} from "@/lib/adminTopics";
import HealthPart from "./HealthPart";
import ReviewQueue from "./ReviewQueue";
import SyllabusManager from "./SyllabusManager";
import NeedsAttention from "./NeedsAttention";
import StarterSyllabus from "./StarterSyllabus";
import { forgetTopicQuestions } from "./QuestionsPreview";
import { useStarterSyllabus } from "./useStarterSyllabus";
import { EmptyState, InlineError, ListSkeleton, Panel, SegmentedControl } from "./ui";

type Part = "health" | "review" | "syllabus" | "attention" | "starter";
const PARTS: Part[] = ["health", "review", "syllabus", "attention", "starter"];
const PART_KEY = "mocksetu.admin.topicsPart";

const readPart = (): Part => {
    try {
        const v = window.localStorage.getItem(PART_KEY) as Part | null;
        return v && PARTS.includes(v) ? v : "health";
    } catch {
        return "health";
    }
};

/** The shape of the Overview, so the first paint does not jump when it lands. */
const OverviewSkeleton = () => (
    <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-11 w-full max-w-2xl rounded-xl" />
        <Panel className="space-y-4 p-5">
            <div className="flex items-center gap-3">
                <Skeleton className="h-2.5 w-2.5 rounded-full" />
                <Skeleton className="h-5 w-48" />
                <Skeleton className="ml-auto h-9 w-24" />
            </div>
            <Skeleton className="h-8 w-28" />
            <Skeleton className="h-2.5 w-full rounded-full" />
        </Panel>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-[120px] rounded-2xl" />)}
        </div>
    </div>
);

export default function AdminTopicsPanel() {
    const [part, setPartState] = useState<Part>(readPart);
    const [health, setHealth] = useState<TaggerHealth | null>(null);
    const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">("loading");
    const [error, setError] = useState<string | null>(null);
    const [refreshing, setRefreshing] = useState(false);
    const quietFailures = useRef(0);
    const hasLoaded = useRef(false);
    const lastPart = useRef(part);

    const setPart = (next: Part) => {
        setPartState(next);
        try { window.localStorage.setItem(PART_KEY, next); } catch { /* private mode */ }
    };

    /**
     * Reads health and resolves to it (null when the read failed). `quiet` is
     * for reads nobody asked for — the Overview following a run: the Refresh
     * button does not spin for them, and one failure passes without a banner
     * (the next read is seconds away).
     *
     * Only a page that has never loaded becomes the "not set up" card. Once
     * health has been read, "missing" is the API reloading its schema (it says
     * so for a moment after any paste, or when the database hiccups), not a
     * database without the SQL: the page stays, and says the read failed.
     */
    const refresh = async ({ quiet = false }: { quiet?: boolean } = {}): Promise<TaggerHealth | null> => {
        if (!quiet) setRefreshing(true);
        try {
            const h = await fetchTaggerHealth();
            quietFailures.current = 0;
            hasLoaded.current = true;
            setHealth(h);
            setStatus("ready");
            setError(null);
            return h;
        } catch (e) {
            const missing = isTopicsBackendMissing(e);
            const said = missing ? "Could not read the tagger's health just now. The Overview's Refresh button reads it again." : describeTopicsError(e);
            if (quiet) {
                quietFailures.current += 1;
                if (quietFailures.current > 1) setError(said);
            } else if (missing && !hasLoaded.current) {
                setStatus("missing");
            } else {
                setError(said);
                setStatus(prev => (prev === "ready" ? "ready" : "error"));
            }
            return null;
        } finally {
            if (!quiet) setRefreshing(false);
        }
    };

    const starter = useStarterSyllabus(status === "ready", () => { refresh(); });

    useEffect(() => { refresh(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
    // Previews are kept for quick stepping within one visit to a part, never across visits.
    useEffect(() => { forgetTopicQuestions(); }, [part]);
    // The Overview follows a run only while it is on screen. Coming back to it
    // reads health again, so a run that ended meanwhile is not left "Running…".
    useEffect(() => {
        if (part === "health" && lastPart.current !== "health" && status === "ready") refresh();
        lastPart.current = part;
    }, [part]); // eslint-disable-line react-hooks/exhaustive-deps

    if (status === "loading") return <OverviewSkeleton />;

    if (status === "missing") {
        return (
            <Panel>
                <EmptyState
                    icon={DatabaseZap}
                    tone="violet"
                    title="Topics are not set up on this database yet"
                    description={
                        <>
                            Paste <code className="rounded bg-muted px-1 py-0.5 text-xs text-foreground">supabase/migrations/{QUESTION_TOPICS_MIGRATION}</code> into
                            the SQL editor of the project the app uses (the one in .env), then check again. Nothing else changes until then.
                            Just pasted it? The API can serve the old schema for a minute — wait, then check again.
                        </>
                    }
                    action={
                        <Button variant="outline" size="sm" className="gap-2" onClick={() => { refresh(); }} disabled={refreshing}>
                            <RefreshCw className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} /> Check again
                        </Button>
                    }
                />
            </Panel>
        );
    }

    if (status === "error" || !health) {
        return (
            <Panel className="space-y-3 p-4 sm:p-5">
                <InlineError>{error ?? "Could not read the tagger's health."}</InlineError>
                <Button variant="outline" size="sm" className="gap-2" onClick={() => { refresh(); }} disabled={refreshing}>
                    <RefreshCw className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} /> Try again
                </Button>
            </Panel>
        );
    }

    const changed = () => { refresh(); };

    return (
        <TooltipProvider delayDuration={250} skipDelayDuration={100}>
            <div className="space-y-4">
                <div className="-mx-4 overflow-x-auto px-4 pb-0.5 sm:mx-0 sm:px-0">
                    <SegmentedControl<Part>
                        value={part}
                        onChange={setPart}
                        label="Topics views"
                        options={[
                            { value: "health", label: "Overview", icon: Gauge },
                            { value: "review", label: "New from AI", icon: Sparkles, count: health.review_pending, tone: "amber" },
                            { value: "syllabus", label: "Syllabus", icon: ListTree },
                            // The list holds both kinds: failed five times, and parked as empty.
                            { value: "attention", label: "Needs attention", icon: LifeBuoy, count: (health.queue?.needs_attention ?? 0) + (health.queue?.empty ?? 0), tone: "rose" },
                            { value: "starter", label: "Starter syllabus", icon: BookOpen },
                        ]}
                    />
                </div>
                {error && <InlineError>{error}</InlineError>}
                {part === "health" && <HealthPart health={health} starter={starter} onRefresh={refresh} refreshing={refreshing} onOpenPart={setPart} />}
                {part === "starter" && <StarterSyllabus starter={starter} />}
                {/* These three read their lists once, when they open. A starter file being loaded
                    changes those lists (entries created, the AI's same-named ones approved), so
                    they wait for any load, and for the opening check that may start one: a list
                    read before it would be acted on stale. */}
                {part !== "health" && part !== "starter" && !starter.quiet && (
                    <Panel className="overflow-hidden">
                        <div aria-busy="true">
                            <p className="border-b border-border/60 px-4 py-3 text-xs text-muted-foreground sm:px-5" role="status">
                                {starter.busy && starter.progress
                                    ? <>Loading the starter syllabus for {starter.progress.exam} first ({starter.progress.done + 1} of {starter.progress.total})…</>
                                    : "Checking the starter syllabus first…"}
                            </p>
                            <ListSkeleton rows={4} />
                        </div>
                    </Panel>
                )}
                {part === "review" && starter.quiet && <ReviewQueue onChanged={changed} />}
                {part === "syllabus" && starter.quiet && <SyllabusManager onChanged={changed} />}
                {part === "attention" && starter.quiet && <NeedsAttention onChanged={changed} />}
            </div>
        </TooltipProvider>
    );
}
