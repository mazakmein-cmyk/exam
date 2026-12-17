/**
 * HoldToConfirm — press and *hold* to commit an irreversible action (UX pass,
 * 2026-12-17).
 *
 * A single tap can't fire this: the button fills left-to-right while held, and
 * only calls `onConfirm` once the fill completes. Let go early and it drains
 * back to empty, nothing happens. It's for the one button behind a point of no
 * return — submitting a paper, deleting an exam — where an accidental click is
 * the failure we're guarding against, not the thing we want to make faster.
 *
 * The fill is driven straight on the DOM node inside a rAF loop, so the hold
 * costs no React re-renders; only the three phases (idle → holding → done) touch
 * state. Keyboard holds work too: hold Space/Enter, release to cancel.
 *
 * Flow-neutral: it wraps whatever `onConfirm` you'd have put on a normal click.
 * Under prefers-reduced-motion the fill still tracks the hold (it's feedback,
 * not decoration) but without the spring-back flourish.
 */
import * as React from "react";
import { cn } from "@/lib/utils";

type HoldToConfirmProps = {
  onConfirm: () => void;
  children: React.ReactNode;
  /** How long the hold must last, ms. Default 700. */
  duration?: number;
  disabled?: boolean;
  className?: string;
  /** Tint of the filling bar; defaults to a translucent white for dark buttons. */
  fillClassName?: string;
  "aria-label"?: string;
};

export function HoldToConfirm({
  onConfirm,
  children,
  duration = 700,
  disabled = false,
  className,
  fillClassName,
  "aria-label": ariaLabel,
}: HoldToConfirmProps) {
  const fillRef = React.useRef<HTMLSpanElement | null>(null);
  const rafRef = React.useRef<number | null>(null);
  const startRef = React.useRef<number>(0);
  const holdingRef = React.useRef(false);
  const firedRef = React.useRef(false);
  const [holding, setHolding] = React.useState(false);

  const setFill = (p: number) => {
    const el = fillRef.current;
    if (el) el.style.transform = `scaleX(${p})`;
  };

  const stop = React.useCallback((cancelled: boolean) => {
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    holdingRef.current = false;
    setHolding(false);
    if (cancelled) {
      // Quick drain back to empty.
      const el = fillRef.current;
      if (el) {
        el.style.transition = "transform 180ms ease-out";
        setFill(0);
        window.setTimeout(() => {
          if (el) el.style.transition = "";
        }, 200);
      }
    } else {
      setFill(0);
    }
  }, []);

  const tick = React.useCallback(
    (now: number) => {
      if (!holdingRef.current) return;
      const elapsed = now - startRef.current;
      const p = Math.min(1, elapsed / duration);
      setFill(p);
      if (p >= 1) {
        if (!firedRef.current) {
          firedRef.current = true;
          stop(false);
          onConfirm();
        }
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    },
    [duration, onConfirm, stop],
  );

  const start = React.useCallback(() => {
    if (disabled || holdingRef.current || firedRef.current) return;
    holdingRef.current = true;
    setHolding(true);
    startRef.current = performance.now();
    const el = fillRef.current;
    if (el) el.style.transition = "";
    rafRef.current = requestAnimationFrame(tick);
  }, [disabled, tick]);

  const cancel = React.useCallback(() => {
    if (!holdingRef.current) return;
    stop(true);
  }, [stop]);

  React.useEffect(() => {
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={ariaLabel}
      aria-describedby={undefined}
      className={cn(
        "relative inline-flex h-11 select-none items-center justify-center overflow-hidden rounded-xl px-5 text-sm font-semibold",
        "ring-offset-background transition-[transform,box-shadow] duration-150 active:scale-[0.98]",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        "disabled:pointer-events-none disabled:opacity-50 motion-reduce:active:scale-100",
        className,
      )}
      onPointerDown={(e) => {
        // Primary button / touch / pen only; keep holding as the pointer leaves.
        if (e.button !== 0 && e.pointerType === "mouse") return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        start();
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onPointerLeave={cancel}
      onKeyDown={(e) => {
        if ((e.key === " " || e.key === "Enter") && !e.repeat) {
          e.preventDefault();
          start();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          cancel();
        }
      }}
      onBlur={cancel}
    >
      {/* The filling bar. transform-origin left so it grows rightward. */}
      <span
        ref={fillRef}
        aria-hidden
        className={cn(
          "absolute inset-0 origin-left scale-x-0 rounded-xl",
          fillClassName ?? "bg-white/25",
        )}
        style={{ transform: "scaleX(0)" }}
      />
      <span className="relative z-10 inline-flex items-center gap-2">{children}</span>
      {/* Hint, swapped while held, read once by AT. */}
      <span className="sr-only" aria-live="polite">
        {holding ? "Keep holding to confirm" : "Press and hold to confirm"}
      </span>
    </button>
  );
}
