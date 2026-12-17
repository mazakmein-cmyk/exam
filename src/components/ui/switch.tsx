import * as React from "react";
import * as SwitchPrimitives from "@radix-ui/react-switch";

import { cn } from "@/lib/utils";

/**
 * Switch — with a "squash" press feel (UX pass, 2026-12-17).
 *
 * The whole control dips a hair while held (active:scale), and the thumb
 * squashes sideways — wider and shorter — on the way across, then springs
 * back to a circle on the far side. The spring easing is what sells the toggle
 * as a physical thing rather than a colour swap; the squash only shows while a
 * finger/pointer is down, so a keyboard toggle still just glides.
 *
 * Pure presentation: Radix owns the state, and every data-/aria- behaviour is
 * untouched. Under prefers-reduced-motion the squash and spring fall away to a
 * plain instant move.
 */
const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitives.Root>
>(({ className, ...props }, ref) => (
  <SwitchPrimitives.Root
    className={cn(
      "peer inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors data-[state=checked]:bg-primary data-[state=unchecked]:bg-input focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50",
      "transition-[background-color,transform] duration-200 active:scale-95 motion-reduce:transition-colors motion-reduce:active:scale-100",
      className,
    )}
    {...props}
    ref={ref}
  >
    <SwitchPrimitives.Thumb
      className={cn(
        "pointer-events-none block h-5 w-5 origin-center rounded-full bg-background shadow-lg ring-0",
        "transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] data-[state=checked]:translate-x-5 data-[state=unchecked]:translate-x-0",
        // The squash: held down, the thumb goes oval (wider, shorter); released,
        // the spring easing above rounds it out again.
        "active:scale-x-125 active:scale-y-90 motion-reduce:transition-none motion-reduce:active:scale-100",
      )}
    />
  </SwitchPrimitives.Root>
));
Switch.displayName = SwitchPrimitives.Root.displayName;

export { Switch };
