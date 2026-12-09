/**
 * targets.ts — 44 px touch targets for the shadcn primitives custom tests
 * borrow, without editing src/components/ui (UX 8: targets ≥ 44 × 44).
 *
 * CLOSE_TARGET_44 goes on a DialogContent or SheetContent: their built-in ✕ is
 * the content's last child, a 16 × 16 button at right-4 top-4. This turns it
 * into a 44 × 44 box centred where the 16 px icon already was (24 px in from
 * the top and right edges), so it looks the same at rest and a thumb can hit
 * it. The first pictures measured "Close" at 16 × 16 in the Change mode or
 * time dialog.
 *
 *   <DialogContent className={cn(CLOSE_TARGET_44, "max-w-lg")}>
 *
 * Or use the kit's CtDialogContent, which is exactly that.
 */
export const CLOSE_TARGET_44 = [
    "[&>button:last-child]:right-0.5 [&>button:last-child]:top-0.5",
    "[&>button:last-child]:flex [&>button:last-child]:h-11 [&>button:last-child]:w-11",
    "[&>button:last-child]:items-center [&>button:last-child]:justify-center [&>button:last-child]:rounded-xl",
].join(" ");

/** The purple primary a StateCard ends with (the screen's one filled purple button). */
export const STATE_PRIMARY =
    "mt-6 h-12 w-full rounded-xl bg-[#6C3EF4] px-6 font-semibold text-white shadow-lg shadow-[#6C3EF4]/25 hover:bg-[#5B2FE3] sm:w-auto";

/**
 * The house's --accent is the brand purple, so shadcn's outline and ghost
 * buttons hover to a FILLED purple with white text — and a phone keeps :hover
 * on the button just tapped, so a tapped Share or Prev stayed a second purple
 * primary. These put the hover back to a quiet grey, and only where a pointer
 * really hovers. Add after the variant's classes (cn merges them).
 */
/**
 * Under prefers-reduced-motion a drawer appears and goes at once (UX 8:
 * instant swaps): vaul slides its content for 500 ms and fades its overlay
 * for 500 ms, from its own stylesheet and inline style. Goes on a
 * DrawerContent; the last part reaches the overlay drawn just before it.
 */
export const DRAWER_STILL =
    "motion-reduce:!animate-none motion-reduce:!transition-none motion-reduce:[[data-vaul-overlay]:has(+&)]:!animate-none motion-reduce:[[data-vaul-overlay]:has(+&)]:!transition-none";

export const OUTLINE_HOVER = "hover:bg-background hover:text-foreground [@media(hover:hover)]:hover:bg-muted";
export const GHOST_HOVER = "hover:bg-transparent hover:text-foreground [@media(hover:hover)]:hover:bg-muted";
