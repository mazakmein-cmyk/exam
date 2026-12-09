/**
 * SwitchRow — a shadcn Switch with its words, the whole row one target.
 *
 *   Split into sections                    (  ●)
 *   One section per subject.
 *
 * The Switch itself stays 44 × 24 (it looks as it does everywhere in the
 * house); the row is a <label> at least 44 px tall around it, so a tap on the
 * words or anywhere on the line flips it (UX 8: targets ≥ 44 × 44). A label's
 * click reaches the switch button inside it once, and a tap on the switch
 * itself is not doubled.
 */
import { useId, type ReactNode } from "react";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

export type SwitchRowProps = {
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
    /** The words: "Split into sections". */
    label: ReactNode;
    /** A muted line under the words. */
    description?: ReactNode;
    disabled?: boolean;
    id?: string;
    className?: string;
};

export const SwitchRow = ({ checked, onCheckedChange, label, description, disabled = false, id, className }: SwitchRowProps) => {
    const autoId = useId();
    const switchId = id ?? autoId;
    const descriptionId = `${switchId}-about`;
    return (
        <label
            htmlFor={switchId}
            className={cn(
                "flex min-h-11 items-center justify-between gap-4 rounded-lg py-1",
                disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
                className,
            )}
        >
            <span className="min-w-0">
                <span className="block text-sm font-semibold text-foreground">{label}</span>
                {description && (
                    <span id={descriptionId} className="mt-0.5 block text-[13px] leading-snug text-muted-foreground [text-wrap:pretty]">
                        {description}
                    </span>
                )}
            </span>
            <Switch
                id={switchId}
                checked={checked}
                onCheckedChange={onCheckedChange}
                disabled={disabled}
                aria-describedby={description ? descriptionId : undefined}
            />
        </label>
    );
};

export default SwitchRow;
