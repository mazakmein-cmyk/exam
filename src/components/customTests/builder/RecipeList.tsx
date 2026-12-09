/**
 * RecipeList — "Your test": every part of the test being built, each with an
 * ✕ that takes it out wherever it was made (docs/custom-tests-ux.md 3.8).
 *
 *   Exam      SSC MTS                    (Change)
 *   Topics    Reasoning › Analogy,
 *             Coding-Decoding · 48           ✕
 *   Filters   Year 2024                      ✕
 *   Pinned 2 · Removed 1                 (View)
 *   Size      40 Q · 40 min · Exam                 step 3 only
 *   (Start over)
 *
 * Below 1280 px it sits in the bar's drawer, from 1280 in the right rail; the
 * caller decides which, and never puts it in a second drawer. A removed part
 * leaves a 32 px stub with Undo for 6 s, in the place the part was. Undo is
 * the draft's one-level undo, so a stub is only shown while the change it
 * would undo is still the last one.
 *
 * "(Change)" and "(View)" go through `onNavigate`: in the drawer the caller
 * closes the drawer first, so nothing is ever stacked.
 */
import { useState } from "react";
import type { ReactNode } from "react";
import { X } from "lucide-react";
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
import { UndoStub } from "@/components/customTests/kit";
import { useBuilder } from "@/components/customTests/builder/BuilderProvider";
import { activeFacets, hasChanges } from "@/lib/customTests/draft";
import type { CtFacetKey } from "@/lib/customTests/draft";
import { KEY_SEP, emptiedPicks, nodeInfoFor } from "@/lib/customTests/tree";
import type { CtPick, CtSelectionPart } from "@/lib/customTests/tree";
import { filterLabel } from "@/lib/customTests/setup";
import { shortName } from "@/lib/customTests/names";
import { fmtInt, keepTogether, plural } from "@/lib/customTests/format";
import type { CtStep } from "@/lib/customTests/routes";

export type RecipeListProps = {
    step: CtStep;
    /** The bank has more than one exam, so "Change" leads to the exam step. */
    multiExam: boolean;
    /** `view` opens step 2 on its Pinned or Removed list rather than on All. */
    onNavigate: (step: CtStep, view?: "pinned" | "removed") => void;
    className?: string;
};

type Stub = { where: "topics" | "filters"; text: string; label: string };

const LINK = "h-11 shrink-0 rounded-xl px-3 text-sm font-semibold text-[#5B2FE3] transition-colors hover:bg-[#6C3EF4]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** A word, not a bare ✕ (UX 12 rule 4): "Remove" takes this part out of the test. */
const RemoveButton = ({ label, onClick }: { label: string; onClick: () => void }) => (
    <button
        type="button"
        onClick={onClick}
        aria-label={`Remove ${label}`}
        className="-mr-2 flex h-11 shrink-0 items-center gap-1 rounded-xl px-2.5 text-sm font-semibold text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted [@media(hover:hover)]:hover:text-foreground"
    >
        <X aria-hidden="true" className="h-4 w-4" />
        Remove
    </button>
);

const Row = ({ term, children }: { term: string; children: ReactNode }) => (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 py-2.5">
        <dt className="flex h-11 items-center text-xs font-semibold uppercase tracking-wide text-muted-foreground">{term}</dt>
        <dd className="min-w-0 space-y-1">{children}</dd>
    </div>
);

/** "Reasoning › Analogy, Coding-Decoding" — the whole subject by its full name. */
function partText(part: CtSelectionPart): string {
    if (part.full) return part.name;
    return `${shortName(part.name)} › ${part.picks.map((p) => p.name).join(", ")}`;
}

const RecipeList = ({ step, multiExam, onNavigate, className }: RecipeListProps) => {
    const b = useBuilder();
    const { draft, derived, index } = b;
    const [stub, setStub] = useState<Stub | null>(null);
    const [askStartOver, setAskStartOver] = useState(false);

    // A stub can only undo the change that is still the draft's last one.
    const liveStub = stub && draft.lastChange?.label === stub.label ? stub : null;

    // A pick a filter emptied has a line of its own ("Mirror Images — none with
    // these filters", UX 4.2), so it is not listed a second time as "› Mirror
    // Images · 0", and its subject's ✕ leaves it to its own ✕.
    const emptied = emptiedPicks(index, draft.nodes, draft.nodeInfo);
    const emptiedKeys = new Set(emptied.map((p) => p.mkey));
    const parts = derived.parts
        .map((part) => ({ ...part, picks: part.picks.filter((p) => !emptiedKeys.has(p.mkey)) }))
        .filter((part) => part.picks.length > 0);

    const removePart = (part: CtSelectionPart) => {
        const label = partText(part);
        const keep = draft.nodes.filter((id) => {
            const info = nodeInfoFor(id, index) ?? draft.nodeInfo[id];
            return !info || info.mkey.split(KEY_SEP)[0] !== part.key || emptiedKeys.has(info.mkey);
        });
        b.dispatch({ type: "setNodes", nodes: keep, nodeInfo: draft.nodeInfo, label });
        setStub({ where: "topics", text: `Removed ${label}`, label });
    };

    const removeEmptied = (pick: CtPick) => {
        const keep = draft.nodes.filter((id) => (nodeInfoFor(id, index) ?? draft.nodeInfo[id])?.mkey !== pick.mkey);
        b.dispatch({ type: "setNodes", nodes: keep, nodeInfo: draft.nodeInfo, label: pick.name });
        setStub({ where: "topics", text: `Removed ${pick.name}`, label: pick.name });
    };

    const removeFilter = (facet: CtFacetKey) => {
        const label = filterLabel(facet, draft.filters, b.tree?.facets ?? null);
        b.dropFilter(facet);
        setStub({ where: "filters", text: `Removed ${label}`, label });
    };

    const stubFor = (where: Stub["where"]) =>
        liveStub && liveStub.where === where ? (
            <UndoStub
                key={liveStub.label}
                label={liveStub.text}
                onUndo={() => {
                    b.undo();
                    setStub(null);
                }}
                onExpire={() => setStub(null)}
            />
        ) : null;

    const facets = activeFacets(draft.filters);
    // Until the tree for these picks is in, every pin reads as outside them (the
    // index is empty): say nothing rather than something false.
    const pinsOut = b.ready ? derived.pinsOut.length : 0;
    // "(View)" opens the list the line is about: the pins when there are any.
    const view = draft.pins.length > 0 ? "pinned" : "removed";

    return (
        <div className={cn("text-sm", className)}>
            <dl className="divide-y divide-border/60">
                <Row term="Exam">
                    <div className="flex items-center justify-between gap-2">
                        <span className="py-[13px] font-medium leading-snug text-foreground">{derived.categoryLabel || "None yet"}</span>
                        {multiExam && step !== "exam" && (
                            <button type="button" className={LINK} onClick={() => onNavigate("exam")}>
                                Change
                            </button>
                        )}
                    </div>
                </Row>

                {step !== "exam" && !b.tree && (
                    // Before the first tree every pick reads as nothing and every
                    // count as 0 ("Everything in SSC MTS · 0"): hold the place instead (UX 5, Loading).
                    <Row term="Topics">
                        <span aria-hidden="true" data-testid="recipe-topics-loading" className="mt-3 block h-4 w-44 animate-pulse rounded-md bg-muted" />
                    </Row>
                )}

                {step !== "exam" && b.tree && (
                    <Row term="Topics">
                        {/* The count on its own muted line under the name, as on the section cards (UX 12 rule 2):
                            a long subject no longer wraps as "… and / Comprehension · 29 questions". */}
                        {derived.parts.length === 0 && emptied.length === 0 && (
                            <div className="py-[13px] leading-snug">
                                <p className="text-foreground">Everything in {derived.categoryLabel}</p>
                                <p className="text-[13px] tabular-nums text-muted-foreground">{plural(index.total, "question", "questions")}</p>
                            </div>
                        )}
                        {parts.map((part) => (
                            <div key={part.key} className="flex items-start justify-between gap-2">
                                <div className="min-w-0 py-[13px] leading-snug">
                                    <p className="break-words text-foreground">{partText(part)}</p>
                                    <p className="text-[13px] tabular-nums text-muted-foreground">{plural(part.n, "question", "questions")}</p>
                                </div>
                                <RemoveButton label={partText(part)} onClick={() => removePart(part)} />
                            </div>
                        ))}
                        {emptied.map((pick) => (
                            <div key={pick.mkey} className="flex items-start justify-between gap-2">
                                <p className="min-w-0 py-[13px] leading-snug text-muted-foreground">{pick.name} — none with these filters</p>
                                <RemoveButton label={pick.name} onClick={() => removeEmptied(pick)} />
                            </div>
                        ))}
                        {stubFor("topics")}
                    </Row>
                )}

                {step !== "exam" && (facets.length > 0 || liveStub?.where === "filters") && (
                    <Row term="Filters">
                        {facets.map((facet) => {
                            const label = filterLabel(facet, draft.filters, b.tree?.facets ?? null);
                            return (
                                <div key={facet} className="flex items-start justify-between gap-2">
                                    <p className="min-w-0 py-[13px] leading-snug text-foreground">{label}</p>
                                    <RemoveButton label={label} onClick={() => removeFilter(facet)} />
                                </div>
                            );
                        })}
                        {stubFor("filters")}
                    </Row>
                )}

                {(draft.pins.length > 0 || draft.removed.length > 0) && (
                    <div className="space-y-2 py-2.5">
                        <div className="flex items-center justify-between gap-2">
                            <p className="font-medium tabular-nums text-foreground">
                                {/* Only what there is: never "0 left out". */}
                                {keepTogether(
                                    [
                                        draft.pins.length > 0 ? `${fmtInt(draft.pins.length)} always included` : "",
                                        draft.removed.length > 0 ? `${fmtInt(draft.removed.length)} left out` : "",
                                    ]
                                        .filter(Boolean)
                                        .join(" · "),
                                )}
                            </p>
                            <button type="button" className={LINK} onClick={() => onNavigate("questions", view)}>
                                View
                            </button>
                        </div>
                        {pinsOut > 0 && (
                            <div className="flex flex-wrap items-center justify-between gap-x-2 rounded-lg bg-[hsl(38_92%_95%)] py-1 pl-3 pr-1 text-[13px] font-medium text-[hsl(38_92%_30%)]">
                                <p className="min-w-0 flex-1 py-1">
                                    {pinsOut === 1
                                        ? "1 question you chose to always include is outside your topics. It's still in your test."
                                        : `${fmtInt(pinsOut)} questions you chose to always include are outside your topics. They're still in your test.`}
                                </p>
                                <button
                                    type="button"
                                    className="h-11 shrink-0 rounded-xl px-3 text-[13px] font-semibold underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    onClick={() => onNavigate("questions", "pinned")}
                                >
                                    See them
                                </button>
                            </div>
                        )}
                    </div>
                )}

                {step === "setup" && (
                    <Row term="Size">
                        <p className="py-[13px] font-medium leading-snug tabular-nums text-foreground">
                            {plural(derived.n, "question", "questions")} · {derived.minutes == null ? "No timer" : `${fmtInt(derived.minutes)} min`} ·{" "}
                            {draft.mode === "practice" ? "Practice mode" : "Exam mode"}
                            {derived.sentSections ? ` · ${plural(derived.sentSections, "section", "sections")}` : ""}
                        </p>
                    </Row>
                )}
            </dl>

            {/* Only when there is something to start over from (a tick, a filter, a pin, a removal, a setting). */}
            {hasChanges(draft) && (
            <div className="pt-3">
                <button
                    type="button"
                    onClick={() => setAskStartOver(true)}
                    className="h-11 rounded-xl border border-input px-4 text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    Start over
                </button>
            </div>
            )}

            <AlertDialog open={askStartOver} onOpenChange={setAskStartOver}>
                <AlertDialogContent className="w-[calc(100%-2rem)] rounded-2xl">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Start over?</AlertDialogTitle>
                        <AlertDialogDescription>Everything you picked and set for this test will be cleared.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel className="h-11 rounded-xl hover:bg-background hover:text-foreground [@media(hover:hover)]:hover:bg-muted">Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            className="h-11 rounded-xl bg-[#6C3EF4] text-white hover:bg-[#5B2FE3]"
                            onClick={() => {
                                b.startOver();
                                setStub(null);
                            }}
                        >
                            Start over
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
};

export default RecipeList;
