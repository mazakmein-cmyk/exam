/**
 * ExamLanguagesSettings — the admin Settings card that adds a language to the
 * site: type its name, press Add, and every creator can pick it.
 *
 *   Add a language   one box. The line under it says, while the admin types,
 *                    what Add will do: "already on the list", the name in its
 *                    own script and how it will be typed for a language the
 *                    site recognises (src/lib/examLanguages.js keeps the
 *                    catalogue), or — for a name nobody has catalogued — a
 *                    "typed like" choice, so it can borrow a neighbour's
 *                    typing help. A wrong choice is put right the way anyone
 *                    would try: Remove it, type the name again, choose again.
 *   Added by you     each with Remove. Removing only stops it being offered:
 *                    an exam already written in it keeps its name and typing
 *                    help. "Add back" undoes it.
 *
 * No Save button: Add and Remove store at once (admin_set_exam_languages,
 * 20261224000000_exam_languages.sql). Each change re-reads the row first and
 * is worked out against THAT list, so a second tab's change is not overwritten
 * by this tab's older copy.
 *
 * The sixteen built-in languages are not editable here — they ship in the
 * bundle so no student ever pays a request to learn Hindi's name.
 */
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { AlertCircle, Languages, Loader2, Plus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
    BUILT_IN_EXAM_LANGUAGES,
    EXAM_LANGUAGES_MAX_ADDED,
    TYPING_ENGINES,
    TYPING_ENGINE_CODES,
    resolveLanguageName,
    typingHelpLine,
    withLanguageAdded,
    withLanguageRemoved,
} from "@/lib/examLanguages.js";
import {
    EXAM_LANGUAGES_MIGRATION,
    fetchAddedExamLanguages,
    saveAddedExamLanguages,
    type StoredExamLanguage,
} from "@/lib/examLanguageSettings";

const CARD = "min-w-0 rounded-2xl border border-border/70 bg-card shadow-xs";
const NO_TYPING = "none";

const PanelHeader = () => (
    <header className="flex items-start gap-3 border-b border-border/60 p-4 sm:p-5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Languages className="h-4 w-4" />
        </span>
        <div className="min-w-0">
            <h2 className="text-base font-semibold text-foreground">Exam languages</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
                Languages a creator can write a paper in. {BUILT_IN_EXAM_LANGUAGES.length} are built in; add any other by name.
            </p>
        </div>
    </header>
);

export default function ExamLanguagesSettings() {
    const uid = useId();
    const [languages, setLanguages] = useState<StoredExamLanguage[] | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [name, setName] = useState("");
    const [typing, setTyping] = useState<string>(NO_TYPING);
    /** The choice made while a removed language's name is in the box, kept for that language only. */
    const [restoreTyping, setRestoreTyping] = useState<{ code: string; value: string } | null>(null);
    /** "add", or the code of the row being removed / added back. */
    const [busy, setBusy] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const alive = useRef(true);
    const inputRef = useRef<HTMLInputElement>(null);

    const fetchCard = useCallback(async () => {
        setLoading(true);
        const result = await fetchAddedExamLanguages();
        if (!alive.current) return;
        // "=== false": this project compiles without strictNullChecks, where a
        // bare !result.ok does not narrow the union.
        if (result.ok === false) {
            setLoadError(result.message);
        } else {
            setLanguages(result.languages);
            setLoadError(null);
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

    /** Read the row as it is now, change it, store it. */
    const change = async (
        key: string,
        build: (current: StoredExamLanguage[]) => StoredExamLanguage[],
        done: string,
    ): Promise<boolean> => {
        if (busy) return false;
        setBusy(key);
        setError(null);
        try {
            const fresh = await fetchAddedExamLanguages();
            if (!alive.current) return false;
            if (fresh.ok === false) {
                setError(fresh.message);
                return false;
            }
            const result = await saveAddedExamLanguages(build(fresh.languages));
            if (!alive.current) return false;
            if (result.ok === false) {
                setError(
                    result.reason === "missing-migration"
                        ? `Not saved: paste ${EXAM_LANGUAGES_MIGRATION} into Supabase first, then add it again.`
                        : result.message,
                );
                return false;
            }
            setLanguages(result.languages);
            toast.success(done);
            return true;
        } finally {
            if (alive.current) setBusy(null);
        }
    };

    if (loading && languages === null) {
        return (
            <section className={CARD} aria-busy="true" aria-label="Exam languages">
                <PanelHeader />
                <div className="space-y-4 p-4 sm:p-5">
                    <Skeleton className="h-11 w-full rounded-lg" />
                    <Skeleton className="h-4 w-3/4 rounded" />
                </div>
            </section>
        );
    }

    if (languages === null) {
        return (
            <section className={CARD} aria-label="Exam languages">
                <PanelHeader />
                <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
                    <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-300">
                        <AlertCircle className="h-5 w-5" />
                    </span>
                    <p className="font-medium text-foreground">The added languages could not be loaded</p>
                    <p className="mt-1 max-w-md text-sm text-muted-foreground [overflow-wrap:anywhere]">{loadError}</p>
                    <Button variant="outline" onClick={fetchCard} disabled={loading} className="mt-4 h-10 gap-2">
                        <RefreshCw className={cn("h-4 w-4", loading && "animate-spin motion-reduce:animate-none")} />
                        Try again
                    </Button>
                </div>
            </section>
        );
    }

    const resolved = resolveLanguageName(name, languages);
    const full = languages.length >= EXAM_LANGUAGES_MAX_ADDED;
    const addsNewEntry = resolved.status === "known" || resolved.status === "new";
    const canAdd = (addsNewEntry && !full) || resolved.status === "restore";
    // A language the admin named themselves (an "x-" code) is asked how it is
    // typed again when it comes back — that is how a wrong first choice is put
    // right. One the site recognises already knows.
    const restoresOwn = resolved.status === "restore" && !!resolved.language?.code.startsWith("x-");
    const asksTyping = (resolved.status === "new" && !full) || restoresOwn;
    const typingChoice = restoresOwn
        ? restoreTyping?.code === resolved.language!.code
            ? restoreTyping.value
            : (resolved.language!.typing ?? NO_TYPING)
        : typing;
    const shown = languages.filter((l) => !l.off);
    const removed = languages.filter((l) => l.off);

    const handleAdd = async (e?: FormEvent) => {
        e?.preventDefault();
        if (!canAdd || busy || !resolved.language) return;
        const typed = name;
        const first = resolved.language;
        const chosen = asksTyping ? (typingChoice === NO_TYPING ? null : typingChoice) : undefined;
        const ok = await change(
            "add",
            (current) => {
                // Work the name out again against the list as it is NOW. Another
                // tab may have added a language since this card loaded, and a
                // code worked out from the older list can be that language's
                // code: adding under it would overwrite it.
                const now = resolveLanguageName(typed, current);
                const language = now.language ?? first;
                // Already there and on (the other tab added this very name):
                // leave it exactly as it is.
                if (now.status === "added") return withLanguageAdded(current, language) as StoredExamLanguage[];
                const picks = chosen !== undefined && (now.status === "new" || now.status === "restore");
                return withLanguageAdded(current, language, picks ? chosen : language.typing) as StoredExamLanguage[];
            },
            `${first.label} added. Creators can pick it now.`,
        );
        if (ok) {
            setName("");
            setTyping(NO_TYPING);
            setRestoreTyping(null);
            inputRef.current?.focus();
        }
    };

    const preview = (() => {
        const language = resolved.language;
        switch (resolved.status) {
            case "empty":
                return { tone: "muted", text: "For example Manipuri, Maithili, Sindhi or French." };
            case "invalid":
                return { tone: "warn", text: resolved.message ?? "That cannot be a language name." };
            case "built-in":
                return { tone: "muted", text: `${language!.label} is already built in. Creators can pick it today.` };
            case "added":
                return { tone: "muted", text: `${language!.label} is already added.` };
            case "restore":
                return {
                    tone: "muted",
                    text: restoresOwn
                        ? `${language!.label} was removed earlier. Add brings it back with the typing help below.`
                        : `${language!.label} was removed earlier. Add brings it back.`,
                };
            case "known":
                return full
                    ? { tone: "warn", text: `The list is full (${EXAM_LANGUAGES_MAX_ADDED} added languages).` }
                    : {
                          tone: "good",
                          text: `${language!.label}${language!.nativeLabel ? ` (${language!.nativeLabel})` : ""}. ${typingHelpLine(language)}.`,
                      };
            default:
                return full
                    ? { tone: "warn", text: `The list is full (${EXAM_LANGUAGES_MAX_ADDED} added languages).` }
                    : { tone: "good", text: `Adds "${language!.label}" as you typed it.` };
        }
    })();

    return (
        <section className={CARD} aria-label="Exam languages">
            <PanelHeader />
            <div className="space-y-5 p-4 sm:p-5">
                <form onSubmit={handleAdd} noValidate>
                    <Label htmlFor={`${uid}-name`} className="text-xs font-medium text-muted-foreground">
                        Add a language
                    </Label>
                    <div className="mt-2 flex items-center gap-2">
                        <Input
                            ref={inputRef}
                            id={`${uid}-name`}
                            value={name}
                            onChange={(e) => {
                                setName(e.target.value);
                                setError(null);
                            }}
                            placeholder="Language name"
                            autoComplete="off"
                            spellCheck={false}
                            // readOnly, not disabled, while it saves: a disabled box drops
                            // the cursor, and the admin adding three languages in a row
                            // would have to click back into it each time.
                            readOnly={busy === "add"}
                            aria-describedby={`${uid}-preview`}
                            className="h-10 min-w-0 flex-1 bg-background"
                        />
                        <Button type="submit" disabled={!canAdd || !!busy} className="h-10 shrink-0 gap-2 whitespace-nowrap">
                            {busy === "add" ? (
                                <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />
                            ) : (
                                <Plus className="h-4 w-4" aria-hidden />
                            )}
                            Add
                        </Button>
                    </div>
                    <p
                        id={`${uid}-preview`}
                        aria-live="polite"
                        className={cn(
                            "mt-2 min-h-[20px] text-sm [overflow-wrap:anywhere]",
                            preview.tone === "good" && "text-foreground",
                            preview.tone === "muted" && "text-muted-foreground",
                            preview.tone === "warn" && "text-amber-700 dark:text-amber-300",
                        )}
                    >
                        {preview.text}
                    </p>

                    {/* Only a name the site does not recognise asks this: a recognised
                        one already knows how it is typed. */}
                    {asksTyping && (
                        <div className="mt-3">
                            <Label htmlFor={`${uid}-typing`} className="text-xs font-medium text-muted-foreground">
                                Typing help
                            </Label>
                            <Select
                                value={typingChoice}
                                onValueChange={(value) =>
                                    restoresOwn ? setRestoreTyping({ code: resolved.language!.code, value }) : setTyping(value)
                                }
                                disabled={!!busy}
                            >
                                <SelectTrigger id={`${uid}-typing`} className="mt-2 h-10 w-full bg-background sm:w-72">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value={NO_TYPING}>None. Typed on its own keyboard</SelectItem>
                                    {TYPING_ENGINE_CODES.map((code) => (
                                        <SelectItem key={code} value={code}>
                                            Typed like {TYPING_ENGINES[code].label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <p className="mt-1 text-xs text-muted-foreground">
                                Pick a language written in the same script, and creators can type it in English letters. To
                                change this later, remove the language and add it again.
                            </p>
                        </div>
                    )}

                    {error && (
                        <p role="alert" className="mt-3 flex items-start gap-1.5 text-sm text-red-600 dark:text-red-400 [overflow-wrap:anywhere]">
                            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                            <span>{error}</span>
                        </p>
                    )}
                </form>

                {(shown.length > 0 || removed.length > 0) && (
                    <div className="border-t border-border/60 pt-4">
                        <h3 className="text-xs font-medium text-muted-foreground">Added by you</h3>
                        <ul className="mt-2 divide-y divide-border/60">
                            {[...shown, ...removed].map((l) => (
                                <li key={l.code} className="flex items-center justify-between gap-3 py-2.5">
                                    <div className={cn("min-w-0", l.off && "opacity-60")}>
                                        <p className="truncate text-sm font-medium text-foreground">
                                            {l.label}
                                            {l.nativeLabel && l.nativeLabel !== l.label && (
                                                <span className="ml-2 font-normal text-muted-foreground" lang={l.code}>
                                                    {l.nativeLabel}
                                                </span>
                                            )}
                                        </p>
                                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                            {l.off ? "Removed. Exams already in it keep it." : typingHelpLine(l)}
                                        </p>
                                    </div>
                                    {l.off ? (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            disabled={!!busy}
                                            onClick={() =>
                                                change(
                                                    l.code,
                                                    // The entry as stored now, not this card's older copy of it.
                                                    (current) =>
                                                        withLanguageAdded(
                                                            current,
                                                            current.find((x) => x.code === l.code) ?? l,
                                                        ) as StoredExamLanguage[],
                                                    `${l.label} is back on the list.`,
                                                )
                                            }
                                            className="h-9 shrink-0"
                                        >
                                            {busy === l.code ? "Adding…" : "Add back"}
                                        </Button>
                                    ) : (
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            disabled={!!busy}
                                            onClick={() =>
                                                change(
                                                    l.code,
                                                    (current) => withLanguageRemoved(current, l.code) as StoredExamLanguage[],
                                                    `${l.label} removed. Exams already in it keep it.`,
                                                )
                                            }
                                            aria-label={`Remove ${l.label}`}
                                            className="h-9 shrink-0 text-muted-foreground hover:text-foreground"
                                        >
                                            {busy === l.code ? "Removing…" : "Remove"}
                                        </Button>
                                    )}
                                </li>
                            ))}
                        </ul>
                    </div>
                )}

                <div className="space-y-1.5 border-t border-border/60 pt-4 text-sm text-muted-foreground">
                    <p>
                        <span className="font-medium text-foreground">Built in:</span>{" "}
                        {BUILT_IN_EXAM_LANGUAGES.map((l) => l.label).join(", ")}.
                    </p>
                    <p>A language you add shows in Create exam for every creator the next time they open the site.</p>
                    <p className="text-xs text-muted-foreground/80 [overflow-wrap:anywhere]">
                        Needs {EXAM_LANGUAGES_MIGRATION}. Until that is applied, Add will say so.
                    </p>
                </div>
            </div>
        </section>
    );
}
