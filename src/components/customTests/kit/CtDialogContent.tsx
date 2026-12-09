/**
 * CtDialogContent — shadcn's DialogContent with a 44 × 44 close button that
 * looks exactly like the 16 × 16 one (see targets.ts). Every custom-test
 * dialog with a ✕ should use it instead of DialogContent.
 */
import { forwardRef, type ComponentPropsWithoutRef, type ElementRef } from "react";
import { DialogContent } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { CLOSE_TARGET_44 } from "./targets";

export const CtDialogContent = forwardRef<ElementRef<typeof DialogContent>, ComponentPropsWithoutRef<typeof DialogContent>>(
    ({ className, ...props }, ref) => <DialogContent ref={ref} className={cn(CLOSE_TARGET_44, className)} {...props} />,
);
CtDialogContent.displayName = "CtDialogContent";

export default CtDialogContent;
