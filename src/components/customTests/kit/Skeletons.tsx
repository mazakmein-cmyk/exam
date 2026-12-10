/**
 * Skeletons — placeholders the size of what they stand in for (UX 5,
 * "Loading"), so nothing jumps when the content lands and the screen reads as
 * "coming" rather than "broken". No spinners: the spec keeps those for the
 * Start and Check buttons only.
 *
 *   HubSkeleton     heading + its line + the fact + Build button + 5 ready-made rows + 2 test cards
 *   TreeSkeleton    search and Filters on one row + Everything + 4 subject rows with count pills
 *   ListSkeleton    5 question rows of 3 lines (the screen keeps its real pager)
 *   RunnerSkeleton  question block + 4 option bars
 *   ResultSkeleton  three tiles, the two summary lines, the actions, topic bars
 *
 * The shimmer is ui/skeleton's animate-pulse, which index.css already stills
 * under prefers-reduced-motion. Each says "Loading…" once to a screen reader.
 */
import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type SkeletonProps = { className?: string };

const Frame = ({ className, children }: { className?: string; children: ReactNode }) => (
    <div role="status" aria-busy="true" className={cn("w-full", className)}>
        <span className="sr-only">Loading…</span>
        <div aria-hidden="true">{children}</div>
    </div>
);

/** The hub before the bank and the list arrive (UX 3.1 / 3.2). */
export const HubSkeleton = ({ className }: SkeletonProps) => (
    <Frame className={className}>
        <div className="space-y-4">
            {/* The start block as it is drawn: a heading, its line, the bank's fact, the button. */}
            <div className="space-y-2.5">
                <Skeleton className="h-7 w-3/5 max-w-[14rem]" />
                <Skeleton className="h-4 w-full max-w-sm" />
                <Skeleton className="h-4 w-2/3 max-w-xs" />
            </div>
            <Skeleton className="h-12 w-full rounded-xl" />
            <Skeleton className="mt-2 h-3.5 w-40" />
            <div className="divide-y divide-border/60 rounded-xl border border-border/60 bg-card">
                {Array.from({ length: 5 }, (_, i) => (
                    <div key={i} className="flex min-h-14 items-center justify-between gap-4 px-4 py-3">
                        <div className="flex-1 space-y-2">
                            <Skeleton className="h-4 w-3/5" />
                            <Skeleton className="h-3 w-2/5" />
                        </div>
                        <Skeleton className="h-4 w-4 rounded-sm" />
                    </div>
                ))}
            </div>
            <div className="grid gap-4 pt-2 md:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 2 }, (_, i) => (
                    <div key={i} className="space-y-3 rounded-xl border border-border/60 bg-card p-4">
                        <Skeleton className="h-5 w-4/5" />
                        <Skeleton className="h-3.5 w-3/5" />
                        <Skeleton className="h-3.5 w-1/2" />
                        <div className="grid grid-cols-2 gap-2 pt-1">
                            <Skeleton className="h-11 rounded-xl" />
                            <Skeleton className="h-11 rounded-xl" />
                        </div>
                    </div>
                ))}
            </div>
        </div>
    </Frame>
);

/** Step 1's tree while custom_test_tree is on its way (UX 3.5). */
export const TreeSkeleton = ({ className }: SkeletonProps) => (
    <Frame className={className}>
        <div className="space-y-3">
            {/* Search and Filters share one row. */}
            <div className="flex gap-2">
                <Skeleton className="h-11 min-w-0 flex-1 rounded-xl" />
                <Skeleton className="h-11 w-28 shrink-0 rounded-xl" />
            </div>
            <div className="divide-y divide-border/60">
                {Array.from({ length: 5 }, (_, i) => (
                    <div key={i} className="flex min-h-14 items-center gap-3 py-2">
                        <Skeleton className="h-5 w-5 shrink-0 rounded-[5px]" />
                        <div className="flex-1 space-y-1.5">
                            <Skeleton className={cn("h-4", i === 0 ? "w-1/2" : "w-3/4")} />
                            {i > 0 && <Skeleton className="h-3 w-20" />}
                        </div>
                        <Skeleton className="h-6 w-12 shrink-0 rounded-full" />
                    </div>
                ))}
            </div>
        </div>
    </Frame>
);

/** A page of question rows, or of review rows (UX 3.7, 3.16). */
export const ListSkeleton = ({ className, rows = 5 }: SkeletonProps & { rows?: number }) => (
    <Frame className={className}>
        <div className="divide-y divide-border/60 rounded-xl border border-border/60 bg-card">
            {Array.from({ length: rows }, (_, i) => (
                <div key={i} className="flex gap-3 p-3">
                    <Skeleton className="h-4 w-6 shrink-0" />
                    <div className="min-w-0 flex-1 space-y-2">
                        <Skeleton className="h-4 w-full" />
                        <Skeleton className="h-4 w-5/6" />
                        <Skeleton className="h-3 w-2/5" />
                    </div>
                    <div className="flex shrink-0 flex-col gap-2">
                        <Skeleton className="h-11 w-14 rounded-lg" />
                        <Skeleton className="h-11 w-14 rounded-lg" />
                    </div>
                </div>
            ))}
        </div>
    </Frame>
);

/** The runner's question before custom_test_start answers (UX 3.12). */
export const RunnerSkeleton = ({ className }: SkeletonProps) => (
    <Frame className={className}>
        <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
                <Skeleton className="h-4 w-40" />
                <div className="flex gap-2">
                    <Skeleton className="h-11 w-20 rounded-xl" />
                    <Skeleton className="h-11 w-20 rounded-xl" />
                </div>
            </div>
            <div className="space-y-2.5 rounded-xl border border-border/60 bg-card p-4">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-11/12" />
                <Skeleton className="h-4 w-3/5" />
            </div>
            <div className="space-y-2.5">
                {Array.from({ length: 4 }, (_, i) => (
                    <div key={i} className="flex min-h-[52px] items-center gap-3 rounded-xl border border-border/60 bg-card px-3">
                        <Skeleton className="h-7 w-7 shrink-0 rounded-full" />
                        <Skeleton className={cn("h-4", ["w-1/2", "w-2/3", "w-2/5", "w-3/5"][i])} />
                    </div>
                ))}
            </div>
        </div>
    </Frame>
);

/** The result page before custom_test_result answers (UX 3.15). */
export const ResultSkeleton = ({ className }: SkeletonProps) => (
    <Frame className={className}>
        <div className="space-y-4">
            <Skeleton className="h-6 w-3/4 max-w-sm" />
            <div className="grid grid-cols-3 gap-2 sm:gap-3">
                {Array.from({ length: 3 }, (_, i) => (
                    <Skeleton key={i} className="h-[92px] rounded-xl" />
                ))}
            </div>
            <div className="space-y-2">
                <Skeleton className="h-4 w-3/5" />
                <Skeleton className="h-4 w-1/2" />
            </div>
            <div className="space-y-2">
                {Array.from({ length: 3 }, (_, i) => (
                    <Skeleton key={i} className="h-11 w-full rounded-xl" />
                ))}
            </div>
            <Skeleton className="mt-2 h-5 w-40" />
            {Array.from({ length: 4 }, (_, i) => (
                <div key={i} className="flex items-center gap-3">
                    <Skeleton className="h-4 flex-1" />
                    <Skeleton className="h-2.5 w-24 rounded-full" />
                </div>
            ))}
        </div>
    </Frame>
);
