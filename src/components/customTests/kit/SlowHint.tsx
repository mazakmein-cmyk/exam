/**
 * SlowHint — the line under a skeleton that has been showing too long
 * (UX 5, "Slow"): after 8 s of loading, "Still loading — your connection seems
 * slow." with Try again. Nothing before that: a skeleton that resolves in two
 * seconds should never flash an apology.
 *
 * Try again restarts the wait, so a retry that is itself slow earns the line
 * again rather than leaving a stale one up.
 */
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { OUTLINE_HOVER } from "./targets";

export type SlowHintProps = {
    loading: boolean;
    onRetry: () => void;
    /** Milliseconds before the line shows. */
    delay?: number;
    className?: string;
};

const SlowHint = ({ loading, onRetry, delay = 8000, className }: SlowHintProps) => {
    const [slow, setSlow] = useState(false);
    const [round, setRound] = useState(0);

    useEffect(() => {
        setSlow(false);
        if (!loading) return;
        const timer = setTimeout(() => setSlow(true), delay);
        return () => clearTimeout(timer);
    }, [loading, delay, round]);

    if (!loading || !slow) return null;

    return (
        <div
            role="status"
            className={cn(
                "flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/60 bg-card px-4 py-3",
                className,
            )}
        >
            <p className="text-sm text-muted-foreground">Still loading — your connection seems slow.</p>
            <Button
                type="button"
                variant="outline"
                className={cn("h-11 rounded-xl", OUTLINE_HOVER)}
                onClick={() => {
                    setRound((r) => r + 1);
                    onRetry();
                }}
            >
                Try again
            </Button>
        </div>
    );
};

export default SlowHint;
