/**
 * ProgressButton — a button that *becomes* a progress bar while its action runs
 * (UX pass, 2026-12-17).
 *
 * The moment it's pressed it takes over its own feedback: a sweeping bar for work
 * of unknown length, or a filling bar when the caller hands it a 0→1 `progress`.
 * It can't be pressed twice — the second press has nothing to land on — which is
 * exactly what you want on a button that fires a network call.
 *
 * Give it an async `onClick` and it manages its own busy state from the returned
 * promise (so the button alone knows it's working, no extra state in the page).
 * Or drive `busy`/`progress` from outside. It reuses the app's buttonVariants, so
 * it drops in wherever a <Button> was and looks identical at rest.
 *
 * Flow-neutral: same handler, same result — only the waiting is now visible.
 * Honours prefers-reduced-motion (the sweep holds still).
 */
import * as React from "react";
import { type VariantProps } from "class-variance-authority";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type ProgressButtonProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> &
  VariantProps<typeof buttonVariants> & {
    onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void | Promise<unknown>;
    /** Controlled busy; omit to let an async onClick drive it. */
    busy?: boolean;
    /** 0–1 for a determinate fill; omit for an indeterminate sweep while busy. */
    progress?: number;
    /** Shown in place of children while busy (e.g. "Starting…"). */
    busyLabel?: React.ReactNode;
  };

export const ProgressButton = React.forwardRef<HTMLButtonElement, ProgressButtonProps>(
  (
    { className, variant, size, onClick, busy, progress, busyLabel, children, disabled, ...props },
    ref,
  ) => {
    const [autoBusy, setAutoBusy] = React.useState(false);
    const mounted = React.useRef(true);
    React.useEffect(() => () => void (mounted.current = false), []);

    const isBusy = busy ?? autoBusy;
    const determinate = typeof progress === "number";

    const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
      if (isBusy || disabled) return;
      const result = onClick?.(e);
      // When the handler is async and we're not externally controlled, own the
      // busy state until it settles.
      if (busy === undefined && result && typeof (result as Promise<unknown>).then === "function") {
        setAutoBusy(true);
        (result as Promise<unknown>).finally(() => {
          if (mounted.current) setAutoBusy(false);
        });
      }
    };

    return (
      <button
        ref={ref}
        onClick={handleClick}
        disabled={disabled}
        aria-busy={isBusy || undefined}
        className={cn(
          buttonVariants({ variant, size }),
          "relative overflow-hidden",
          // While busy we paint our own progress, so keep the button at full
          // strength (not the disabled dim) but swallow further clicks.
          isBusy && "pointer-events-none cursor-progress",
          className,
        )}
        {...props}
      >
        {/* The progress layer — only painted while busy. */}
        {isBusy && (
          <span aria-hidden className="absolute inset-0 overflow-hidden rounded-[inherit]">
            <span className="absolute inset-0 bg-white/10" />
            {determinate ? (
              <span
                className="absolute inset-y-0 left-0 bg-white/30 transition-[width] duration-300 ease-out"
                style={{ width: `${Math.max(0, Math.min(1, progress!)) * 100}%` }}
              />
            ) : (
              <span className="progress-sweep absolute inset-y-0 left-0 w-2/5 bg-gradient-to-r from-transparent via-white/35 to-transparent" />
            )}
          </span>
        )}
        <span className={cn("relative z-10 inline-flex items-center gap-2", isBusy && "opacity-95")}>
          {isBusy ? busyLabel ?? children : children}
        </span>
      </button>
    );
  },
);
ProgressButton.displayName = "ProgressButton";
