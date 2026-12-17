/**
 * PillGlide — a segmented control whose highlight *glides* from the old tab to
 * the tapped one instead of blinking into place (UX pass, 2026-12-17).
 *
 * Every option is a plain button; a single shared pill sits behind them and is
 * moved with a `transform` (compositor-only, no layout thrash) to cover whichever
 * option is selected. Measuring the active button's offset against the track is
 * what lets the pill land exactly, at any label width, after a resize, or when
 * the set of options changes.
 *
 * Presentation only: it calls `onChange(value)` on tap and draws `value` as
 * selected — the caller still owns the state and the filtering it drives. Under
 * prefers-reduced-motion the pill jumps rather than slides.
 *
 * <PillGlide
 *   value={filter}
 *   onChange={setFilter}
 *   options={[{ value: "all", label: "All", count: 12 }, …]}
 * />
 */
import * as React from "react";
import { cn } from "@/lib/utils";

export type PillGlideOption<T extends string> = {
  value: T;
  label: React.ReactNode;
  /** Optional trailing count, rendered in a muted tabular-nums span. */
  count?: number;
  "aria-label"?: string;
};

type PillGlideProps<T extends string> = {
  value: T;
  onChange: (value: T) => void;
  options: ReadonlyArray<PillGlideOption<T>>;
  className?: string;
  "aria-label"?: string;
};

export function PillGlide<T extends string>({
  value,
  onChange,
  options,
  className,
  "aria-label": ariaLabel,
}: PillGlideProps<T>) {
  const trackRef = React.useRef<HTMLDivElement | null>(null);
  const btnRefs = React.useRef<Map<T, HTMLButtonElement>>(new Map());
  // left/top/width/height are measured (not fixed) so the pill lands correctly
  // even when the options wrap onto a second row.
  const [pill, setPill] = React.useState<{
    left: number;
    top: number;
    width: number;
    height: number;
    ready: boolean;
  }>({ left: 0, top: 0, width: 0, height: 0, ready: false });

  const sync = React.useCallback(() => {
    const track = trackRef.current;
    const active = btnRefs.current.get(value);
    if (!track || !active) return;
    const t = track.getBoundingClientRect();
    const a = active.getBoundingClientRect();
    setPill({ left: a.left - t.left, top: a.top - t.top, width: a.width, height: a.height, ready: true });
  }, [value]);

  // Re-measure when the selection or option set changes, and whenever the track
  // resizes (font load, wrap, container width).
  React.useLayoutEffect(() => {
    sync();
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(sync);
    ro.observe(track);
    return () => ro.disconnect();
  }, [sync, options.length]);

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        "relative inline-flex w-fit items-center gap-1 rounded-xl border border-border/50 bg-muted/50 p-1",
        className,
      )}
    >
      {/* The one gliding highlight. Hidden until measured so it never flashes at 0,0. */}
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute left-0 top-0 rounded-lg border border-border/60 bg-background shadow-sm",
          "transition-[transform,width,height,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
          pill.ready ? "opacity-100" : "opacity-0",
        )}
        style={{
          width: pill.width,
          height: pill.height,
          transform: `translate(${pill.left}px, ${pill.top}px)`,
        }}
      />
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              if (el) btnRefs.current.set(opt.value, el);
              else btnRefs.current.delete(opt.value);
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-label={opt["aria-label"]}
            onClick={() => onChange(opt.value)}
            className={cn(
              "relative z-10 flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors duration-200",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
              selected ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {opt.label}
            {opt.count !== undefined && (
              <span className="text-xs text-muted-foreground tabular-nums">{opt.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
