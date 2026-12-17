/**
 * SkeletonHandoff — the loading skeleton doesn't just vanish, it *hands off* to
 * the real content (UX pass, 2026-12-17).
 *
 * When `loading` flips false the skeleton fades out and the real content rises
 * in over it, so the eye follows one continuous shape settling into place instead
 * of a placeholder blinking out and a fresh block blinking in. The skeleton you
 * pass should echo the final layout — same rough heights and grid — so the
 * handoff lands where the content will actually be.
 *
 *   <SkeletonHandoff loading={loading} skeleton={<CardGridSkeleton />}>
 *     <CardGrid …/>
 *   </SkeletonHandoff>
 *
 * Presentation only: it renders the skeleton or the children, never changes what
 * either is. Under prefers-reduced-motion the swap is instant.
 */
import * as React from "react";
import { cn } from "@/lib/utils";

type SkeletonHandoffProps = {
  loading: boolean;
  skeleton: React.ReactNode;
  children: React.ReactNode;
  className?: string;
};

export function SkeletonHandoff({ loading, skeleton, children, className }: SkeletonHandoffProps) {
  // Keep the skeleton mounted for one fade-out frame after loading ends, so the
  // crossfade has something to fade from.
  const [showSkeleton, setShowSkeleton] = React.useState(loading);

  React.useEffect(() => {
    if (loading) {
      setShowSkeleton(true);
      return;
    }
    const id = window.setTimeout(() => setShowSkeleton(false), 260);
    return () => window.clearTimeout(id);
  }, [loading]);

  if (loading || showSkeleton) {
    return (
      <div
        className={cn(
          "transition-opacity duration-200 motion-reduce:transition-none",
          loading ? "opacity-100" : "opacity-0",
          className,
        )}
        aria-busy="true"
      >
        {skeleton}
      </div>
    );
  }

  return (
    <div className={cn("handoff-in", className)}>{children}</div>
  );
}
