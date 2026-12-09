/**
 * TestSkeletons — the test page and the share landing before their one read
 * answers (UX 5, "Loading"): placeholders the size of what lands, so nothing
 * jumps. The kit has none of this shape; the pulse is ui/skeleton's, which
 * index.css stills under prefers-reduced-motion.
 */
import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const Frame = ({ className, children }: { className?: string; children: ReactNode }) => (
    <div role="status" aria-busy="true" className={cn("w-full", className)}>
        <span className="sr-only">Loading…</span>
        <div aria-hidden="true">{children}</div>
    </div>
);

/** Name, three meta lines, the two actions, the action row; results at the side from 768. */
export const TestPageSkeleton = ({ className }: { className?: string }) => (
    <Frame className={className}>
        <div className="grid max-w-[720px] gap-8 lg:max-w-none lg:grid-cols-12 lg:gap-10">
            <div className="space-y-4 lg:col-span-5">
                <Skeleton className="h-7 w-4/5" />
                <div className="space-y-2">
                    <Skeleton className="h-4 w-3/5" />
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-4 w-2/5" />
                </div>
                <Skeleton className="h-12 w-full rounded-xl" />
                <Skeleton className="h-11 w-full rounded-xl" />
                <div className="flex gap-2">
                    <Skeleton className="h-11 w-24 rounded-xl" />
                    <Skeleton className="h-11 flex-1 rounded-xl" />
                    <Skeleton className="h-11 w-11 rounded-xl" />
                </div>
            </div>
            <div className="space-y-3 lg:col-span-7">
                <Skeleton className="h-5 w-32" />
                <div className="divide-y divide-border/60 rounded-xl border border-border/60 bg-card">
                    {Array.from({ length: 3 }, (_, i) => (
                        <div key={i} className="flex min-h-14 items-center gap-3 px-4">
                            <Skeleton className="h-4 w-8" />
                            <Skeleton className="h-4 flex-1" />
                        </div>
                    ))}
                </div>
            </div>
        </div>
    </Frame>
);

/** The landing's heading, the card and its two buttons. */
export const ShareSkeleton = ({ className }: { className?: string }) => (
    <Frame className={className}>
        <div className="space-y-5">
            <Skeleton className="h-7 w-3/4" />
            <div className="space-y-3 rounded-2xl border border-border/60 bg-card p-5">
                <Skeleton className="h-5 w-4/5" />
                <Skeleton className="h-4 w-3/5" />
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
            </div>
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-12 w-full rounded-xl" />
            <Skeleton className="h-11 w-full rounded-xl" />
        </div>
    </Frame>
);
