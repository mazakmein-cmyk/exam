/**
 * useStarterSyllabus — the starter syllabus as the whole panel sees it: which
 * bundled files are really in the database (lib/starterSyllabus.js decides),
 * and the loads — the ones the admin presses under Starter syllabus and the
 * one this hook starts by itself.
 *
 * Every time the panel opens, each file the lib marks `auto` is loaded, one
 * exam per call (authenticated RPCs time out at ~8 s): an exam somebody uses
 * that holds nothing from its starter file. A file is judged for that ONCE per
 * visit: at the opening check, or — when that check failed, or could not read
 * the exam categories the file's verdict hangs on — at the first later check
 * that can. So a list the admin deletes during a visit is not put back under
 * their hands (the next visit does that), and a load that failed, pressed or
 * not, is not tried again by itself: its row says why, and its Load button
 * tries again.
 *
 * Two things hold for EVERY load, pressed or not:
 *   - The exam list is read again right before each call. A rename or a merge
 *     made since the check (or since the last call of a long Load all) would
 *     send the load into another exam; a file that no longer stands as it was
 *     judged is skipped.
 *   - Nothing is judged or sent while a load call is still running — this
 *     visit's or one the last visit left behind (leaving the Topics tab stops
 *     a load between two exams, but the call already sent runs on).
 *
 * A load the admin presses is aimed by what a row SAID, and the row may be
 * from before a rename or a merge. So a pressed load first reads where things
 * stand afresh, trusting nothing remembered: Load all then skips a file that
 * is filed under another exam, and a row's own Load goes ahead only if the
 * file would still go where its row said — otherwise it stops and lets the
 * row say what is true now.
 *
 * The state lives here, above the parts, so a load keeps its progress while
 * the admin looks at another part. A load changes what the other parts list
 * (entries created, the AI's same-named ones approved): `quiet` is true only
 * while none is running and the opening pass is over, and the panel shows
 * those parts only then.
 */
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
    countStarterEntries,
    describeTopicsError,
    fetchExamCategoryNames,
    fetchSyllabusRoots,
    fetchSyllabusTree,
    isTopicsBackendMissing,
    seedSyllabus,
    type SeedResult,
    type SyllabusRoot,
} from "@/lib/adminTopics";
import { listSyllabusSeeds, type SeedFile } from "@/data/syllabusSeed";
import { readStarterStanding, sameDestination, stillStands } from "@/lib/starterSyllabus.js";
import { plural } from "./ui";

export type StarterRow = { seed: SeedFile; root: SyllabusRoot | null } & (
    | { status: "loaded" }
    /** `root`: the entry the exam's name now leads to. */
    | { status: "elsewhere" }
    | { status: "missing"; reason: "unloaded" | "new" | "deleted" | "unused" | "unknown"; auto: boolean }
);

export type Starter = {
    /** null until the first check has landed. */
    rows: StarterRow[] | null;
    /** Why the newest check failed; the rows, if any, are then from the one before it. */
    error: string | null;
    /** An exam's name, "*" for Load all, "auto" for the load that starts by itself. */
    busy: string | null;
    progress: { done: number; total: number; exam: string } | null;
    /** Per exam, from this visit's loads: what was created, or why it failed. */
    results: Record<string, SeedResult | string>;
    /** No load is running and the opening pass is over: the lists the other parts read will not change under them. */
    quiet: boolean;
    recheck: () => void;
    load: (seed: SeedFile) => void;
    loadAll: () => void;
};

// Exams found filed under another exam (renamed or merged), remembered per
// browser so every exam's tree is not read again on each visit. What is
// remembered may stop an automatic load; it never aims a load.
const ELSEWHERE_KEY = "mocksetu.admin.starterElsewhere";

const readElsewhere = (): Map<string, string> => {
    try {
        const kept = JSON.parse(window.localStorage.getItem(ELSEWHERE_KEY) ?? "{}");
        return new Map(Object.entries(kept && typeof kept === "object" ? kept : {}).filter((e): e is [string, string] => typeof e[1] === "string"));
    } catch {
        return new Map();
    }
};

const saveElsewhere = (elsewhere: Map<string, string>) => {
    try {
        window.localStorage.setItem(ELSEWHERE_KEY, JSON.stringify(Object.fromEntries(elsewhere)));
    } catch { /* private mode */ }
};

// The load call in flight, whichever visit made it: it outlives the panel that
// sent it. (A call cannot outlive the ~8 s RPC limit by much, hence the cap.)
let inFlight: Promise<unknown> | null = null;
const LOAD_WAIT_MS = 10_000;

const sending = <T,>(call: Promise<T>): Promise<T> => {
    const settled = call.then(() => undefined, () => undefined).then(() => { if (inFlight === settled) inFlight = null; });
    inFlight = settled;
    return call;
};

const callSettled = async () => {
    if (inFlight) await Promise.race([inFlight, new Promise(r => window.setTimeout(r, LOAD_WAIT_MS))]);
};

/** The page has loaded, so the SQL is there: "missing" from it is the API reloading its schema, not a missing migration. */
const said = (e: unknown, blip: string) => (isTopicsBackendMissing(e) ? blip : describeTopicsError(e));

export function useStarterSyllabus(ready: boolean, onChanged: () => void): Starter {
    const [rows, setRows] = useState<StarterRow[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [progress, setProgress] = useState<Starter["progress"]>(null);
    const [results, setResults] = useState<Starter["results"]>({});
    const [opened, setOpened] = useState(false);
    const elsewhere = useRef<Map<string, string> | null>(null);
    if (!elsewhere.current) elsewhere.current = readElsewhere();
    const alive = useRef(true);
    const loading = useRef(false);
    const checks = useRef(0);
    // Files this visit has dealt with — judged at a check, or sent to a load: none is loaded by itself after that.
    const judged = useRef(new Set<string>());
    // The rows as last read — a load that starts right after a check must not wait for a redraw to see them.
    const known = useRef<StarterRow[] | null>(null);
    const changed = useRef(onChanged);
    changed.current = onChanged;

    useEffect(() => {
        alive.current = true;
        return () => { alive.current = false; };
    }, []);

    /**
     * Reads where every file stands; null when it failed or the panel has
     * closed. The newest call owns what is shown, but every call gets its own
     * answer back: the load that follows a check must not be lost to a
     * re-check that happened to start after it. `afresh` is for a load the
     * admin pressed: every name is looked up, and nothing remembered is
     * trusted.
     */
    const check = async ({ afresh = false } = {}): Promise<StarterRow[] | null> => {
        const mine = ++checks.current;
        const newest = () => alive.current && mine === checks.current;
        // A panel that has closed asks for nothing more.
        const open = <A extends unknown[], R>(ask: (...args: A) => Promise<R>) => (...args: A) => {
            if (!alive.current) throw new Error("the Topics panel has closed");
            return ask(...args);
        };
        try {
            const [seeds, roots, categories] = await Promise.all([
                listSyllabusSeeds(),
                fetchSyllabusRoots(),
                // Unknown categories only ever mean fewer loads: no exam is created for a name nobody can vouch for.
                fetchExamCategoryNames().catch(() => null),
            ]);
            const next: StarterRow[] = await readStarterStanding(seeds, roots, {
                countStarter: open(countStarterEntries),
                fetchTree: open(fetchSyllabusTree),
                categories,
                elsewhere: elsewhere.current!,
                everyName: afresh,
                afresh,
            });
            saveElsewhere(elsewhere.current!);
            if (!alive.current) return null;
            if (newest()) {
                known.current = next;
                setRows(next);
                setError(null);
            }
            return next;
        } catch (e) {
            if (newest()) {
                setError(said(e, "The starter syllabus could not be checked just now."));
                setRows(prev => prev ?? []);
            }
            return null;
        }
    };

    /** One load at a time, whoever asked. `label` is what `busy` says while it runs. */
    const locked = async (label: string, work: () => Promise<void>) => {
        if (loading.current) return;
        loading.current = true;
        setBusy(label);
        try {
            await work();
        } finally {
            loading.current = false;
            if (alive.current) {
                setProgress(null);
                setBusy(null);
            }
        }
    };

    /** Loads the rows in order, then re-reads where things stand and says what happened. */
    const run = async (list: StarterRow[], mode: "one" | "all" | "auto") => {
        const done: { exam: string; result: SeedResult }[] = [];
        const skipped: string[] = [];
        let failures = 0;
        for (let i = 0; i < list.length && alive.current; i++) {
            const { seed } = list[i];
            setProgress({ done: i, total: list.length, exam: seed.exam });
            // Whatever comes of it, this visit has dealt with the file: it is not loaded by itself afterwards.
            judged.current.add(seed.exam);
            try {
                // Make sure the exam is still the one that was judged, however long ago that was.
                const roots = await fetchSyllabusRoots();
                // A panel that has closed sends nothing more.
                if (!alive.current) break;
                if (!stillStands(list[i], roots)) {
                    skipped.push(seed.exam);
                    continue;
                }
                const result = await sending(seedSyllabus(seed.exam, seed.subjects));
                setResults(prev => ({ ...prev, [seed.exam]: result }));
                done.push({ exam: seed.exam, result });
            } catch (e) {
                setResults(prev => ({ ...prev, [seed.exam]: said(e, "Could not load just now. Press Load to try again.") }));
                failures += 1;
            }
        }
        if (!alive.current) return;
        // A skipped file means the exams changed under this load: its row is read afresh, to say where the exam went.
        const reread = await check({ afresh: skipped.length > 0 });
        if (!alive.current) return;
        changed.current();

        if (mode !== "auto" && skipped.length) {
            const one = skipped.length === 1;
            toast.info(`Nothing was loaded for ${skipped.join(", ")}: the exams changed while this was running. ${reread
                ? `The ${one ? "row is" : "rows are"} up to date now.`
                : `The ${one ? "row" : "rows"} could not be read again just now — the Overview's Refresh button reads ${one ? "it" : "them"}.`}`);
        }
        if (mode === "one") {
            if (failures) toast.error(`${list[0].seed.exam} did not load — its row under Starter syllabus says why`);
            else if (done.length) toast.success(`${list[0].seed.exam} loaded`);
        } else if (mode === "all") {
            if (failures) toast.error(`${failures} of ${list.length} did not load — see Starter syllabus`);
            else if (done.length) toast.success(done.length === 1 ? `${done[0].exam} loaded` : `All ${done.length} starter syllabi loaded`);
        } else {
            if (failures) {
                toast.error(list.length === 1
                    ? `The starter syllabus for ${list[0].seed.exam} did not load — see Starter syllabus`
                    : `${failures} of ${list.length} starter syllabi did not load — see Starter syllabus`);
            }
            if (done.length === 1) {
                const { exam, result } = done[0];
                toast.success(`Starter syllabus loaded for ${exam}, which did not have it: ${plural(result.created, "entry", "entries")} added, ${plural(result.existing, "was", "were")} already there`);
            } else if (done.length > 1) {
                toast.success(`Starter syllabus loaded for ${done.length} exams that did not have it: ${done.map(d => d.exam).join(", ")}`);
            }
        }
    };

    /**
     * Check, then load what an exam in use is missing. Every file is judged
     * for that once per visit; a verdict that hangs on exam categories nobody
     * could read is not one yet, and a check that failed judged nothing — the
     * next check that can does it. What the opening check DID judge stays
     * judged: a list emptied later in the visit waits for the next one.
     */
    const judge = async () => {
        await callSettled();
        if (!alive.current) return;
        const standing = await check();
        // While a load runs this was only a read: what it leaves to load is judged by the next check.
        if (!standing || loading.current) return;
        const due: StarterRow[] = [];
        for (const row of standing) {
            // Not a verdict yet: the categories it hangs on could not be read.
            if (row.status === "missing" && row.reason === "unknown") continue;
            if (judged.current.has(row.seed.exam)) continue;
            judged.current.add(row.seed.exam);
            if (row.status === "missing" && row.auto) due.push(row);
        }
        if (due.length) await locked("auto", () => run(due, "auto"));
    };

    // The opening pass. `opened` goes back to false for a pass that starts
    // later (the panel was "not set up", then was): the parts must not show
    // lists that pass is about to change.
    useEffect(() => {
        if (!ready) return;
        let cancelled = false;
        setOpened(false);
        (async () => {
            await judge();
            if (!cancelled && alive.current) setOpened(true);
        })();
        return () => { cancelled = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ready]);

    const load = (seed: SeedFile) => {
        // What the row said when its button was pressed.
        const shown = known.current?.find(r => r.seed.exam === seed.exam);
        return locked(seed.exam, async () => {
            // A press deals with the file, whatever follows: it is not loaded by itself afterwards.
            judged.current.add(seed.exam);
            await callSettled();
            if (!alive.current) return;
            const fresh = await check({ afresh: true });
            const now = fresh?.find(r => r.seed.exam === seed.exam);
            if (!now) return;
            if (shown && !sameDestination(shown, now)) {
                toast.info(now.status === "elsewhere"
                    ? `${seed.exam} was renamed or merged: its name now leads to “${now.root?.name}”. Nothing was loaded — its row says so now, and Load puts the list there.`
                    : `The exams changed since ${seed.exam}'s row was read. Nothing was loaded — the row is up to date now; press Load again if it says what you want.`);
                return;
            }
            await run([now], "one");
        });
    };

    const loadAll = () => locked("*", async () => {
        for (const row of known.current ?? []) judged.current.add(row.seed.exam);
        await callSettled();
        if (!alive.current) return;
        const fresh = await check({ afresh: true });
        if (!fresh) return;
        // A file filed under another exam is loaded only by its own button.
        await run(fresh.filter(r => r.status !== "elsewhere"), "all");
    });

    return {
        rows,
        error,
        busy,
        progress,
        results,
        quiet: opened && busy === null,
        recheck: () => { void judge(); },
        load: (seed) => { void load(seed); },
        loadAll: () => { void loadAll(); },
    };
}
