/**
 * Small look-alikes of the admin console's file-local helpers (Panel,
 * EmptyState, ListSkeleton, SegmentedControl, SearchInput — same class
 * strings as src/pages/AdminDashboard.tsx, which deliberately exports none of
 * them), plus the pieces the Topics panel adds: tones and icon tiles, a level
 * badge, chips, quiet icon actions with tooltips, key hints, a selection box,
 * an inline error and a confirm dialog.
 */
import type { ReactNode } from "react";
import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import { AlertCircle, Check, Loader2, Minus, Search, X, type LucideIcon } from "lucide-react";
import { formatDistanceToNowStrict } from "date-fns";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export const formatCount = (value: number | null | undefined) =>
    value == null || !Number.isFinite(Number(value)) ? "—" : Number(value).toLocaleString("en-IN");

export const timeAgo = (iso: string | null | undefined) => {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    return `${formatDistanceToNowStrict(d)} ${d.getTime() > Date.now() ? "from now" : "ago"}`;
};

/** "in 20 hours" for a time ahead; "3 minutes ago" for one already passed. */
export const timeUntil = (iso: string | null | undefined) => {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    return d.getTime() > Date.now() ? `in ${formatDistanceToNowStrict(d)}` : timeAgo(iso);
};

export const plural = (n: number, one: string, many = `${one}s`) => `${formatCount(n)} ${n === 1 ? one : many}`;

/**
 * The server cuts snippets at a fixed length (`left(…, 240)`), mid-word. End
 * on the last whole word and show that it goes on.
 */
export const tidySample = (text: string | null | undefined, cut: number) => {
    const t = (text ?? "").trim();
    if (t.length < cut) return t;
    const space = t.lastIndexOf(" ");
    const kept = space > cut * 0.6 ? t.slice(0, space) : t;
    return `${kept.replace(/[\s,;:–—-]+$/u, "")}…`;
};

export const LEVEL_LABEL: Record<number, string> = { 1: "Exam", 2: "Subject", 3: "Chapter", 4: "Topic" };

/* ── Tones ──────────────────────────────────────────────────────────────── */

export type Tone = "neutral" | "violet" | "amber" | "rose" | "emerald" | "blue";

/** Icon tiles — the console's MetricGroup header tiles. */
const TILE: Record<Tone, string> = {
    neutral: "bg-muted text-muted-foreground",
    violet: "bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-300",
    amber: "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300",
    rose: "bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300",
    emerald: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300",
    blue: "bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300",
};

/** Count badges — tinted where the number asks for attention. */
const COUNT: Record<Tone, string> = {
    neutral: "bg-foreground/[0.07] text-muted-foreground",
    violet: "bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
    amber: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
    rose: "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
    emerald: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
    blue: "bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
};

const CHIP: Record<Tone, string> = {
    neutral: "bg-muted text-muted-foreground ring-border/70",
    violet: "bg-violet-50 text-violet-700 ring-violet-600/15 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-400/20",
    amber: "bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/20",
    rose: "bg-rose-50 text-rose-700 ring-rose-600/15 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-400/20",
    emerald: "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20",
    blue: "bg-blue-50 text-blue-700 ring-blue-600/15 dark:bg-blue-500/10 dark:text-blue-300 dark:ring-blue-400/20",
};

export const DOT: Record<Tone, string> = {
    neutral: "bg-muted-foreground/50",
    violet: "bg-violet-500",
    amber: "bg-amber-500",
    rose: "bg-rose-500",
    emerald: "bg-emerald-500",
    blue: "bg-blue-500",
};

export const IconTile = ({ icon: Icon, tone = "neutral", size = "md", className }: { icon: LucideIcon; tone?: Tone; size?: "md" | "lg"; className?: string }) => (
    <span className={cn("flex shrink-0 items-center justify-center", size === "lg" ? "h-11 w-11 rounded-xl" : "h-8 w-8 rounded-lg", TILE[tone], className)}>
        <Icon className={size === "lg" ? "h-5 w-5" : "h-4 w-4"} />
    </span>
);

export const CountBadge = ({ value, tone = "neutral", className }: { value: number; tone?: Tone; className?: string }) => (
    <span className={cn("inline-flex min-w-[1.25rem] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold leading-[18px] tabular-nums", COUNT[tone], className)}>
        {formatCount(value)}
    </span>
);

export const Chip = ({ children, tone = "neutral", icon: Icon, title, className }: { children: ReactNode; tone?: Tone; icon?: LucideIcon; title?: string; className?: string }) => (
    <span title={title} className={cn("inline-flex max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium leading-4 ring-1 ring-inset", CHIP[tone], className)}>
        {Icon && <Icon className="h-3 w-3 shrink-0" />}
        <span className="min-w-0 truncate">{children}</span>
    </span>
);

export const StatusDot = ({ tone, pulse }: { tone: Tone; pulse?: boolean }) => (
    <span className="relative flex h-2.5 w-2.5 shrink-0">
        {pulse && <span className={cn("absolute inline-flex h-full w-full animate-ping rounded-full opacity-60", DOT[tone])} />}
        <span className={cn("relative inline-flex h-2.5 w-2.5 rounded-full", DOT[tone])} />
    </span>
);

/* ── Panels ─────────────────────────────────────────────────────────────── */

export const Panel = ({ className, children }: { className?: string; children: ReactNode }) => (
    <section className={cn("rounded-2xl border border-border/70 bg-card shadow-xs", className)}>{children}</section>
);

export const PanelHeader = ({ icon, tone = "neutral", title, count, description, actions }: {
    icon?: LucideIcon;
    tone?: Tone;
    title: string;
    count?: number;
    description?: ReactNode;
    actions?: ReactNode;
}) => (
    <div className="flex flex-col gap-3 border-b border-border/60 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="flex min-w-0 items-start gap-3">
            {icon && <IconTile icon={icon} tone={tone} className="mt-0.5" />}
            <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold tracking-tight text-foreground">{title}</h2>
                    {count !== undefined && count > 0 && <CountBadge value={count} tone={tone} />}
                </div>
                {description && <p className="mt-0.5 max-w-2xl text-xs leading-relaxed text-muted-foreground sm:text-[13px]">{description}</p>}
            </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 sm:shrink-0">{actions}</div>}
    </div>
);

export const EmptyState = ({ icon: Icon, tone = "neutral", title, description, action }: { icon: LucideIcon; tone?: Tone; title: string; description?: ReactNode; action?: ReactNode }) => (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
        <IconTile icon={Icon} tone={tone} size="lg" className="mb-3" />
        <p className="font-medium text-foreground">{title}</p>
        {description && <div className="mt-1 max-w-md text-sm text-muted-foreground [overflow-wrap:anywhere]">{description}</div>}
        {action && <div className="mt-4">{action}</div>}
    </div>
);

export const ListSkeleton = ({ rows = 6 }: { rows?: number }) => (
    <div className="divide-y divide-border/60">
        {Array.from({ length: rows }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-4">
                <Skeleton className="h-9 w-9 rounded-full" />
                <div className="flex-1 space-y-2">
                    <Skeleton className="h-3.5 w-2/5" />
                    <Skeleton className="h-3 w-1/4" />
                </div>
                <Skeleton className="hidden h-6 w-20 sm:block" />
            </div>
        ))}
    </div>
);

/* ── Controls ───────────────────────────────────────────────────────────── */

/** Toggle buttons rather than a radiogroup, like the console's own. */
export function SegmentedControl<T extends string>({ value, onChange, options, label, className }: {
    value: T;
    onChange: (value: NoInfer<T>) => void;
    options: { value: NoInfer<T>; label: string; count?: number; icon?: LucideIcon; tone?: Tone }[];
    label: string;
    className?: string;
}) {
    return (
        <div role="group" aria-label={label} className={cn("inline-flex items-center gap-0.5 rounded-xl border border-border/60 bg-muted/50 p-1", className)}>
            {options.map(option => {
                const selected = option.value === value;
                const Icon = option.icon;
                return (
                    <button
                        key={option.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => onChange(option.value)}
                        className={cn(
                            "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-3 sm:text-sm",
                            selected ? "bg-background text-foreground shadow-sm ring-1 ring-border/60" : "text-muted-foreground hover:bg-background/60 hover:text-foreground"
                        )}
                    >
                        {Icon && <Icon className={cn("h-3.5 w-3.5 shrink-0", selected ? "text-primary" : "opacity-70")} />}
                        {option.label}
                        {option.count !== undefined && option.count > 0 && (
                            <CountBadge value={option.count} tone={option.tone ?? "neutral"} />
                        )}
                    </button>
                );
            })}
        </div>
    );
}

export const SearchInput = ({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) => (
    <div className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            aria-label={placeholder}
            className="h-10 bg-background pl-9 pr-9"
        />
        {value && (
            <button
                type="button"
                onClick={() => onChange("")}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
                <X className="h-3.5 w-3.5" />
            </button>
        )}
    </div>
);

/** A key hint. Hidden from assistive tech: the button carries aria-keyshortcuts. */
export const Kbd = ({ children, className }: { children: ReactNode; className?: string }) => (
    <kbd
        aria-hidden="true"
        className={cn(
            "pointer-events-none hidden h-[18px] min-w-[18px] select-none items-center justify-center rounded border border-border bg-muted px-1 font-sans text-[10px] font-semibold uppercase leading-none text-muted-foreground sm:inline-flex",
            className
        )}
    >
        {children}
    </kbd>
);

/**
 * A quiet icon button with a tooltip. The label is in the button as sr-only
 * text, so it is both the accessible name and what a test finds.
 */
export const IconAction = ({ label, icon: Icon, onClick, disabled, busy, danger, shortcut, className }: {
    label: string;
    icon: LucideIcon;
    onClick: () => void;
    disabled?: boolean;
    busy?: boolean;
    danger?: boolean;
    shortcut?: string;
    className?: string;
}) => (
    <Tooltip>
        <TooltipTrigger asChild>
            <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={onClick}
                disabled={disabled}
                className={cn(
                    "h-8 w-8 shrink-0 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground",
                    danger && "hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10",
                    className
                )}
            >
                {busy ? <Loader2 className="animate-spin" /> : <Icon />}
                <span className="sr-only">{label}</span>
            </Button>
        </TooltipTrigger>
        <TooltipContent side="top" className="flex items-center gap-2 px-2 py-1 text-xs">
            {label}
            {shortcut && <Kbd className="inline-flex">{shortcut}</Kbd>}
        </TooltipContent>
    </Tooltip>
);

/** A checkbox whose mixed state draws a minus (the shared one draws a tick for both). */
export const SelectBox = ({ checked, onChange, label, className }: {
    checked: boolean | "indeterminate";
    onChange: (checked: boolean) => void;
    label: string;
    className?: string;
}) => (
    <CheckboxPrimitive.Root
        checked={checked}
        onCheckedChange={(v) => onChange(v === true)}
        aria-label={label}
        className={cn(
            "peer flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border border-muted-foreground/40 bg-background transition-colors hover:border-primary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-foreground",
            className
        )}
    >
        <CheckboxPrimitive.Indicator className="flex items-center justify-center">
            {checked === "indeterminate" ? <Minus className="h-3 w-3" strokeWidth={3} /> : <Check className="h-3 w-3" strokeWidth={3} />}
        </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
);

/* ── Badges ─────────────────────────────────────────────────────────────── */

const LEVEL_TONE: Record<number, string> = {
    1: "bg-foreground/[0.06] text-foreground/70 ring-border",
    2: "bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-400/20",
    3: "bg-violet-50 text-violet-700 ring-violet-600/15 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-400/20",
    4: "bg-muted text-muted-foreground ring-border",
};

export const LevelBadge = ({ level }: { level: number }) => (
    <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase leading-3 tracking-wide ring-1 ring-inset", LEVEL_TONE[level] ?? LEVEL_TONE[4])}>
        {LEVEL_LABEL[level] ?? `Level ${level}`}
    </span>
);

export const PendingBadge = () => (
    <span
        className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold uppercase leading-3 tracking-wide text-amber-700 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300"
        title="Added by the AI, not reviewed yet. Already in use."
    >
        New
    </span>
);

export const CountPill = ({ value, title }: { value: number; title?: string }) => (
    <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground" title={title}>
        {formatCount(value)}
    </span>
);

export const InlineError = ({ children }: { children: ReactNode }) => (
    <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm font-medium text-destructive [overflow-wrap:anywhere]">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="min-w-0">{children}</div>
    </div>
);

/** A confirm-first dialog. `onConfirm` receives nothing: callers close over their own target. */
export const ConfirmDialog = ({ open, onOpenChange, title, description, confirmLabel, destructive = true, onConfirm }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    description: ReactNode;
    confirmLabel: string;
    destructive?: boolean;
    onConfirm: () => void;
}) => (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
        <AlertDialogContent className="w-[calc(100vw-2rem)] rounded-2xl sm:w-full">
            <AlertDialogHeader>
                <AlertDialogTitle>{title}</AlertDialogTitle>
                <AlertDialogDescription asChild>
                    <div className="space-y-2 [overflow-wrap:anywhere]">{description}</div>
                </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="gap-2 sm:gap-0">
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                    onClick={onConfirm}
                    className={destructive ? "bg-red-600 hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none" : undefined}
                >
                    {confirmLabel}
                </AlertDialogAction>
            </AlertDialogFooter>
        </AlertDialogContent>
    </AlertDialog>
);
