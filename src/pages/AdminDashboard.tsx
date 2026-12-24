import { Component, useState, useEffect, useRef, useMemo, lazy, Suspense, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { renderMathInHtml, renderMathInRichText } from "@/lib/renderMath";
import { optionMatchKey } from "@/lib/richText";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip as HintTooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { toast } from "sonner";
// The admin console (this page and the lazily loaded panels under
// components/admin) is the ONLY caller of sonner toasts, so the sonner
// <Toaster> mounts here (both render roots below) rather than in App — keeping
// the library out of the entry chunk every visitor downloads.
import { Toaster as SonnerToaster } from "@/components/ui/sonner";
import { Lock, Users, LogOut, Check, Eye, EyeOff, Search, SearchX, ArrowUpDown, ArrowUpRight, ChevronUp, ChevronDown, ChevronLeft, ChevronRight, MoreVertical, Ban, TrendingUp, TrendingDown, Minus, Activity, UserPlus, X, CalendarIcon, Plus, Tag, FileType, FileText, Sparkles, LayoutDashboard, Settings2, RefreshCw, Loader2, AlertCircle, Inbox, ListTree, Tags, Info, ClipboardCheck } from "lucide-react";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { format, formatDistanceToNowStrict, startOfDay, endOfDay, startOfMonth, startOfYear, subDays } from "date-fns";
import { DateRange } from "react-day-picker";
import VerifiedBadge, { VerifiedSeal } from "@/components/VerifiedBadge";
import { getVerificationTier } from "@/lib/verification";
import SEO from "@/components/SEO";
import ExamCategoriesPanel from "@/components/admin/ExamCategoriesPanel";
import ExamGroupsPanel from "@/components/admin/ExamGroupsPanel";
import CustomTestsSettings from "@/components/admin/CustomTestsSettings";
import CustomTestsAskSettings from "@/components/admin/CustomTestsAskSettings";
import ExamLanguagesSettings from "@/components/admin/ExamLanguagesSettings";
// Compares SHA-256 digests, so no operator address ships in the bundle. The
// check is cosmetic — every RPC re-authorises server-side. See lib/adminRoute.ts.
import { isAdminEmail } from "@/lib/adminRoute";
import { currentPaperYear, normalizePaperYearMax, PAPER_YEAR_MIN } from "@/lib/paperType.js";
import { fetchPaperYearMax, PAPER_YEAR_MAX_MIGRATION, savePaperYearMax } from "@/lib/paperTypeSettings";
import { loadExamGroupSettings } from "@/lib/adminExamGroups";
import { type ExamCategoryRow, type ExamGroup, type ExamGroupRule, EXAM_GROUPS_MIGRATION, OTHERS_GROUP_NAME, OTHERS_STAND_IN_ID, buildCategoryGroupIndex, groupOfCategory, orderGroups } from "@/lib/examGroups";

// last_active_at (20261128000000) already folds in the sign-in time; until that
// migration is pasted the key is absent and only the sign-in is known.
const lastActiveAt = (u: { last_active_at?: string | null; last_sign_in_at?: string | null }) =>
    u.last_active_at ?? u.last_sign_in_at ?? null;

// Signing up stamps activity too. Activity on the same local calendar day as
// the account's creation is treated as the signup itself, so brand-new
// accounts don't inflate DAU/MAU.
const isReturningSignIn = (u: { created_at?: string | null; last_active_at?: string | null; last_sign_in_at?: string | null }) => {
    const active = lastActiveAt(u);
    if (!active) return false;
    if (!u.created_at) return true;
    return format(new Date(active), 'yyyy-MM-dd') !== format(new Date(u.created_at), 'yyyy-MM-dd');
};

type Section = 'overview' | 'users' | 'exams' | 'attempts' | 'topics' | 'settings';
type AttemptStatusFilter = 'all' | 'completed' | 'not_completed';
type AttemptSort = 'newest' | 'oldest' | 'longest' | 'shortest' | 'student' | 'exam';
type UserTypeFilter = 'all' | 'student' | 'creator';
type ExamStatusFilter = 'all' | 'published' | 'unpublished';
type TrendRange = 'month' | 'year';
type TimeFilter = { type: 'active' | 'signup'; start: Date; end: Date; label: string };
type UserSortField = 'created_at' | 'email' | 'user_type' | 'activity' | 'last_login';
type ExamSortField = 'name' | 'username' | 'created_at' | 'status' | 'attempted' | 'completed' | 'avg_time';
type SeriesKey = 'all' | 'student' | 'creator';
type TrendPoint = { label: string; day?: string; month?: string } & Record<SeriesKey, number>;

const SECTIONS: { value: Section; label: string; icon: typeof Users }[] = [
    { value: 'overview', label: 'Overview', icon: LayoutDashboard },
    { value: 'users', label: 'Users', icon: Users },
    { value: 'exams', label: 'Exams', icon: FileText },
    { value: 'attempts', label: 'Attempts', icon: ClipboardCheck },
    { value: 'topics', label: 'Topics', icon: ListTree },
    { value: 'settings', label: 'Settings', icon: Settings2 },
];

// Question topics (20261129000000_question_topics.sql). Lazy, so the panel and
// the starter-syllabus files stay out of this page's chunk until the tab opens.
const AdminTopicsPanel = lazy(() => import("@/components/admin/topics/AdminTopicsPanel"));

// A rejected chunk import (a tab left open across a deploy) throws during
// render; caught here it blanks the Topics tab only, not the whole console.
class TopicsPanelBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
    state = { failed: false };
    static getDerivedStateFromError() {
        return { failed: true };
    }
    render() {
        if (!this.state.failed) return this.props.children;
        return (
            <Panel className="space-y-3 p-4 sm:p-5">
                <p className="text-sm text-foreground">Could not load the Topics panel — reload the page.</p>
                <Button variant="outline" size="sm" className="gap-2" onClick={() => window.location.reload()}>
                    <RefreshCw className="h-4 w-4" /> Reload
                </Button>
            </Panel>
        );
    }
}

const PAGE_SIZE = 25;

// Chart ink is hex, not hsl(var(--…)): recharts writes these as SVG
// presentation attributes, which do not resolve CSS variables.
//
// One colour per group, the same in both charts and unchanged when a line is
// hidden. Checked as a set over all pairs (lines cross) for colour-blind
// separation and contrast. The closest pair, violet/blue, is creators and
// students, whose lines sit far apart; All and Students, which nearly overlap,
// get the most distinct pair. Blue and violet also match the Student and
// Creator badges in the users table. Labels and order follow the users filter.
const TREND_SERIES: { key: SeriesKey; label: string; name: string; color: string }[] = [
    { key: 'all', label: 'All', name: 'all users', color: '#eb6834' },
    { key: 'student', label: 'Students', name: 'students', color: '#2a78d6' },
    { key: 'creator', label: 'Creators', name: 'creators', color: '#5832f1' },
];
const CHART_GRID = '#e4e5ec'; // --border
const CHART_AXIS = '#626a93'; // --muted-foreground
const CHART_SURFACE = '#ffffff'; // --card

// The section lives in the hash so a reload lands where the admin was. The
// hash never reaches the server, and the gate in App matches on pathname only.
const sectionFromHash = (): Section => {
    const hash = window.location.hash.replace('#', '');
    return SECTIONS.some(s => s.value === hash) ? hash as Section : 'overview';
};

// PostgREST caps every response at the project's max-rows (Supabase's default,
// 1,000), and both admin list RPCs return tables. A single call therefore
// returned only the newest 1,000 accounts, and every total on this page
// stopped at exactly 1,000. Page until a short page comes back.
//
// Oldest first, with id breaking created_at ties, so the pages never overlap,
// and a sign-up landing mid-fetch joins the last page instead of shifting a row
// into the next one. Every list on the page re-sorts, so fetch order is free.
//
// Postgres materialises the whole function for every page, so a load costs one
// full run per 1,000 rows. That was accepted for an admin-only screen.
const RPC_PAGE_SIZE = 1000;

const fetchAllRows = async (fn: 'admin_get_all_users' | 'admin_get_all_exams') => {
    const rows: any[] = [];
    for (let from = 0; ; from += RPC_PAGE_SIZE) {
        const { data, error } = await (supabase.rpc as any)(fn)
            .order('created_at', { ascending: true })
            .order('id', { ascending: true })
            .range(from, from + RPC_PAGE_SIZE - 1);
        if (error) throw error;
        rows.push(...(data || []));
        if (!data || data.length < RPC_PAGE_SIZE) return rows;
    }
};

const formatCount = (n: number) => n.toLocaleString('en-IN');

const percentOf = (part: number, whole: number) =>
    whole > 0 ? `${Math.round((part / whole) * 100)}%` : '—';

const formatDay = (iso: string) =>
    new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

const timeAgo = (iso: string) => formatDistanceToNowStrict(new Date(iso), { addSuffix: true });

// ─── Exam filters ───────────────────────────────────────────────────────────

// admin_get_all_exams carries exam_category from this migration on. Before it
// is pasted the key is absent, and the category filter stays disabled rather
// than filing every exam under "No category".
const EXAM_CATEGORY_MIGRATION = "20261130000000_admin_exams_category.sql";

const ALL_CATEGORIES = 'all';
const NO_CATEGORY = 'none';

type ExamCategoryOption = { value: string; label: string; count: number };

const tidyCategory = (name: string) => name.trim().replace(/\s+/g, ' ');

// exam_category is free text, not a key into exam_categories, so spacing and
// case are ignored: "JEE Main" and "jee  main " are one category. Prefixed so
// no category name can collide with the two sentinels.
const examCategoryValue = (exam: { exam_category?: string | null }) => {
    const key = tidyCategory(exam.exam_category ?? '').toLowerCase();
    return key ? `category:${key}` : NO_CATEGORY;
};

const matchesExamCategory = (exam: { exam_category?: string | null }, category: string) =>
    category === ALL_CATEGORIES || examCategoryValue(exam) === category;

const matchesExamStatus = (exam: { is_published?: boolean }, status: ExamStatusFilter) =>
    status === 'all' || !!exam.is_published === (status === 'published');

/**
 * One option per category any exam carries — not the Settings list, since a
 * category removed there stays on the exams already filed under it — so an
 * option never vanishes while the admin types a search. Counted over
 * `inScope` so each says what choosing it would show. The Settings spelling
 * labels it when there is one; "No category" sorts last.
 *
 * `inGroup` keeps only the categories of the exam group chosen above. A
 * category belongs to exactly one group, so every option that remains keeps
 * the count it had.
 */
const buildExamCategoryOptions = (exams: any[], inScope: any[], settings: { name: string }[], inGroup: (exam: any) => boolean = () => true): ExamCategoryOption[] => {
    const settingsLabel = new Map(settings.map(c => [examCategoryValue({ exam_category: c.name }), tidyCategory(c.name)]));
    const options = new Map<string, ExamCategoryOption>();
    for (const exam of exams) {
        const value = examCategoryValue(exam);
        if (options.has(value) || !inGroup(exam)) continue;
        const label = value === NO_CATEGORY ? 'No category' : settingsLabel.get(value) ?? tidyCategory(exam.exam_category);
        options.set(value, { value, label, count: 0 });
    }
    for (const exam of inScope) {
        const option = options.get(examCategoryValue(exam));
        if (option) option.count++;
    }
    return [...options.values()].sort((a, b) =>
        a.value === NO_CATEGORY ? 1 : b.value === NO_CATEGORY ? -1 : a.label.localeCompare(b.label));
};

// Exam groups (20261202000000_exam_groups.sql) sit one level above categories.
// An exam's group is never stored: it is its category's group, and a category
// Settings does not list (or no category at all) reads as "Others", the answer
// the database gives a name no rule matches. Group ids are uuids, so none can
// pose as a sentinel.
const ALL_GROUPS = 'all';

type ExamGroupOption = { value: string; label: string; count: number };

// With no "Others" row at all an exam's group is the stand-in's id
// (OTHERS_STAND_IN_ID, what groupCategories files such a list under). The
// migration's self-check rules that out, but a half-applied database must not
// hide exams from every choice except All groups. Named inside the functions,
// not as a constant beside them: admin-exam-category-filter.test.mjs runs this
// block without its imports.
const examGroupValue = (exam: { exam_category?: string | null }, index: Map<string, ExamGroup>, groups: ExamGroup[]) =>
    groupOfCategory(exam.exam_category, index, groups)?.id ?? OTHERS_STAND_IN_ID;

const matchesExamGroup = (exam: { exam_category?: string | null }, group: string, index: Map<string, ExamGroup>, groups: ExamGroup[]) =>
    group === ALL_GROUPS || examGroupValue(exam, index, groups) === group;

/**
 * One option per group that files at least one exam, in admin order with
 * "Others" last (orderGroups, as the Settings panels and the library order
 * them). A group with no exams has nothing to show, and as with categories an
 * option never vanishes while the admin types a search. Counted over
 * `inScope`, like the category options.
 */
const buildExamGroupOptions = (exams: any[], inScope: any[], index: Map<string, ExamGroup>, groups: ExamGroup[]): ExamGroupOption[] => {
    const filed = new Set(exams.map(exam => examGroupValue(exam, index, groups)));
    const options: ExamGroupOption[] = orderGroups(groups)
        .filter(group => filed.has(group.id))
        .map(group => ({ value: group.id, label: group.name, count: 0 }));
    if (filed.has(OTHERS_STAND_IN_ID)) options.push({ value: OTHERS_STAND_IN_ID, label: OTHERS_GROUP_NAME, count: 0 });
    const byValue = new Map(options.map(option => [option.value, option]));
    for (const exam of inScope) {
        const option = byValue.get(examGroupValue(exam, index, groups));
        if (option) option.count++;
    }
    return options;
};

// ─── Presentational pieces ──────────────────────────────────────────────────

const BrandMark = ({ className }: { className?: string }) => (
    <span className={cn("flex shrink-0 items-center justify-center rounded-xl border border-[#6C3EF4]/20 bg-gradient-to-br from-[#6C3EF4]/15 to-[#A855F7]/10", className)}>
        <svg viewBox="0 0 28 28" fill="none" aria-hidden="true" className="h-[55%] w-[55%]">
            <defs>
                <linearGradient id="admin-brand-gradient" x1="0" y1="0" x2="28" y2="28" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#6C3EF4" />
                    <stop offset="100%" stopColor="#A855F7" />
                </linearGradient>
            </defs>
            <path d="M3 22 C3 22 3 10 8.5 10 C10.5 10 12 12 14 14 C16 12 17.5 10 19.5 10 C25 10 25 22 25 22" stroke="url(#admin-brand-gradient)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M7 22 C7 22 7 14 11 14 C12.5 14 13.2 15.5 14 17 C14.8 15.5 15.5 14 17 14 C21 14 21 22 21 22" stroke="url(#admin-brand-gradient)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" opacity="0.5" />
        </svg>
    </span>
);

const SectionHeader = ({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) => (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-[28px]">{title}</h1>
            {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions}
    </div>
);

const Panel = ({ className, children }: { className?: string; children: ReactNode }) => (
    <section className={cn("rounded-2xl border border-border/70 bg-card shadow-xs", className)}>{children}</section>
);

/** Toggle buttons rather than a radiogroup: Tab reaches every option, no arrow-key contract to honour. */
function SegmentedControl<T extends string>({ value, onChange, options, label, className }: {
    value: T;
    // T is inferred from `value` alone. Without strictFunctionTypes a state
    // setter's SetStateAction parameter, or the option literals, would widen
    // it to plain string.
    onChange: (value: NoInfer<T>) => void;
    options: { value: NoInfer<T>; label: string; count?: number }[];
    label: string;
    className?: string;
}) {
    return (
        <div role="group" aria-label={label} className={cn("inline-flex items-center gap-0.5 rounded-lg border border-border/60 bg-muted/50 p-0.5", className)}>
            {options.map(option => {
                const selected = option.value === value;
                return (
                    <button
                        key={option.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => onChange(option.value)}
                        className={cn(
                            "inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-none sm:px-3 sm:text-sm",
                            selected ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                        )}
                    >
                        {option.label}
                        {option.count !== undefined && (
                            <span className="text-[11px] tabular-nums text-muted-foreground">{formatCount(option.count)}</span>
                        )}
                    </button>
                );
            })}
        </div>
    );
}

const SearchInput = ({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) => (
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

const SortHeader = ({ label, active, order, onClick, title, className }: {
    label: string;
    active: boolean;
    order: 'asc' | 'desc';
    onClick: () => void;
    title?: string;
    className?: string;
}) => (
    <th scope="col" aria-sort={active ? (order === 'asc' ? 'ascending' : 'descending') : undefined} className={cn("px-4 py-3 font-medium", className)}>
        <button type="button" onClick={onClick} title={title} className={cn("inline-flex items-center gap-1 transition-colors hover:text-foreground", active && "text-foreground")}>
            {label}
            {active
                ? (order === 'asc' ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />)
                : <ArrowUpDown className="h-3 w-3 opacity-40" />}
        </button>
    </th>
);

const Pager = ({ page, pageCount, total, noun, onPage }: {
    page: number;
    pageCount: number;
    total: number;
    noun: string;
    onPage: (page: number) => void;
}) => {
    if (total === 0) return null;
    const from = page * PAGE_SIZE + 1;
    const to = Math.min(total, (page + 1) * PAGE_SIZE);
    return (
        <div className="flex items-center justify-between gap-3 border-t border-border/60 px-4 py-3 text-sm text-muted-foreground">
            <p>
                <span className="font-medium tabular-nums text-foreground">{formatCount(from)}–{formatCount(to)}</span>
                {" "}of <span className="tabular-nums">{formatCount(total)}</span> {noun}
            </p>
            {pageCount > 1 && (
                <div className="flex items-center gap-1">
                    <Button variant="outline" size="icon" className="h-8 w-8" disabled={page === 0} onClick={() => onPage(page - 1)} aria-label="Previous page">
                        <ChevronLeft className="h-4 w-4" />
                    </Button>
                    <span className="min-w-[3.5rem] text-center text-xs tabular-nums">{page + 1} / {pageCount}</span>
                    <Button variant="outline" size="icon" className="h-8 w-8" disabled={page >= pageCount - 1} onClick={() => onPage(page + 1)} aria-label="Next page">
                        <ChevronRight className="h-4 w-4" />
                    </Button>
                </div>
            )}
        </div>
    );
};

const EmptyState = ({ icon: Icon, title, description, action }: { icon: typeof Users; title: string; description?: string; action?: ReactNode }) => (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
        <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-muted">
            <Icon className="h-5 w-5 text-muted-foreground" />
        </span>
        <p className="font-medium text-foreground">{title}</p>
        {description && <p className="mt-1 max-w-xs text-sm text-muted-foreground">{description}</p>}
        {action && <div className="mt-4">{action}</div>}
    </div>
);

const ListSkeleton = ({ rows = 6 }: { rows?: number }) => (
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

/** Signed change against a named period. Up is good for every metric that uses it. */
const Delta = ({ value, against }: { value: number; against: string }) => {
    const Icon = value > 0 ? TrendingUp : value < 0 ? TrendingDown : Minus;
    return (
        <span className="inline-flex flex-wrap items-center gap-x-1">
            <span className={cn("inline-flex items-center gap-0.5 font-medium", value > 0 ? "text-emerald-600" : value < 0 ? "text-rose-600" : "text-muted-foreground")}>
                <Icon className="h-3 w-3" />
                {value > 0 ? '+' : value < 0 ? '−' : ''}{formatCount(Math.abs(value))}
            </span>
            {against}
        </span>
    );
};

/**
 * One clickable figure. `undefined` is still loading; `null` is a figure that
 * failed to load, shown as a dash rather than a misleading zero.
 */
const Metric = ({ label, value, caption, onClick }: { label: string; value: number | null | undefined; caption?: ReactNode; onClick: () => void }) => (
    <button
        type="button"
        onClick={onClick}
        className="group flex min-w-0 flex-col items-start rounded-xl p-3 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-4"
    >
        <span className="flex w-full items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
            {label}
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
        </span>
        {value === undefined ? (
            // Caption-height line included, so the tile does not grow when data lands.
            <>
                <Skeleton className="mt-2 h-8 w-16" />
                <Skeleton className="mt-2 h-3 w-24" />
            </>
        ) : (
            <span className="mt-1 text-[28px] font-semibold leading-tight tracking-tight text-foreground">
                {value === null ? '—' : formatCount(value)}
            </span>
        )}
        {caption && <span className="mt-1 text-xs text-muted-foreground">{caption}</span>}
        <span className="sr-only">, view these users</span>
    </button>
);

const MetricGroup = ({ icon: Icon, title, hint, tone, children }: { icon: typeof Users; title: string; hint?: ReactNode; tone: string; children: ReactNode }) => (
    <Panel>
        <header className="flex items-center gap-2.5 border-b border-border/60 px-4 py-3">
            <span className={cn("flex h-7 w-7 items-center justify-center rounded-lg", tone)}>
                <Icon className="h-4 w-4" />
            </span>
            <h2 className="text-sm font-semibold text-foreground">{title}</h2>
            {hint && <span className="ml-auto text-xs text-muted-foreground">{hint}</span>}
        </header>
        <div className="grid grid-cols-2 divide-x divide-border/60 p-1.5">{children}</div>
    </Panel>
);

/** Every visible line at the hovered date: values lead, group names follow. */
const TrendTooltip = ({ active, payload, label, visible }: any) => {
    if (!active || !payload?.length) return null;
    const point = payload[0].payload as TrendPoint;
    return (
        <div className="rounded-lg border border-border bg-popover px-3 py-2 shadow-md">
            <p className="text-[11px] text-muted-foreground">{label}</p>
            <div className="mt-1 space-y-0.5">
                {TREND_SERIES.filter(series => visible[series.key]).map(series => (
                    <div key={series.key} className="flex items-center gap-2">
                        <span className="h-0.5 w-3 rounded-full" style={{ backgroundColor: series.color }} />
                        <span className="min-w-[2ch] text-sm font-semibold tabular-nums text-foreground">{point[series.key]}</span>
                        <span className="text-xs text-muted-foreground">{series.name}</span>
                    </div>
                ))}
            </div>
        </div>
    );
};

/**
 * Which lines a chart shows, remembered per browser. Storage can be missing or
 * throw (private windows, blocked site data); then every line simply shows.
 */
const readVisibleSeries = (storageKey: string): Record<SeriesKey, boolean> => {
    const everyLine = { all: true, student: true, creator: true };
    try {
        const saved = JSON.parse(window.localStorage.getItem(storageKey) || 'null');
        if (!saved || typeof saved !== 'object') return everyLine;
        const next = { all: saved.all !== false, student: saved.student !== false, creator: saved.creator !== false };
        return Object.values(next).some(Boolean) ? next : everyLine;
    } catch {
        return everyLine;
    }
};

const TrendCard = ({ title, description, data, gradientId, storageKey, range, onRangeChange, onPointClick, loading }: {
    title: string;
    description: string;
    data: TrendPoint[];
    gradientId: string;
    storageKey: string;
    range: TrendRange;
    onRangeChange: (range: TrendRange) => void;
    onPointClick: (point: TrendPoint, type: UserTypeFilter) => void;
    loading: boolean;
}) => {
    const [visible, setVisible] = useState(() => readVisibleSeries(storageKey));
    const shown = TREND_SERIES.filter(series => visible[series.key]);
    const totalOf = (key: SeriesKey) => data.reduce((sum, point) => sum + (point[key] || 0), 0);

    const toggle = (key: SeriesKey) => {
        const next = { ...visible, [key]: !visible[key] };
        // An empty plot answers nothing, so the last line stays on.
        if (!Object.values(next).some(Boolean)) return;
        setVisible(next);
        try {
            window.localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
            // A per-browser convenience; the toggle still works for this visit.
        }
    };

    // A point opens the users behind it. With one group on screen, only that
    // group: hiding everything but Creators and clicking a day means creators.
    const clickType: UserTypeFilter = shown.length === 1 && shown[0].key !== 'all' ? shown[0].key : 'all';

    return (
        <Panel className="flex flex-col p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <h2 className="text-base font-semibold text-foreground">{title}</h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
                </div>
                <SegmentedControl
                    label={`${title} range`}
                    value={range}
                    onChange={onRangeChange}
                    options={[{ value: 'month', label: 'This month' }, { value: 'year', label: 'This year' }]}
                />
            </div>
            {loading ? (
                <>
                    <div className="mt-4 grid grid-cols-1 gap-2 min-[375px]:grid-cols-3">
                        {TREND_SERIES.map(series => <Skeleton key={series.key} className="h-10 rounded-xl min-[375px]:h-[62px]" />)}
                    </div>
                    <Skeleton className="mt-4 h-[220px] w-full" />
                </>
            ) : (
                <>
                    {/* The legend is the control: each chip keys its line, gives the
                        period total and ticks the line on or off. */}
                    {/* Three tiles from 375px; narrower, a stacked list, so
                        "Students" never truncates to "Stu…". */}
                    <div role="group" aria-label={`Lines shown in ${title}`} className="mt-4 grid grid-cols-1 gap-2 min-[375px]:grid-cols-3">
                        {TREND_SERIES.map(series => {
                            const on = visible[series.key];
                            const locked = on && shown.length === 1;
                            return (
                                <button
                                    key={series.key}
                                    type="button"
                                    role="checkbox"
                                    aria-checked={on}
                                    aria-disabled={locked || undefined}
                                    onClick={() => toggle(series.key)}
                                    title={locked ? 'At least one line stays on' : `${on ? 'Hide' : 'Show'} ${series.name}`}
                                    className={cn(
                                        "flex min-w-0 items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring min-[375px]:flex-col min-[375px]:items-start min-[375px]:justify-start min-[375px]:gap-0 sm:px-3",
                                        on ? "border-border bg-background shadow-xs" : "border-dashed border-border bg-transparent hover:bg-muted/40",
                                        locked && "cursor-default"
                                    )}
                                >
                                    <span className="flex w-full min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
                                        <span
                                            aria-hidden="true"
                                            className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border-[1.5px]"
                                            style={on ? { backgroundColor: series.color, borderColor: series.color } : { borderColor: series.color }}
                                        >
                                            {on && <Check className="h-2.5 w-2.5 text-white" strokeWidth={3.5} />}
                                        </span>
                                        <span className="truncate">{series.label}</span>
                                    </span>
                                    <span className={cn("text-base font-semibold leading-tight tracking-tight min-[375px]:mt-1 min-[375px]:text-xl sm:text-2xl", on ? "text-foreground" : "text-muted-foreground")}>
                                        {formatCount(totalOf(series.key))}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                    <div className="-ml-2 mt-4 h-[220px] sm:h-[240px]">
                        <ResponsiveContainer width="100%" height="100%">
                            <AreaChart
                                data={data}
                                margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                                onClick={(e) => {
                                    if (e && e.activePayload && e.activePayload.length > 0) {
                                        onPointClick(e.activePayload[0].payload, clickType);
                                    }
                                }}
                                className="cursor-pointer"
                            >
                                <defs>
                                    <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="0%" stopColor={TREND_SERIES[0].color} stopOpacity={0.14} />
                                        <stop offset="100%" stopColor={TREND_SERIES[0].color} stopOpacity={0} />
                                    </linearGradient>
                                </defs>
                                <CartesianGrid vertical={false} stroke={CHART_GRID} />
                                <XAxis
                                    dataKey="label"
                                    tickLine={false}
                                    axisLine={false}
                                    tick={{ fontSize: 11, fill: CHART_AXIS }}
                                    minTickGap={20}
                                    interval="preserveStartEnd"
                                    tickMargin={8}
                                />
                                <YAxis
                                    allowDecimals={false}
                                    tickLine={false}
                                    axisLine={false}
                                    tick={{ fontSize: 11, fill: CHART_AXIS }}
                                    width={36}
                                />
                                <Tooltip
                                    cursor={{ stroke: CHART_AXIS, strokeWidth: 1, strokeOpacity: 0.35 }}
                                    content={<TrendTooltip visible={visible} />}
                                />
                                {TREND_SERIES.map(series => (
                                    <Area
                                        key={series.key}
                                        type="monotone"
                                        dataKey={series.key}
                                        name={series.name}
                                        hide={!visible[series.key]}
                                        stroke={series.color}
                                        strokeWidth={2}
                                        // Only the total gets a wash: it is the envelope the
                                        // other two sit under, and three washes turn to mud.
                                        fill={series.key === 'all' ? `url(#${gradientId})` : 'none'}
                                        // A lone point (the 1st of the month) has no line to draw.
                                        dot={data.length === 1 ? { r: 4, fill: series.color, stroke: CHART_SURFACE, strokeWidth: 2 } : false}
                                        activeDot={{ r: 5, fill: series.color, stroke: CHART_SURFACE, strokeWidth: 2 }}
                                    />
                                ))}
                            </AreaChart>
                        </ResponsiveContainer>
                    </div>
                    <p className="mt-2 text-[11px] text-muted-foreground">Select a point to list those users.</p>
                    <table className="sr-only">
                        <caption>{title}</caption>
                        <thead>
                            <tr>
                                <th scope="col">Period</th>
                                {TREND_SERIES.map(series => <th key={series.key} scope="col">{series.name}</th>)}
                            </tr>
                        </thead>
                        <tbody>
                            {data.map(point => (
                                <tr key={point.day || point.month}>
                                    <td>{point.label}</td>
                                    {TREND_SERIES.map(series => <td key={series.key}>{point[series.key] || 0}</td>)}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </>
            )}
        </Panel>
    );
};

// ─── Time spent curves (Overview) ───────────────────────────────────────────

// admin_get_attempt_time_trend: one row per day that had an attempt.
const TIME_TREND_MIGRATION = "20261210020000_admin_attempt_time_trend.sql";
type TimeTrendDay = { day: string; attempts: number; completed: number; seconds: number };
type TimePoint = { label: string; attempts: number; seconds: number; avg: number | null; period: AttemptPeriod };

// Axis ticks: "12h", "1.5h", "40m", "30s". The tooltip gives the exact span.
const formatAxisSpan = (seconds: number) => {
    if (seconds >= 3600) {
        const h = seconds / 3600;
        return `${h >= 10 ? Math.round(h) : Math.round(h * 10) / 10}h`;
    }
    if (seconds >= 60) return `${Math.round(seconds / 60)}m`;
    return `${Math.round(seconds)}s`;
};

// Buckets for "This month" (every day so far) or "This year" (every month so
// far), zero-filled, so a quiet day reads as 0 rather than vanishing. A day
// with no attempts has no average: null, and the line bridges it.
const buildTimePoints = (days: TimeTrendDay[], range: TrendRange): TimePoint[] => {
    const now = new Date();
    const buckets = new Map<string, { label: string; attempts: number; seconds: number; period: AttemptPeriod }>();
    if (range === 'month') {
        for (let i = 1; i <= now.getDate(); i++) {
            const d = new Date(now.getFullYear(), now.getMonth(), i);
            const end = new Date(d.getFullYear(), d.getMonth(), i + 1);
            buckets.set(format(d, 'yyyy-MM-dd'), { label: format(d, 'dd MMM'), attempts: 0, seconds: 0, period: { start: d.getTime(), end: end.getTime(), label: format(d, 'd MMM yyyy') } });
        }
    } else {
        for (let i = 0; i <= now.getMonth(); i++) {
            const d = new Date(now.getFullYear(), i, 1);
            const end = new Date(now.getFullYear(), i + 1, 1);
            buckets.set(format(d, 'yyyy-MM'), { label: format(d, 'MMM'), attempts: 0, seconds: 0, period: { start: d.getTime(), end: end.getTime(), label: format(d, 'MMMM yyyy') } });
        }
    }
    for (const row of days) {
        const key = range === 'month' ? row.day : row.day.slice(0, 7);
        const bucket = buckets.get(key);
        if (!bucket) continue;
        bucket.attempts += Number(row.attempts) || 0;
        bucket.seconds += Math.max(0, Number(row.seconds) || 0);
    }
    return [...buckets.values()].map(b => ({ ...b, avg: b.attempts > 0 ? b.seconds / b.attempts : null }));
};

const TimeTooltip = ({ active, payload, label, metric }: any) => {
    if (!active || !payload?.length) return null;
    const point: TimePoint = payload[0].payload;
    return (
        <div className="rounded-lg border border-border/70 bg-background px-3 py-2 text-xs shadow-md">
            <p className="font-medium text-foreground">{label}</p>
            <p className="mt-1 tabular-nums text-foreground">
                {metric === 'avg'
                    ? (point.avg === null ? 'No attempts' : `${formatSpan(point.avg)} per attempt`)
                    : `${formatSpan(point.seconds)} in total`}
            </p>
            <p className="tabular-nums text-muted-foreground">
                {formatCount(point.attempts)} {point.attempts === 1 ? 'attempt' : 'attempts'}
            </p>
        </div>
    );
};

const TimeTrendCard = ({ title, description, metric, data, range, onRangeChange, onPointClick, loading, missing, gradientId }: {
    title: string;
    description: string;
    metric: 'total' | 'avg';
    data: TimePoint[];
    range: TrendRange;
    onRangeChange: (range: TrendRange) => void;
    onPointClick: (point: TimePoint) => void;
    loading: boolean;
    missing: boolean;
    gradientId: string;
}) => {
    const color = TREND_SERIES[0].color;
    const attempts = data.reduce((s, p) => s + p.attempts, 0);
    const seconds = data.reduce((s, p) => s + p.seconds, 0);
    const headline = metric === 'total' ? formatSpan(seconds) : (attempts > 0 ? formatSpan(seconds / attempts) : '—');
    const caption = metric === 'total'
        ? `${formatCount(attempts)} ${attempts === 1 ? 'attempt' : 'attempts'} ${range === 'month' ? 'this month' : 'this year'}`
        : `Over ${formatCount(attempts)} ${attempts === 1 ? 'attempt' : 'attempts'} ${range === 'month' ? 'this month' : 'this year'}`;
    const dataKey = metric === 'total' ? 'seconds' : 'avg';
    return (
        <Panel className="flex flex-col p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <h2 className="text-base font-semibold text-foreground">{title}</h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
                </div>
                <SegmentedControl
                    label={`${title} range`}
                    value={range}
                    onChange={onRangeChange}
                    options={[{ value: 'month', label: 'This month' }, { value: 'year', label: 'This year' }]}
                />
            </div>
            {loading ? (
                <>
                    <Skeleton className="mt-4 h-[52px] w-40" />
                    <Skeleton className="mt-4 h-[220px] w-full" />
                </>
            ) : missing ? (
                <EmptyState icon={Inbox} title={`Needs ${TIME_TREND_MIGRATION}`} />
            ) : (
                <>
                    <div className="mt-4">
                        <p className="text-2xl font-semibold leading-tight tracking-tight tabular-nums text-foreground">{headline}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{caption}</p>
                    </div>
                    <div className="-ml-2 mt-4 h-[220px] sm:h-[240px]">
                        <ResponsiveContainer width="100%" height="100%">
                            <AreaChart
                                data={data}
                                margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                                onClick={(e) => {
                                    if (e && e.activePayload && e.activePayload.length > 0) onPointClick(e.activePayload[0].payload);
                                }}
                                className="cursor-pointer"
                            >
                                <defs>
                                    <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="0%" stopColor={color} stopOpacity={0.14} />
                                        <stop offset="100%" stopColor={color} stopOpacity={0} />
                                    </linearGradient>
                                </defs>
                                <CartesianGrid vertical={false} stroke={CHART_GRID} />
                                <XAxis
                                    dataKey="label"
                                    tickLine={false}
                                    axisLine={false}
                                    tick={{ fontSize: 11, fill: CHART_AXIS }}
                                    minTickGap={20}
                                    interval="preserveStartEnd"
                                    tickMargin={8}
                                />
                                <YAxis
                                    tickLine={false}
                                    axisLine={false}
                                    tick={{ fontSize: 11, fill: CHART_AXIS }}
                                    tickFormatter={(v: number) => formatAxisSpan(v)}
                                    width={40}
                                />
                                <Tooltip
                                    cursor={{ stroke: CHART_AXIS, strokeWidth: 1, strokeOpacity: 0.35 }}
                                    content={<TimeTooltip metric={metric} />}
                                />
                                <Area
                                    type="monotone"
                                    dataKey={dataKey}
                                    name={title}
                                    stroke={color}
                                    strokeWidth={2}
                                    fill={`url(#${gradientId})`}
                                    connectNulls
                                    dot={data.length === 1 ? { r: 4, fill: color, stroke: CHART_SURFACE, strokeWidth: 2 } : false}
                                    activeDot={{ r: 5, fill: color, stroke: CHART_SURFACE, strokeWidth: 2 }}
                                />
                            </AreaChart>
                        </ResponsiveContainer>
                    </div>
                    <p className="mt-2 text-[11px] text-muted-foreground">Select a point to list those attempts.</p>
                </>
            )}
        </Panel>
    );
};

const UserIdentity = ({ user }: { user: any }) => {
    const tier = getVerificationTier({ email: user.email, is_admin_gold: user.is_admin_gold, is_verified: user.is_verified });
    const initial = (user.username || user.email || "?").charAt(0).toUpperCase();
    return (
        <div className="flex min-w-0 items-center gap-3">
            <span
                aria-hidden="true"
                className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
                    user.user_type === 'student' ? "bg-blue-50 text-blue-700" : "bg-purple-50 text-purple-700"
                )}
            >
                {initial}
            </span>
            <div className="min-w-0">
                <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate font-medium text-foreground" title={user.email}>{user.email || "—"}</span>
                    {tier && <VerifiedBadge size={15} tier={tier} />}
                </div>
                <p className="truncate text-xs text-muted-foreground">
                    {user.username || "No username"}
                    {user.phone && <span className="lg:hidden"> · {user.phone}</span>}
                </p>
            </div>
        </div>
    );
};

const TypeBadge = ({ user }: { user: any }) => (
    <span className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset",
        user.user_type === 'student'
            ? "bg-blue-50 text-blue-700 ring-blue-600/20"
            : "bg-purple-50 text-purple-700 ring-purple-600/20"
    )}>
        {user.user_type === 'student' ? 'Student' : 'Creator'}
    </span>
);

const RoleBadges = ({ user }: { user: any }) => (
    <div className="flex flex-wrap items-center gap-1.5">
        <TypeBadge user={user} />
        {/* Who has the paper type field, visible without
            opening every action menu to find out. */}
        {user.can_set_paper_type && (
            <span
                className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 ring-1 ring-inset ring-amber-600/20"
                title="Can tag exams as Mock or Previous Year"
            >
                <FileType className="h-3 w-3" />
                Paper type
            </span>
        )}
        {user.can_use_ai_import && (
            <span
                className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-700 ring-1 ring-inset ring-violet-600/20"
                title="Can import questions from a PDF with Gemini"
            >
                <Sparkles className="h-3 w-3" />
                AI import
            </span>
        )}
        {user.can_view_question_topics && (
            <span
                className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-xs font-medium text-teal-700 ring-1 ring-inset ring-teal-600/20"
                title="Sees and can change the topic of each question"
            >
                <Tags className="h-3 w-3" />
                Topic tags
            </span>
        )}
    </div>
);

const LastActive = ({ user }: { user: any }) => {
    const last = lastActiveAt(user);
    if (!last) return <span className="text-muted-foreground/70">Never</span>;
    const d = new Date(last);
    return (
        <time dateTime={last} title={format(d, "d MMM yyyy, h:mm a")}>
            {timeAgo(last)}
        </time>
    );
};

const PublishedState = ({ published }: { published: boolean }) => (
    <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium", published ? "text-emerald-700" : "text-muted-foreground")}>
        <span className={cn("h-1.5 w-1.5 rounded-full", published ? "bg-emerald-500" : "bg-muted-foreground/40")} />
        {published ? "Published" : "Draft"}
    </span>
);

// ─── Exam completion ────────────────────────────────────────────────────────

// admin_get_exam_completion_stats, keyed by exam id. An exam nobody has sat
// has no entry. Before the migration is pasted the call fails and the three
// columns show "—".
const COMPLETION_STATS_MIGRATION = "20261205000000_admin_exam_completion_stats.sql";

// attempted: students who answered a question or submitted. students: those
// who finished. The same SQL helper decides both, so students <= attempted.
// started_seconds: time across every sitting that was sat, finished or not.
type ExamCompletion = { attempted: number; students: number; completions: number; total_seconds: number; started_seconds: number };

// admin_get_exam_attempters: the students behind "Attempted".
type ExamAttempter = {
    user_id: string;
    email: string | null;
    username: string | null;
    full_name: string | null;
    sittings: number;
    completions: number;
    last_attempted_at: string;
};

// admin_get_recent_attempts: one row per sitting, newest first. "Attempted"
// and "completed" mean what they mean in the Exams tab (same SQL helper).
const RECENT_ATTEMPTS_MIGRATION = "20261210010000_admin_recent_attempts.sql";
const RECENT_ATTEMPTS_LIMIT = 500; // the SQL caps p_limit at 500
type RecentAttempt = {
    user_id: string;
    email: string | null;
    username: string | null;
    full_name: string | null;
    exam_id: string;
    exam_name: string | null;
    started_at: string;
    finished: boolean;
    seconds: number;
};

const CompletedBadge = ({ finished }: { finished: boolean }) => (
    <span
        className={cn(
            "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset",
            finished ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-amber-50 text-amber-700 ring-amber-200"
        )}
        title={finished ? "Submitted the last section" : "Started and answered, but did not submit the last section"}
    >
        {finished ? "Completed" : "Not completed"}
    </span>
);

// A figure on the Attempts tab. Not a button: it describes the list below it.
const StatTile = ({ label, value, caption, title }: { label: string; value: ReactNode; caption?: ReactNode; title?: string }) => (
    <div className="min-w-0 rounded-xl p-3 sm:p-4" title={title}>
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="mt-1 truncate text-2xl font-semibold leading-tight tracking-tight tabular-nums text-foreground">{value}</p>
        {caption && <p className="mt-1 text-xs text-muted-foreground">{caption}</p>}
    </div>
);

type AttemptWhen = 'any' | 'today' | '7d' | '30d' | 'picked';
// A day or month picked on an Overview time curve: [start, end) in ms.
type AttemptPeriod = { start: number; end: number; label: string };
const ATTEMPT_WHEN_LABEL: Record<Exclude<AttemptWhen, 'picked'>, string> = { any: 'Any time', today: 'Today', '7d': 'Last 7 days', '30d': 'Last 30 days' };
// Start of the window, or null for "Any time". Days are local days.
// The window an attempt's start must fall in, or null for "Any time".
const attemptWindow = (when: AttemptWhen, picked: AttemptPeriod | null): { start: number; end: number } | null => {
    if (when === 'any') return null;
    if (when === 'picked') return picked ? { start: picked.start, end: picked.end } : null;
    const d = startOfDay(new Date());
    if (when === '7d') d.setDate(d.getDate() - 6);
    if (when === '30d') d.setDate(d.getDate() - 29);
    return { start: d.getTime(), end: Infinity };
};

// One attempt: the student (full details when the users list has them), the
// exam, how long ago, and whether they finished.
const RecentAttemptRow = ({ attempt, user }: { attempt: RecentAttempt; user?: any }) => (
    <li className="flex items-center gap-3 px-3 py-2.5">
        <div className="min-w-0 flex-1">
            <UserIdentity user={user ?? { email: attempt.email, username: attempt.username || attempt.full_name, user_type: 'student' }} />
            <p className="mt-1 truncate pl-12 text-xs text-muted-foreground" title={attempt.exam_name || undefined}>
                <span className="font-medium text-foreground/80">{attempt.exam_name || "Untitled exam"}</span>
                {Number(attempt.seconds) > 0 && <> · {formatSpan(Number(attempt.seconds))}</>}
            </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
            <CompletedBadge finished={attempt.finished} />
            <time
                dateTime={attempt.started_at}
                title={format(new Date(attempt.started_at), "d MMM yyyy, h:mm a")}
                className="text-xs text-muted-foreground"
            >
                {timeAgo(attempt.started_at)}
            </time>
        </div>
    </li>
);

// "1h 05m", "22m 30s", "45s".
const formatSpan = (seconds: number) => {
    const s = Math.max(0, Math.round(seconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
    if (m > 0) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
    return `${s}s`;
};

// The admin's formula, as asked: total time ÷ students who completed. A retake
// adds its time to the total but not a second student.
const avgExamSeconds = (c?: ExamCompletion) =>
    c && c.students > 0 ? c.total_seconds / c.students : null;

const CompletionFormula = ({ stats }: { stats?: ExamCompletion }) => {
    const avg = avgExamSeconds(stats);
    if (!stats || avg === null) {
        return <p>No student has finished this exam yet.</p>;
    }
    const retakes = stats.completions - stats.students;
    return (
        <div className="space-y-1.5">
            <p className="font-semibold">Avg. time = total time ÷ students who completed</p>
            <p className="tabular-nums">
                {formatSpan(stats.total_seconds)} ÷ {formatCount(stats.students)} = {formatSpan(avg)}
            </p>
            <p className="text-muted-foreground">
                Completed means the student submitted the last section.
                {retakes > 0 && ` Includes ${formatCount(retakes)} ${retakes === 1 ? 'retake' : 'retakes'} in the total time.`}
                {' '}The creator's own attempts are not counted.
            </p>
        </div>
    );
};

// Hover or keyboard focus. Phones get the same text in a popover, because a
// tooltip never opens on a tap. Its own provider, so the page does not lean on
// the one App mounts.
const CompletionTip = ({ stats, children }: { stats?: ExamCompletion; children: ReactNode }) => (
    <TooltipProvider delayDuration={150}>
        <HintTooltip>
            <TooltipTrigger asChild>
                <button
                    type="button"
                    className="cursor-help rounded tabular-nums underline decoration-muted-foreground/40 decoration-dotted underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    {children}
                </button>
            </TooltipTrigger>
            <TooltipContent side="top" className="max-w-[280px] text-xs">
                <CompletionFormula stats={stats} />
            </TooltipContent>
        </HintTooltip>
    </TooltipProvider>
);

// The Exam library card's time rows, across all exams. A student counts once
// per exam they started, so starters is the sum of each exam's "Attempted".
type LibraryTime = { seconds: number; starters: number };

const LibraryTimeFormula = ({ time, total }: { time: LibraryTime; total?: boolean }) => {
    const note = (
        <p className="text-muted-foreground">
            Started means the student answered at least one question or submitted.
            Unfinished attempts count the time spent so far. The creator's own attempts are not counted.
        </p>
    );
    if (total) {
        return (
            <div className="space-y-1.5">
                <p className="font-semibold">Total time spent = time of every started attempt, all exams added up</p>
                <p className="tabular-nums">{formatSpan(time.seconds)}</p>
                {note}
            </div>
        );
    }
    if (time.starters === 0) {
        return <p>No student has started an exam yet.</p>;
    }
    return (
        <div className="space-y-1.5">
            <p className="font-semibold">Avg. time per student = total time spent ÷ students who started</p>
            <p className="tabular-nums">
                {formatSpan(time.seconds)} ÷ {formatCount(time.starters)} = {formatSpan(time.seconds / time.starters)}
            </p>
            <p className="text-muted-foreground">
                A student counts once for each exam they started. A retake adds its time but not another student.
            </p>
            {note}
        </div>
    );
};

// A tap opens it on phones and desktops alike, so it is a popover, not a tooltip.
const LibraryTimeValue = ({ time, total, children }: { time: LibraryTime; total?: boolean; children: ReactNode }) => (
    <Popover>
        <PopoverTrigger asChild>
            <button
                type="button"
                className="inline-flex items-center gap-1 rounded font-medium tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                {children}
                <Info className="h-3.5 w-3.5 text-muted-foreground" aria-label="How this is worked out" />
            </button>
        </PopoverTrigger>
        <PopoverContent side="top" align="end" className="w-72 p-3 text-xs">
            <LibraryTimeFormula time={time} total={total} />
        </PopoverContent>
    </Popover>
);

// ─── Page ───────────────────────────────────────────────────────────────────

const AdminDashboard = () => {
    const [isAuthenticated, setIsAuthenticated] = useState(false);
    const [loading, setLoading] = useState(true);
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    // Kept separate from `loading`: that flag swaps the whole page for a
    // spinner with no <SonnerToaster>, so a failed-login toast would be lost.
    const [loggingIn, setLoggingIn] = useState(false);
    const [loginError, setLoginError] = useState("");
    const [stats, setStats] = useState<{ total_students: number; total_creators: number } | null>(null);
    const [exams, setExams] = useState<any[]>([]);
    // null until loaded; also null when the migration is missing (then
    // completionStatsMissing says so) or the load failed (its toast says so).
    const [completionStats, setCompletionStats] = useState<Record<string, ExamCompletion> | null>(null);
    const [completionStatsMissing, setCompletionStatsMissing] = useState(false);

    // "Attempted" popup: the students who sat one exam.
    const [attemptersOpen, setAttemptersOpen] = useState(false);
    const [attemptersLoading, setAttemptersLoading] = useState(false);
    const [attemptersExam, setAttemptersExam] = useState<any>(null);
    const [attemptersData, setAttemptersData] = useState<ExamAttempter[]>([]);

    // Overview "Latest attempts": newest sittings across all exams. null until
    // loaded or when the load failed; recentAttemptsMissing = SQL not pasted.
    const [recentAttempts, setRecentAttempts] = useState<RecentAttempt[] | null>(null);
    const [recentAttemptsMissing, setRecentAttemptsMissing] = useState(false);
    // Overview time curves: per-day totals across all attempts. null until
    // loaded or on failure; timeTrendMissing = SQL not pasted yet.
    const [timeTrend, setTimeTrend] = useState<TimeTrendDay[] | null>(null);
    const [timeTrendMissing, setTimeTrendMissing] = useState(false);
    const [totalTimeTab, setTotalTimeTab] = useState<TrendRange>('month');
    const [avgTimeTab, setAvgTimeTab] = useState<TrendRange>('month');

    // Attempts tab: search, exam, status and sort over the loaded list.
    const [attemptSearch, setAttemptSearch] = useState("");
    const [attemptExam, setAttemptExam] = useState<string>('all');
    const [attemptGroup, setAttemptGroup] = useState<string>(ALL_GROUPS);
    const [attemptWhen, setAttemptWhen] = useState<AttemptWhen>('any');
    const [attemptPicked, setAttemptPicked] = useState<AttemptPeriod | null>(null);
    const [attemptStatus, setAttemptStatus] = useState<AttemptStatusFilter>('all');
    const [attemptSort, setAttemptSort] = useState<AttemptSort>('newest');
    const [attemptPage, setAttemptPage] = useState(0);
    const attemptsListRef = useRef<HTMLDivElement>(null);

    // Shell State
    const [section, setSectionState] = useState<Section>(sectionFromHash);
    // False until the first load settles, so lists show skeletons instead of
    // flashing "No users found" while the RPCs are still in flight.
    const [dataLoaded, setDataLoaded] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
    const isMobile = useIsMobile();

    // Filter State
    const [filter, setFilter] = useState<ExamStatusFilter>('all');
    const [examGroup, setExamGroup] = useState<string>(ALL_GROUPS);
    const [examCategory, setExamCategory] = useState<string>(ALL_CATEGORIES);

    // Exam Search & Sort State
    const [examSearch, setExamSearch] = useState("");
    const [examSortField, setExamSortField] = useState<ExamSortField>('created_at');
    const [examSortOrder, setExamSortOrder] = useState<'asc' | 'desc'>('desc');
    const [examPage, setExamPage] = useState(0);
    const examsListRef = useRef<HTMLDivElement>(null);

    // Preview State
    const [previewOpen, setPreviewOpen] = useState(false);
    const [previewLoading, setPreviewLoading] = useState(false);
    const [previewData, setPreviewData] = useState<any[]>([]);
    const [previewExamName, setPreviewExamName] = useState("");

    // Users State
    const [users, setUsers] = useState<any[]>([]);
    const [userSearch, setUserSearch] = useState("");
    const [userTypeFilter, setUserTypeFilter] = useState<UserTypeFilter>('all');
    const [userSortField, setUserSortField] = useState<UserSortField>('created_at');
    const [userSortOrder, setUserSortOrder] = useState<'asc' | 'desc'>('desc');
    const [userPage, setUserPage] = useState(0);
    const usersListRef = useRef<HTMLDivElement>(null);

    // Verification confirmation state
    const [verifyConfirmOpen, setVerifyConfirmOpen] = useState(false);
    const [verifyTargetUser, setVerifyTargetUser] = useState<any>(null);

    // Activity popup state (a student's attempted exams / a creator's created exams)
    const [activityOpen, setActivityOpen] = useState(false);
    const [activityLoading, setActivityLoading] = useState(false);
    const [activityMode, setActivityMode] = useState<'attempted' | 'created'>('attempted');
    const [activityData, setActivityData] = useState<any[]>([]);
    const [activityUser, setActivityUser] = useState<any>(null);

    // Analytics State
    const [trendTab, setTrendTab] = useState<TrendRange>('month');
    const [activeTrendTab, setActiveTrendTab] = useState<TrendRange>('month');

    // Interactive Filters
    const [timeFilter, setTimeFilter] = useState<TimeFilter | null>(null);

    // Custom Date Filter State
    const [customDateRange, setCustomDateRange] = useState<DateRange | undefined>();
    const [customDateType, setCustomDateType] = useState<'signup' | 'active'>('signup');
    const [customFilterOpen, setCustomFilterOpen] = useState(false);

    // Exam Categories & Groups State. Settings edits all four through its two
    // panels; the Exams tab reads them for its group filter. Until
    // 20261202000000_exam_groups.sql is pasted groupsKnown stays false, groups
    // and rules stay empty, and both behave as they did before groups existed.
    // null until a load has said either way: one that failed (its toast says
    // so) knows nothing about the migration, and nothing may claim it missing.
    const [categories, setCategories] = useState<ExamCategoryRow[]>([]);
    const [groups, setGroups] = useState<ExamGroup[]>([]);
    const [rules, setRules] = useState<ExamGroupRule[]>([]);
    const [groupsKnown, setGroupsKnown] = useState<boolean | null>(null);

    // The newest year creators may date a previous-year paper. Seeded with the
    // current year — the same default every other reader of this setting uses,
    // so the console never briefly claims a ceiling nobody set.
    const [paperYearMax, setPaperYearMax] = useState<number>(() => currentPaperYear());
    const [paperYearDraft, setPaperYearDraft] = useState<string>("");
    const [savingPaperYear, setSavingPaperYear] = useState(false);

    useEffect(() => {
        checkSession();
    }, []);

    // A narrower result set starts from its first page.
    useEffect(() => {
        setUserPage(0);
    }, [userSearch, userTypeFilter, timeFilter, userSortField, userSortOrder]);

    useEffect(() => {
        setExamPage(0);
    }, [examSearch, filter, examCategory, examSortField, examSortOrder]);

    // The exam group too. Its own effect, because admin-exam-category-filter.test.mjs
    // pins the list above as written.
    useEffect(() => {
        setExamPage(0);
    }, [examGroup]);

    const setSection = (next: Section) => {
        setSectionState(next);
        // replaceState, not location.hash: no history entry per tab and no
        // hashchange scroll. Passing the current state keeps React Router's key.
        window.history.replaceState(window.history.state, '', `#${next}`);
    };

    const checkSession = async () => {
        try {
            const { data: { session } } = await supabase.auth.getSession();
            if (await isAdminEmail(session?.user?.email)) {
                setIsAuthenticated(true);
                loadDashboard();
            }
        } finally {
            // Never leave the page stuck on "Loading..." — fall through to the
            // login form and let the admin sign in again.
            setLoading(false);
        }
    };

    /** Every fetcher reports its own failure, so one bad RPC never blanks the rest. */
    const loadDashboard = async () => {
        await Promise.allSettled([fetchStats(), fetchExams(), fetchCompletionStats(), fetchRecentAttempts(), fetchTimeTrend(), fetchUsers(), fetchExamGroupSettings(), loadPaperYearMax()]);
        setDataLoaded(true);
        setLastUpdated(new Date());
    };

    const handleRefresh = async () => {
        setRefreshing(true);
        try {
            await loadDashboard();
        } finally {
            setRefreshing(false);
        }
    };

    const fetchStats = async () => {
        try {
            const { data, error } = await (supabase.rpc as any)('get_admin_stats');
            if (error) throw error;
            setStats(data as any);
        } catch (error: any) {
            console.error("Error fetching stats:", error);
            toast.error(error.message || "Failed to fetch stats");
            // If RPC fails with access denied but we are logged in, maybe we shouldn't be here
        }
    };

    const fetchExams = async () => {
        try {
            // Use secure RPC to get ALL exams (published and unpublished)
            setExams(await fetchAllRows('admin_get_all_exams'));
        } catch (error: any) {
            console.error("Error fetching exams:", error);
            toast.error("Failed to load exams list");
        }
    };

    const fetchCompletionStats = async () => {
        try {
            const { data, error } = await (supabase.rpc as any)('admin_get_exam_completion_stats');
            if (error) throw error;
            setCompletionStats((data || {}) as Record<string, ExamCompletion>);
            setCompletionStatsMissing(false);
        } catch (error: any) {
            setCompletionStats(null);
            // Not pasted yet is expected, not an error: the columns say what they need.
            if (/does not exist|schema cache|could not find the function/i.test(error?.message || "")) {
                setCompletionStatsMissing(true);
                return;
            }
            console.error("Error fetching completion stats:", error);
            toast.error("Failed to load exam completion stats");
        }
    };

    const fetchTimeTrend = async () => {
        try {
            // Days are cut in the admin's own zone, like every other chart here.
            const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
            const { data, error } = await (supabase.rpc as any)('admin_get_attempt_time_trend', { p_tz: tz });
            if (error) throw error;
            setTimeTrend((data || []) as TimeTrendDay[]);
            setTimeTrendMissing(false);
        } catch (error: any) {
            setTimeTrend(null);
            if (/does not exist|schema cache|could not find the function/i.test(error?.message || "")) {
                setTimeTrendMissing(true);
                return;
            }
            console.error("Error fetching time trend:", error);
            toast.error("Failed to load time spent curves");
        }
    };

    const fetchRecentAttempts = async () => {
        try {
            const { data, error } = await (supabase.rpc as any)('admin_get_recent_attempts', { p_limit: RECENT_ATTEMPTS_LIMIT });
            if (error) throw error;
            setRecentAttempts((data || []) as RecentAttempt[]);
            setRecentAttemptsMissing(false);
        } catch (error: any) {
            setRecentAttempts(null);
            // Not pasted yet is expected: the panel names the file it needs.
            if (/does not exist|schema cache|could not find the function/i.test(error?.message || "")) {
                setRecentAttemptsMissing(true);
                return;
            }
            console.error("Error fetching recent attempts:", error);
            toast.error("Failed to load latest attempts");
        }
    };

    const fetchUsers = async () => {
        try {
            setUsers(await fetchAllRows('admin_get_all_users'));
        } catch (error: any) {
            console.error("Error fetching users:", error);
            toast.error("Failed to load users list");
        }
    };

    /**
     * Categories, the groups above them and the auto-filing rules, in one
     * call. On a database without the migration it resolves (not throws) with
     * the flat category list and groupsKnown = false, so only a real failure
     * reaches the toast.
     */
    const fetchExamGroupSettings = async () => {
        try {
            const settings = await loadExamGroupSettings();
            setCategories(settings.categories);
            setGroups(settings.groups);
            setRules(settings.rules);
            setGroupsKnown(settings.groupsKnown);
        } catch (error: any) {
            console.error("Error fetching categories:", error);
            toast.error("Failed to load categories");
        }
    };

    /**
     * Read the current ceiling. Never toasts on failure: fetchPaperYearMax
     * already falls back to the current year for a database without the
     * migration, and the section below says so in its own words rather than
     * throwing an error at an admin who simply has not pasted the SQL yet.
     */
    const loadPaperYearMax = async () => {
        const year = await fetchPaperYearMax();
        setPaperYearMax(year);
        setPaperYearDraft(String(year));
    };

    /**
     * Move the ceiling to an explicit year. An explicit set rather than an
     * increment, for the same reason the grants are explicit sets: the console
     * knows the value it wants, and a double-click must not walk it twice.
     *
     * Validated here only so the console can say no without a round trip — the
     * RPC enforces the same floor and ceiling server-side.
     */
    const handleSavePaperYearMax = async (year: number) => {
        const thisYear = currentPaperYear();
        if (normalizePaperYearMax(year, thisYear) === null) {
            toast.error(`Pick a year between ${thisYear} and 2100 — creators must always be able to date a paper from this year.`);
            return;
        }
        setSavingPaperYear(true);
        try {
            const result = await savePaperYearMax(year);
            if (!result.ok) {
                toast.error(result.message || "Failed to save the year ceiling");
                return;
            }
            setPaperYearMax(year);
            setPaperYearDraft(String(year));
            toast.success(`Creators can now date papers up to ${year}`);
        } finally {
            setSavingPaperYear(false);
        }
    };

    /** Jump from a figure on the overview to the users behind it. */
    const showUsers = ({ type = 'all', time = null }: { type?: UserTypeFilter; time?: TimeFilter | null }) => {
        setUserTypeFilter(type);
        setTimeFilter(time);
        setUserSearch("");
        setSection('users');
        window.scrollTo({ top: 0 });
    };

    /** Open the Attempts tab with every filter cleared, or narrowed to a period picked on a curve. */
    const showAttempts = (period: AttemptPeriod | null = null) => {
        setAttemptSearch("");
        setAttemptExam('all');
        setAttemptGroup(ALL_GROUPS);
        setAttemptWhen(period ? 'picked' : 'any');
        setAttemptPicked(period);
        setAttemptStatus('all');
        setAttemptSort('newest');
        setAttemptPage(0);
        setSection('attempts');
        window.scrollTo({ top: 0 });
    };

    const changeAttemptPage = (page: number) => {
        setAttemptPage(page);
        attemptsListRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    const showExams = (status: ExamStatusFilter) => {
        setFilter(status);
        setExamGroup(ALL_GROUPS);
        setExamCategory(ALL_CATEGORIES);
        setExamSearch("");
        setSection('exams');
        window.scrollTo({ top: 0 });
    };

    const changeUserPage = (page: number) => {
        setUserPage(page);
        usersListRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    const changeExamPage = (page: number) => {
        setExamPage(page);
        examsListRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    const applyDatePreset = (preset: 'today' | '7d' | '30d' | 'month' | 'year') => {
        const now = new Date();
        const verb = customDateType === 'signup' ? 'Signed up' : 'Active';
        const presets = {
            today: { start: startOfDay(now), label: `${verb} today` },
            '7d': { start: startOfDay(subDays(now, 6)), label: `${verb} in the last 7 days` },
            '30d': { start: startOfDay(subDays(now, 29)), label: `${verb} in the last 30 days` },
            month: { start: startOfMonth(now), label: `${verb} this month` },
            year: { start: startOfYear(now), label: `${verb} this year` },
        };
        setTimeFilter({ type: customDateType, end: endOfDay(now), ...presets[preset] });
        setCustomFilterOpen(false);
    };

    const applyCustomFilter = () => {
        if (customDateRange?.from && customDateRange?.to) {
            setTimeFilter({
                type: customDateType,
                start: customDateRange.from,
                end: new Date(customDateRange.to.getFullYear(), customDateRange.to.getMonth(), customDateRange.to.getDate(), 23, 59, 59, 999),
                label: `${customDateType === 'signup' ? 'Signed up' : 'Active'} ${format(customDateRange.from, 'dd MMM yyyy')} – ${format(customDateRange.to, 'dd MMM yyyy')}`
            });
            setCustomFilterOpen(false);
        } else {
            toast.error("Please select a complete date range");
        }
    };

    const handleTrendPoint = (kind: 'signup' | 'active', range: TrendRange, point: TrendPoint, type: UserTypeFilter) => {
        const date = new Date((point.day || point.month)!);
        const verb = kind === 'signup' ? 'Signed up' : 'Last active';
        if (range === 'month') {
            showUsers({
                type,
                time: {
                    type: kind,
                    start: new Date(date.getFullYear(), date.getMonth(), date.getDate()),
                    end: new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999),
                    label: `${verb} on ${point.label}`,
                },
            });
        } else {
            showUsers({
                type,
                time: {
                    type: kind,
                    start: new Date(date.getFullYear(), date.getMonth(), 1),
                    end: new Date(date.getFullYear(), date.getMonth() + 1, 0, 23, 59, 59, 999),
                    label: `${verb} in ${point.label} ${date.getFullYear()}`,
                },
            });
        }
    };

    // Derived Analytics from users array to ensure 100% consistency with frontend timezone/filters
    const derivedAnalytics = useMemo(() => {
        if (!users || users.length === 0) {
            return { dau: 0, mau: 0, signups_today: 0, signups_yesterday: 0, signups_month: 0, signups_prev_month_to_date: 0, monthly_trend: [], yearly_trend: [], active_daily_trend: [], active_monthly_trend: [] };
        }

        const now = new Date();
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const yesterdayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
        const yearStart = new Date(now.getFullYear(), 0, 1);
        // "Last month by now": the same moment one month back, clamped to that
        // month's length so 31 March compares against the end of February.
        const prevMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        const prevMonthDays = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
        const prevMonthSamePoint = new Date(now.getFullYear(), now.getMonth() - 1, Math.min(now.getDate(), prevMonthDays), now.getHours(), now.getMinutes(), now.getSeconds());

        let dau = 0;
        let mau = 0;
        let signups_today = 0;
        let signups_yesterday = 0;
        let signups_month = 0;
        let signups_prev_month_to_date = 0;

        // Every bucket counts all users plus each group, so the charts can show
        // any combination. "Creator" is anyone who is not a student, the same
        // split the users filter makes.
        type Counts = Record<SeriesKey, number>;
        const emptyCounts = (): Counts => ({ all: 0, student: 0, creator: 0 });
        const monthlyCounts: Record<string, Counts> = {};
        const yearlyCounts: Record<string, Counts> = {};

        const activeDailyCounts: Record<string, Counts> = {};
        const activeMonthlyCounts: Record<string, Counts> = {};

        // Only buckets inside the window exist, so a date before it is skipped.
        const bump = (buckets: Record<string, Counts>, key: string, user: any) => {
            const bucket = buckets[key];
            if (!bucket) return;
            bucket.all++;
            bucket[user.user_type === 'student' ? 'student' : 'creator']++;
        };

        for (let i = 1; i <= now.getDate(); i++) {
            const d = new Date(now.getFullYear(), now.getMonth(), i);
            const key = format(d, 'yyyy-MM-dd');
            monthlyCounts[key] = emptyCounts();
            activeDailyCounts[key] = emptyCounts();
        }

        for (let i = 0; i <= now.getMonth(); i++) {
            const d = new Date(now.getFullYear(), i, 1);
            const key = format(d, 'yyyy-MM-01');
            yearlyCounts[key] = emptyCounts();
            activeMonthlyCounts[key] = emptyCounts();
        }

        users.forEach(u => {
            if (isReturningSignIn(u)) {
                const activeDate = new Date(lastActiveAt(u)!);
                if (activeDate >= todayStart) dau++;
                if (activeDate >= monthStart) mau++;

                if (activeDate >= monthStart) bump(activeDailyCounts, format(activeDate, 'yyyy-MM-dd'), u);
                if (activeDate >= yearStart) bump(activeMonthlyCounts, format(activeDate, 'yyyy-MM-01'), u);
            }

            if (u.created_at) {
                const createdDate = new Date(u.created_at);
                if (createdDate >= todayStart) signups_today++;
                if (createdDate >= yesterdayStart && createdDate < todayStart) signups_yesterday++;
                if (createdDate >= monthStart) signups_month++;
                if (createdDate >= prevMonthStart && createdDate <= prevMonthSamePoint) signups_prev_month_to_date++;
                if (createdDate >= monthStart) bump(monthlyCounts, format(createdDate, 'yyyy-MM-dd'), u);
                if (createdDate >= yearStart) bump(yearlyCounts, format(createdDate, 'yyyy-MM-01'), u);
            }
        });

        const monthly_trend = Object.keys(monthlyCounts).sort().map(key => {
            const d = new Date(key);
            return { label: format(d, 'dd MMM'), day: key, ...monthlyCounts[key] };
        });

        const yearly_trend = Object.keys(yearlyCounts).sort().map(key => {
            const d = new Date(key);
            return { label: format(d, 'MMM'), month: key, ...yearlyCounts[key] };
        });

        const active_daily_trend = Object.keys(activeDailyCounts).sort().map(key => {
            const d = new Date(key);
            return { label: format(d, 'dd MMM'), day: key, ...activeDailyCounts[key] };
        });

        const active_monthly_trend = Object.keys(activeMonthlyCounts).sort().map(key => {
            const d = new Date(key);
            return { label: format(d, 'MMM'), month: key, ...activeMonthlyCounts[key] };
        });

        return { dau, mau, signups_today, signups_yesterday, signups_month, signups_prev_month_to_date, monthly_trend, yearly_trend, active_daily_trend, active_monthly_trend };
    }, [users]);

    const userById = useMemo(() => new Map(users.map(u => [u.id, u])), [users]);

    const recentSignups = useMemo(() =>
        users
            .filter(u => u.created_at)
            .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
            .slice(0, 6),
        [users]);

    const librarySummary = useMemo(() => {
        const published = exams.filter(e => e.is_published).length;
        const creators = users.filter(u => u.user_type !== 'student');
        return {
            total: exams.length,
            published,
            drafts: exams.length - published,
            creators: creators.length,
            creatorsWithExams: creators.filter(u => (u.exams_created || 0) > 0).length,
            studentAttempts: users.reduce((sum, u) => sum + (u.user_type === 'student' ? (u.exams_attempted || 0) : 0), 0),
        };
    }, [exams, users]);

    // null until the completion stats load (or while their migration is unpasted).
    const libraryTime = useMemo<LibraryTime | null>(() => {
        if (!completionStats) return null;
        const all = Object.values(completionStats);
        return {
            seconds: all.reduce((sum, c) => sum + (Number(c.started_seconds) || 0), 0),
            starters: all.reduce((sum, c) => sum + (Number(c.attempted) || 0), 0),
        };
    }, [completionStats]);

    // Exam library "Finished attempts": attempts where the student submitted
    // the last section, retakes included, all exams added up. Counted the same
    // way as "Student attempts" above it (one per sitting), so the two compare.
    // null until the completion stats load (or while their migration is unpasted).
    const finishedAttempts = useMemo<number | null>(() => {
        if (!completionStats) return null;
        return Object.values(completionStats).reduce((sum, c) => sum + (Number(c.completions) || 0), 0);
    }, [completionStats]);

    const handleToggleVerified = async (user: any) => {
        try {
            const { data, error } = await (supabase.rpc as any)('admin_toggle_verified', {
                target_user_id: user.id
            });
            if (error) throw error;
            toast.success(data ? `Blue tick granted to ${user.username || user.email}` : `Blue tick removed from ${user.username || user.email}`);
            setUsers(prev => prev.map(u => u.id === user.id ? { ...u, is_verified: data } : u));
        } catch (error: any) {
            console.error("Error toggling verified:", error);
            toast.error("Failed to update verification status");
        } finally {
            setVerifyConfirmOpen(false);
            setVerifyTargetUser(null);
        }
    };

    /**
     * Grant or revoke the paper type field (Mock / Previous Year) for one creator.
     *
     * An explicit set, not a toggle: the RPC is told the state we want, so a
     * double-click cannot silently flip the grant back. Off for every account
     * until it is switched on here.
     */
    const handleSetPaperTypeAccess = async (user: any, allow: boolean) => {
        try {
            const { data, error } = await (supabase.rpc as any)('admin_set_paper_type_access', {
                target_user_id: user.id,
                allow,
            });
            if (error) throw error;
            const who = user.username || user.email;
            toast.success(data
                ? `${who} can now tag exams as Mock or Previous Year`
                : `Paper type field removed from ${who}`);
            setUsers(prev => prev.map(u => u.id === user.id ? { ...u, can_set_paper_type: data } : u));
        } catch (error: any) {
            console.error("Error updating paper type access:", error);
            // The RPC and the column arrive in the same hand-pasted migration,
            // so "function does not exist" is the expected pre-migration error
            // and deserves to say which file to paste.
            const message = /does not exist|schema cache/i.test(error?.message || "")
                ? "Apply 20260825000000_add_exam_paper_type.sql first"
                : error?.message || "Failed to update paper type access";
            toast.error(message);
        }
    };

    /**
     * Grant or revoke "Import from PDF" (Gemini extraction inside MockSetu) for
     * one creator. Same shape as the paper-type grant: an explicit set, off for
     * every account until switched on here. The edge function checks the same
     * column on every call, so revoking here really does cut the creator off.
     */
    const handleSetAiImportAccess = async (user: any, allow: boolean) => {
        try {
            const { data, error } = await (supabase.rpc as any)('admin_set_ai_import_access', {
                target_user_id: user.id,
                allow,
            });
            if (error) throw error;
            const who = user.username || user.email;
            toast.success(data
                ? `${who} can now import questions from PDF with Gemini`
                : `AI PDF import removed from ${who}`);
            setUsers(prev => prev.map(u => u.id === user.id ? { ...u, can_use_ai_import: data } : u));
        } catch (error: any) {
            console.error("Error updating AI import access:", error);
            const message = /does not exist|schema cache/i.test(error?.message || "")
                ? "Apply 20260912000000_ai_pdf_import.sql first"
                : error?.message || "Failed to update AI import access";
            toast.error(message);
        }
    };

    /**
     * Grant or revoke "Topic tags" for one creator: the topic chip on every
     * question of their Edit Exam page, and the right to change it. Tagging
     * itself runs for everyone; this only decides who sees it. Same explicit
     * set as the two grants above. An absent key (older SQL) reads as off.
     */
    const handleSetQuestionTopicsAccess = async (user: any, allow: boolean) => {
        try {
            const { data, error } = await (supabase.rpc as any)('admin_set_question_topics_access', {
                target_user_id: user.id,
                allow,
            });
            if (error) throw error;
            const who = user.username || user.email;
            toast.success(data
                ? `${who} can now see and change question topics`
                : `Topic tags removed from ${who}`);
            setUsers(prev => prev.map(u => u.id === user.id ? { ...u, can_view_question_topics: data } : u));
        } catch (error: any) {
            console.error("Error updating topic tags access:", error);
            const message = /does not exist|schema cache/i.test(error?.message || "")
                ? "Apply 20261129000000_question_topics.sql first"
                : error?.message || "Failed to update topic tags access";
            toast.error(message);
        }
    };

    const handleViewAttempts = async (user: any) => {
        setActivityUser(user);
        setActivityMode('attempted');
        setActivityOpen(true);
        setActivityLoading(true);
        setActivityData([]);
        try {
            const { data, error } = await (supabase.rpc as any)('admin_get_user_attempts', {
                target_user_id: user.id,
            });
            if (error) throw error;
            setActivityData(data || []);
        } catch (error: any) {
            console.error("Error fetching user attempts:", error);
            // Migrations are pasted by hand, so name the file that is missing
            // instead of surfacing a bare "function does not exist".
            const message = /does not exist|schema cache/i.test(error?.message || "")
                ? "Apply 20260826000000_admin_user_attempts.sql first"
                : error?.message || "Failed to load attempted exams";
            toast.error(message);
            setActivityOpen(false);
        } finally {
            setActivityLoading(false);
        }
    };

    const handleViewAttempters = async (exam: any) => {
        setAttemptersExam(exam);
        setAttemptersOpen(true);
        setAttemptersLoading(true);
        setAttemptersData([]);
        try {
            const { data, error } = await (supabase.rpc as any)('admin_get_exam_attempters', {
                target_exam_id: exam.id,
            });
            if (error) throw error;
            setAttemptersData(data || []);
        } catch (error: any) {
            console.error("Error fetching exam attempters:", error);
            const message = /does not exist|schema cache|could not find the function/i.test(error?.message || "")
                ? `Apply ${COMPLETION_STATS_MIGRATION} first`
                : error?.message || "Failed to load who attempted this exam";
            toast.error(message);
            setAttemptersOpen(false);
        } finally {
            setAttemptersLoading(false);
        }
    };

    const handleViewCreated = (user: any) => {
        setActivityUser(user);
        setActivityMode('created');
        setActivityOpen(true);
        setActivityLoading(false);
        // The exams list for the Exams Management table already holds every
        // exam with its user_id, so the creator popup filters client-side
        // instead of making another round trip.
        setActivityData(
            exams
                .filter(e => e.user_id === user.id)
                .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        );
    };

    const handleToggleStatus = async (examId: string, currentStatus: boolean) => {
        try {
            const newStatus = !currentStatus;
            const { error } = await (supabase.rpc as any)('admin_update_exam_status', {
                target_exam_id: examId,
                new_status: newStatus
            });

            if (error) throw error;

            toast.success(`Exam ${newStatus ? 'Published' : 'Unpublished'} successfully`);

            // Optimistic update
            setExams(prev => prev.map(e =>
                e.id === examId ? { ...e, is_published: newStatus } : e
            ));
        } catch (error: any) {
            console.error("Error updating exam status:", error);
            toast.error("Failed to update status");
        }
    };

    const handlePreview = async (exam: any) => {
        setPreviewOpen(true);
        setPreviewLoading(true);
        setPreviewExamName(exam.name || "Untitled Exam");
        setPreviewData([]);

        try {
            // Use secure RPC to fetch preview data
            const { data, error } = await (supabase.rpc as any)('admin_get_exam_preview', {
                target_exam_id: exam.id
            });

            if (error) throw error;

            // Data comes back as the structure we expect: [{ name, questions: []... }]
            setPreviewData(data as any || []);

        } catch (error: any) {
            console.error("Error loading preview:", error);
            toast.error("Failed to load exam preview");
        } finally {
            setPreviewLoading(false);
        }
    };

    const handleLogin = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoggingIn(true);
        setLoginError("");

        try {
            // Handle if user entered full email or just ID
            const email = username.includes("@")
                ? username
                : `${username}@mocksetu.in`;

            const { data, error } = await supabase.auth.signInWithPassword({
                email,
                password,
            });

            if (error) throw error;

            if (await isAdminEmail(data.user?.email)) {
                setIsAuthenticated(true);
                loadDashboard();
                toast.success("Welcome back, Admin");
            } else {
                await supabase.auth.signOut();
                setLoginError("This account does not have admin access.");
                toast.error("Unauthorized account");
            }
        } catch (error: any) {
            const message = error?.message === "Invalid login credentials"
                ? "Incorrect email or password."
                : error?.message || "Login failed";
            setLoginError(message);
            toast.error(message);
        } finally {
            setLoggingIn(false);
        }
    };

    const handleLogout = async () => {
        await supabase.auth.signOut();
        setIsAuthenticated(false);
        setDataLoaded(false);
        setLastUpdated(null);
        setStats(null);
        setExams([]);
        setCompletionStats(null);
        setCompletionStatsMissing(false);
        setUsers([]);
        setCategories([]);
        setGroups([]);
        setRules([]);
        setGroupsKnown(null);
        setUsername("");
        setPassword("");
        toast.success("Logged out");
    };

    // Search narrows everything. The exam group then narrows the scope the
    // status and category controls count over and the list draws from; status
    // and category narrow the list. Each control's counts are taken with the
    // other filters applied but not its own, so every option says what
    // choosing it would show.
    const examsMatchingSearch = useMemo(() => {
        if (!examSearch.trim()) return exams;
        const q = examSearch.toLowerCase();
        return exams.filter(e =>
            (e.name || '').toLowerCase().includes(q) ||
            (e.username || '').toLowerCase().includes(q) ||
            (userById.get(e.user_id)?.email || '').toLowerCase().includes(q)
        );
    }, [exams, userById, examSearch]);

    const examGroupIndex = useMemo(() => buildCategoryGroupIndex(categories, groups), [categories, groups]);

    const examsInScope = useMemo(
        () => examsMatchingSearch.filter(e => matchesExamGroup(e, examGroup, examGroupIndex, groups)),
        [examsMatchingSearch, examGroup, examGroupIndex, groups]
    );

    const examStatusCounts = useMemo(() => {
        const scoped = examsInScope.filter(e => matchesExamCategory(e, examCategory));
        const published = scoped.filter(e => e.is_published).length;
        return { all: scoped.length, published, unpublished: scoped.length - published };
    }, [examsInScope, examCategory]);

    const examCategoriesKnown = useMemo(() => exams.some(e => 'exam_category' in e), [exams]);

    // An exam's group comes from its category, so the group filter needs both
    // migrations: without exam_category on the rows every exam would read as
    // "Others".
    const examGroupsUsable = groupsKnown && examCategoriesKnown;

    // Counted over search + status: neither the group filter nor the category
    // filter below it narrows the group counts.
    const examGroupOptions = useMemo(() => examGroupsUsable
        ? buildExamGroupOptions(exams, examsMatchingSearch.filter(e => matchesExamStatus(e, filter)), examGroupIndex, groups)
        : [], [examGroupsUsable, exams, examsMatchingSearch, filter, examGroupIndex, groups]);

    // A refresh, or a group deleted or emptied in Settings, can take away the
    // chosen group; without this the trigger would read "All groups" over an
    // empty list.
    useEffect(() => {
        if (examGroup !== ALL_GROUPS && !examGroupOptions.some(o => o.value === examGroup)) {
            setExamGroup(ALL_GROUPS);
        }
    }, [examGroup, examGroupOptions]);

    // ── Attempts tab ──
    // Search and "When" narrow everything. Group then narrows what the exam
    // dropdown offers; group + exam narrow what the status buttons count; the
    // status buttons narrow the list. The figures above the list describe
    // exactly the list (every filter applied).
    const examById = useMemo(() => new Map(exams.map(e => [e.id, e])), [exams]);
    const attemptGroupOf = (a: RecentAttempt) => {
        const exam = examById.get(a.exam_id);
        return exam ? examGroupValue(exam, examGroupIndex, groups) : OTHERS_STAND_IN_ID;
    };

    const attemptsBase = useMemo(() => {
        const q = attemptSearch.trim().toLowerCase();
        const range = attemptWindow(attemptWhen, attemptPicked);
        return (recentAttempts ?? []).filter(a => {
            if (range) {
                const t = new Date(a.started_at).getTime();
                if (t < range.start || t >= range.end) return false;
            }
            if (!q) return true;
            const u = userById.get(a.user_id);
            return [a.email, a.username, a.full_name, a.exam_name, u?.phone]
                .some(v => typeof v === 'string' && v.toLowerCase().includes(q));
        });
    }, [recentAttempts, attemptSearch, attemptWhen, attemptPicked, userById]);

    const attemptGroupOptions = useMemo(() => {
        if (!examGroupsUsable) return [] as { value: string; label: string; count: number }[];
        const present = new Set((recentAttempts ?? []).map(attemptGroupOf));
        const options = orderGroups(groups)
            .filter(g => present.has(g.id))
            .map(g => ({ value: g.id, label: g.name, count: 0 }));
        if (present.has(OTHERS_STAND_IN_ID)) options.push({ value: OTHERS_STAND_IN_ID, label: OTHERS_GROUP_NAME, count: 0 });
        const byValue = new Map(options.map(o => [o.value, o]));
        for (const a of attemptsBase) {
            const o = byValue.get(attemptGroupOf(a));
            if (o) o.count++;
        }
        return options;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [examGroupsUsable, recentAttempts, attemptsBase, examById, examGroupIndex, groups]);

    const attemptsInGroup = useMemo(
        () => attemptGroup === ALL_GROUPS ? attemptsBase : attemptsBase.filter(a => attemptGroupOf(a) === attemptGroup),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [attemptsBase, attemptGroup, examById, examGroupIndex, groups]
    );

    // Exams in the dropdown: every exam in the loaded list that sits in the
    // chosen group, counted over search + when.
    const attemptExamOptions = useMemo(() => {
        const options = new Map<string, { label: string; count: number }>();
        for (const a of recentAttempts ?? []) {
            if (attemptGroup !== ALL_GROUPS && attemptGroupOf(a) !== attemptGroup) continue;
            if (!options.has(a.exam_id)) options.set(a.exam_id, { label: a.exam_name || "Untitled exam", count: 0 });
        }
        for (const a of attemptsInGroup) {
            const o = options.get(a.exam_id);
            if (o) o.count++;
        }
        return [...options].map(([value, o]) => ({ value, ...o })).sort((a, b) => a.label.localeCompare(b.label));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [recentAttempts, attemptsInGroup, attemptGroup, examById, examGroupIndex, groups]);

    // A group change (or a refresh) can take the chosen exam out of the list.
    useEffect(() => {
        if (attemptExam !== 'all' && !attemptExamOptions.some(o => o.value === attemptExam)) setAttemptExam('all');
    }, [attemptExam, attemptExamOptions]);
    useEffect(() => {
        if (attemptGroup !== ALL_GROUPS && !attemptGroupOptions.some(o => o.value === attemptGroup)) setAttemptGroup(ALL_GROUPS);
    }, [attemptGroup, attemptGroupOptions]);

    const attemptsBeforeStatus = useMemo(
        () => attemptExam === 'all' ? attemptsInGroup : attemptsInGroup.filter(a => a.exam_id === attemptExam),
        [attemptsInGroup, attemptExam]
    );

    const attemptStatusCounts = useMemo(() => {
        const completed = attemptsBeforeStatus.filter(a => a.finished).length;
        return { all: attemptsBeforeStatus.length, completed, not_completed: attemptsBeforeStatus.length - completed };
    }, [attemptsBeforeStatus]);

    const filteredAttempts = useMemo(() => {
        const studentName = (a: RecentAttempt) => (a.email || a.username || "").toLowerCase();
        const time = (a: RecentAttempt) => new Date(a.started_at).getTime();
        const list = attemptsBeforeStatus.filter(a =>
            attemptStatus === 'all' || (attemptStatus === 'completed' ? a.finished : !a.finished));
        return [...list].sort((a, b) => {
            switch (attemptSort) {
                case 'oldest': return time(a) - time(b);
                case 'longest': return Number(b.seconds) - Number(a.seconds) || time(b) - time(a);
                case 'shortest': return Number(a.seconds) - Number(b.seconds) || time(b) - time(a);
                case 'student': return studentName(a).localeCompare(studentName(b)) || time(b) - time(a);
                case 'exam': return (a.exam_name || "").localeCompare(b.exam_name || "") || time(b) - time(a);
                default: return time(b) - time(a);
            }
        });
    }, [attemptsBeforeStatus, attemptStatus, attemptSort]);

    // The figures above the list: exactly the rows the filters leave.
    const attemptSummary = useMemo(() => {
        const list = filteredAttempts;
        const done = list.filter(a => a.finished);
        const seconds = list.reduce((s, a) => s + Math.max(0, Number(a.seconds) || 0), 0);
        const doneSeconds = done.reduce((s, a) => s + Math.max(0, Number(a.seconds) || 0), 0);
        const students = new Set(list.map(a => a.user_id)).size;
        const exams = new Set(list.map(a => a.exam_id)).size;
        return {
            attempts: list.length,
            students,
            exams,
            completed: done.length,
            seconds,
            avgSeconds: list.length ? seconds / list.length : null,
            avgCompletedSeconds: done.length ? doneSeconds / done.length : null,
        };
    }, [filteredAttempts]);

    const examCategoryOptions = useMemo(() => examCategoriesKnown
        ? buildExamCategoryOptions(exams, examsInScope.filter(e => matchesExamStatus(e, filter)), categories, e => matchesExamGroup(e, examGroup, examGroupIndex, groups))
        : [], [examCategoriesKnown, exams, examsInScope, filter, categories, examGroup, examGroupIndex, groups]);

    // A refresh can take away the last exam in the chosen category, and a new
    // group leaves out every category filed elsewhere; without this the
    // trigger would read "All categories" over an empty list.
    useEffect(() => {
        if (examCategory !== ALL_CATEGORIES && !examCategoryOptions.some(o => o.value === examCategory)) {
            setExamCategory(ALL_CATEGORIES);
        }
    }, [examCategory, examCategoryOptions]);

    const filteredExams = useMemo(() => {
        return examsInScope
            .filter(e => matchesExamStatus(e, filter) && matchesExamCategory(e, examCategory))
            .sort((a, b) => {
                const order = examSortOrder === 'asc' ? 1 : -1;
                if (examSortField === 'status') {
                    return ((a.is_published ? 1 : 0) - (b.is_published ? 1 : 0)) * order;
                }
                if (examSortField === 'created_at') {
                    return (new Date(a.created_at).getTime() - new Date(b.created_at).getTime()) * order;
                }
                if (examSortField === 'attempted') {
                    return ((completionStats?.[a.id]?.attempted ?? 0) - (completionStats?.[b.id]?.attempted ?? 0)) * order;
                }
                if (examSortField === 'completed') {
                    return ((completionStats?.[a.id]?.students ?? 0) - (completionStats?.[b.id]?.students ?? 0)) * order;
                }
                if (examSortField === 'avg_time') {
                    // Unfinished exams have no average; they sort below any real one.
                    return ((avgExamSeconds(completionStats?.[a.id]) ?? -1) - (avgExamSeconds(completionStats?.[b.id]) ?? -1)) * order;
                }
                const aVal = (a[examSortField] || '').toString().toLowerCase();
                const bVal = (b[examSortField] || '').toString().toLowerCase();
                return aVal < bVal ? -order : aVal > bVal ? order : 0;
            });
    }, [examsInScope, filter, examCategory, examSortField, examSortOrder, completionStats]);

    const toggleExamSort = (field: ExamSortField) => {
        if (examSortField === field) {
            setExamSortOrder(examSortOrder === 'asc' ? 'desc' : 'asc');
        } else {
            setExamSortField(field);
            setExamSortOrder(field === 'created_at' || field === 'attempted' || field === 'completed' || field === 'avg_time' ? 'desc' : 'asc');
        }
    };

    // Same shape as the exams: date range and search first, then the type
    // counts, then the type filter and sort.
    const usersInScope = useMemo(() => {
        return users
            .filter(u => {
                if (!timeFilter) return true;
                if (timeFilter.type === 'active' && !isReturningSignIn(u)) return false;
                const checkDateStr = timeFilter.type === 'signup' ? u.created_at : lastActiveAt(u);
                if (!checkDateStr) return false;
                const checkDate = new Date(checkDateStr);
                return checkDate >= timeFilter.start && checkDate <= timeFilter.end;
            })
            .filter(u => {
                if (!userSearch.trim()) return true;
                const q = userSearch.toLowerCase();
                return (
                    (u.email || '').toLowerCase().includes(q) ||
                    (u.username || '').toLowerCase().includes(q) ||
                    (u.phone || '').toLowerCase().includes(q) ||
                    (u.id || '').toLowerCase().includes(q)
                );
            });
    }, [users, timeFilter, userSearch]);

    const userTypeCounts = useMemo(() => {
        const students = usersInScope.filter(u => u.user_type === 'student').length;
        return { all: usersInScope.length, student: students, creator: usersInScope.length - students };
    }, [usersInScope]);

    const filteredUsers = useMemo(() => {
        return usersInScope
            .filter(u => {
                if (userTypeFilter === 'student') return u.user_type === 'student';
                if (userTypeFilter === 'creator') return u.user_type !== 'student';
                return true;
            })
            .sort((a, b) => {
                const field = userSortField;
                const order = userSortOrder === 'asc' ? 1 : -1;

                if (field === 'activity') {
                    const aCount = a.user_type === 'student' ? (a.exams_attempted || 0) : (a.exams_created || 0);
                    const bCount = b.user_type === 'student' ? (b.exams_attempted || 0) : (b.exams_created || 0);
                    return (aCount - bCount) * order;
                }

                if (field === 'last_login') {
                    // Never-logged-in sorts as oldest.
                    const aTime = lastActiveAt(a) ? new Date(lastActiveAt(a)!).getTime() : 0;
                    const bTime = lastActiveAt(b) ? new Date(lastActiveAt(b)!).getTime() : 0;
                    return (aTime - bTime) * order;
                }

                const aVal = (a[field] || '').toString().toLowerCase();
                const bVal = (b[field] || '').toString().toLowerCase();
                return aVal < bVal ? -order : aVal > bVal ? order : 0;
            });
    }, [usersInScope, userTypeFilter, userSortField, userSortOrder]);

    const toggleUserSort = (field: UserSortField, firstOrder: 'asc' | 'desc') => {
        if (userSortField === field) setUserSortOrder(userSortOrder === 'asc' ? 'desc' : 'asc');
        else { setUserSortField(field); setUserSortOrder(firstOrder); }
    };

    if (loading) {
        return (
            <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background">
                <BrandMark className="h-12 w-12" />
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading console…
                </p>
            </div>
        );
    }

    if (!isAuthenticated) {
        return (
            <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-4 py-10">
                <SonnerToaster />
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                    style={{ background: 'radial-gradient(60rem 28rem at 50% -8%, hsl(252 87% 57% / 0.12), transparent 70%)' }}
                />
                <div className="relative w-full max-w-sm">
                    <div className="mb-8 flex flex-col items-center text-center">
                        <BrandMark className="h-12 w-12" />
                        <h1 className="mt-4 text-2xl font-bold tracking-tight text-foreground">Admin console</h1>
                        <p className="mt-1 text-sm text-muted-foreground">Sign in with your MockSetu admin account.</p>
                    </div>
                    <div className="rounded-2xl border border-border/70 bg-card p-6 shadow-lg sm:p-7">
                        <form onSubmit={handleLogin} className="space-y-4">
                            <div className="space-y-1.5">
                                <Label htmlFor="admin-id">Admin ID or email</Label>
                                <Input
                                    id="admin-id"
                                    type="text"
                                    autoComplete="username"
                                    autoCapitalize="none"
                                    spellCheck={false}
                                    autoFocus
                                    value={username}
                                    onChange={(e) => { setUsername(e.target.value); setLoginError(""); }}
                                    className="h-11 bg-background"
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="admin-password">Password</Label>
                                <div className="relative">
                                    <Input
                                        id="admin-password"
                                        type={showPassword ? "text" : "password"}
                                        autoComplete="current-password"
                                        value={password}
                                        onChange={(e) => { setPassword(e.target.value); setLoginError(""); }}
                                        className="h-11 bg-background pr-11"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPassword(!showPassword)}
                                        aria-label={showPassword ? "Hide password" : "Show password"}
                                        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-md text-muted-foreground transition-colors hover:text-foreground"
                                    >
                                        {showPassword ? (
                                            <EyeOff className="h-4 w-4" />
                                        ) : (
                                            <Eye className="h-4 w-4" />
                                        )}
                                    </button>
                                </div>
                            </div>
                            {loginError && (
                                <p role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm font-medium text-destructive">
                                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                                    {loginError}
                                </p>
                            )}
                            <Button type="submit" className="h-11 w-full" disabled={loggingIn}>
                                {loggingIn ? (
                                    <>
                                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                        Signing in…
                                    </>
                                ) : "Sign in"}
                            </Button>
                        </form>
                    </div>
                    <p className="mt-6 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
                        <Lock className="h-3 w-3" />
                        Restricted area
                    </p>
                </div>
            </div>
        );
    }

    const loadingData = !dataLoaded;
    const userPageCount = Math.max(1, Math.ceil(filteredUsers.length / PAGE_SIZE));
    const currentUserPage = Math.min(userPage, userPageCount - 1);
    const pagedUsers = filteredUsers.slice(currentUserPage * PAGE_SIZE, (currentUserPage + 1) * PAGE_SIZE);
    const examPageCount = Math.max(1, Math.ceil(filteredExams.length / PAGE_SIZE));
    const currentExamPage = Math.min(examPage, examPageCount - 1);
    const pagedExams = filteredExams.slice(currentExamPage * PAGE_SIZE, (currentExamPage + 1) * PAGE_SIZE);
    const attemptPageCount = Math.max(1, Math.ceil(filteredAttempts.length / PAGE_SIZE));
    const currentAttemptPage = Math.min(attemptPage, attemptPageCount - 1);
    const pagedAttempts = filteredAttempts.slice(currentAttemptPage * PAGE_SIZE, (currentAttemptPage + 1) * PAGE_SIZE);
    // The tab holds the latest RECENT_ATTEMPTS_LIMIT attempts. A period picked on
    // a curve can reach further back than that; say so rather than undercount.
    const attemptsCutOff = (() => {
        if (attemptWhen === 'any' || !recentAttempts || recentAttempts.length < RECENT_ATTEMPTS_LIMIT) return false;
        const oldest = Math.min(...recentAttempts.map(a => new Date(a.started_at).getTime()));
        const range = attemptWindow(attemptWhen, attemptPicked);
        return !!range && range.start < oldest;
    })();
    const attemptFiltersOn = attemptSearch.trim() !== "" || attemptExam !== 'all' || attemptGroup !== ALL_GROUPS || attemptWhen !== 'any' || attemptStatus !== 'all';
    // The migrations the disabled group filter waits for, named on hover. As
    // with categories, exam_category is only known missing once exams arrive.
    const examGroupFilterNeeds = loadingData ? '' : [
        groupsKnown === false && EXAM_GROUPS_MIGRATION,
        exams.length > 0 && !examCategoriesKnown && EXAM_CATEGORY_MIGRATION,
    ].filter(Boolean).join(' and ');
    const userFiltersActive = !!userSearch.trim() || !!timeFilter || userTypeFilter !== 'all';
    const totalAccounts = stats ? stats.total_creators + stats.total_students : null;

    const clearUserFilters = () => {
        setUserSearch("");
        setTimeFilter(null);
        setUserTypeFilter('all');
    };

    const renderUserActions = (user: any) => user.user_type !== 'student' && (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={`Actions for ${user.username || user.email}`}>
                    <MoreVertical className="h-4 w-4" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Creator permissions</DropdownMenuLabel>
                <DropdownMenuItem
                    onClick={() => {
                        setVerifyTargetUser(user);
                        setVerifyConfirmOpen(true);
                    }}
                >
                    <VerifiedSeal size={16} className="mr-2" />
                    {user.is_verified ? 'Remove Blue Tick' : 'Give Blue Tick'}
                </DropdownMenuItem>
                <DropdownMenuItem
                    onClick={() => handleSetPaperTypeAccess(user, !user.can_set_paper_type)}
                >
                    <FileType className="mr-2 h-4 w-4" />
                    {user.can_set_paper_type
                        ? 'Remove Paper Type Field'
                        : 'Allow Paper Type Field'}
                </DropdownMenuItem>
                <DropdownMenuItem
                    onClick={() => handleSetAiImportAccess(user, !user.can_use_ai_import)}
                >
                    <Sparkles className="mr-2 h-4 w-4" />
                    {user.can_use_ai_import
                        ? 'Remove AI PDF Import'
                        : 'Allow AI PDF Import'}
                </DropdownMenuItem>
                <DropdownMenuItem
                    onClick={() => handleSetQuestionTopicsAccess(user, !user.can_view_question_topics)}
                >
                    <Tags className="mr-2 h-4 w-4" />
                    {user.can_view_question_topics
                        ? 'Remove Topic Tags'
                        : 'Allow Topic Tags'}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled className="opacity-50">
                    <Ban className="mr-2 h-4 w-4" />
                    Publish/Unpublish
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );

    // The table's column header already says "Attempted"; the phone list needs the word.
    const renderExamAttempted = (exam: any, labelled = false) => {
        const count = completionStats?.[exam.id]?.attempted ?? 0;
        const text = labelled ? `${formatCount(count)} attempted` : formatCount(count);
        return count > 0 ? (
            <button
                type="button"
                className="font-medium tabular-nums text-primary hover:underline"
                title="See who attempted this exam"
                onClick={() => handleViewAttempters(exam)}
            >
                {text}
            </button>
        ) : (
            <span className="tabular-nums text-muted-foreground">{text}</span>
        );
    };

    const renderUserActivity = (user: any) => user.user_type === 'student' ? (
        (user.exams_attempted || 0) > 0 ? (
            <button
                type="button"
                className="font-medium text-primary hover:underline"
                title="Sittings where at least one question was answered — see which exams"
                onClick={() => handleViewAttempts(user)}
            >
                {user.exams_attempted} attempted
            </button>
        ) : (
            <span className="text-muted-foreground">0 attempted</span>
        )
    ) : (
        (user.exams_created || 0) > 0 ? (
            <button
                type="button"
                className="font-medium text-primary hover:underline"
                title="See which exams were created"
                onClick={() => handleViewCreated(user)}
            >
                {user.exams_created} created
            </button>
        ) : (
            <span className="text-muted-foreground">0 created</span>
        )
    );

    return (
        <div className="min-h-screen bg-background">
            <SonnerToaster />
            {/* `path` is deliberately a placeholder, NOT the real route.
                Anything passed here becomes a string literal in the client
                bundle, and this page's whole point is that its URL is not
                discoverable there — see src/lib/adminRoute.ts. Because `noindex`
                suppresses the canonical and the OpenGraph card entirely, the
                value is never rendered, so a placeholder costs nothing.
                (It previously read "/barnwal3008-admin": a hyphen-for-slash typo
                that also made the old robots.txt rule match nothing.) */}
            <SEO title="Admin | MockSetu" description="Internal admin console." path="/admin" noindex />

            <Tabs value={section} onValueChange={(value) => setSection(value as Section)}>
                <header className="sticky top-0 z-40 border-b border-border/60 bg-background/85 backdrop-blur-xl">
                    {/* One TabsList for every width: below lg it wraps onto its
                        own row under the brand; from lg it sits inline. */}
                    <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 px-4 sm:px-6 lg:px-8">
                        <div className="order-1 flex h-14 items-center gap-2.5 sm:h-16">
                            <BrandMark className="h-8 w-8" />
                            <span className="text-[15px] font-bold tracking-tight text-foreground">
                                Mock<span className="bg-gradient-to-r from-[#6C3EF4] to-[#A855F7] bg-clip-text text-transparent">Setu</span>
                            </span>
                            <span className="rounded-md border border-border bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                Admin
                            </span>
                        </div>

                        <div className="order-2 ml-auto flex items-center gap-1 sm:gap-2 lg:order-3">
                            {lastUpdated && (
                                <span className="hidden text-xs text-muted-foreground md:inline lg:hidden xl:inline">
                                    Updated {format(lastUpdated, 'h:mm a')}
                                </span>
                            )}
                            <Button
                                variant="ghost"
                                size="icon"
                                className="h-9 w-9"
                                onClick={handleRefresh}
                                disabled={refreshing || loadingData}
                                aria-label="Refresh data"
                                title="Refresh data"
                            >
                                <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
                            </Button>
                            <Button variant="outline" size="sm" onClick={handleLogout} className="h-9 gap-2" aria-label="Sign out">
                                <LogOut className="h-4 w-4" />
                                <span className="hidden sm:inline">Sign out</span>
                            </Button>
                        </div>

                        <nav aria-label="Admin sections" className="order-3 w-full pb-3 lg:order-2 lg:ml-4 lg:w-auto lg:pb-0">
                            <TabsList className="grid h-auto w-full grid-cols-6 gap-1 rounded-xl bg-muted/60 p-1 lg:flex lg:w-auto">
                                {SECTIONS.map(({ value, label, icon: Icon }) => (
                                    <TabsTrigger
                                        key={value}
                                        value={value}
                                        className="flex flex-col items-center gap-1 rounded-lg px-1 py-1.5 text-[11px] font-medium text-muted-foreground hover:text-foreground sm:flex-row sm:gap-2 sm:px-3 sm:text-sm data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm"
                                    >
                                        <Icon className="h-4 w-4" />
                                        {label}
                                    </TabsTrigger>
                                ))}
                            </TabsList>
                        </nav>
                    </div>
                </header>

                {/* Refetch keeps the frame: the current numbers dim while the
                    new ones load, rather than collapsing into skeletons. */}
                <main className={cn("mx-auto max-w-7xl px-4 py-6 transition-opacity sm:px-6 sm:py-8 lg:px-8", refreshing && "opacity-60")}>

                    {/* ── Overview ─────────────────────────────────────── */}
                    <TabsContent value="overview" className="mt-0 space-y-6 focus-visible:ring-0 focus-visible:ring-offset-0">
                        <SectionHeader
                            title="Overview"
                            description={format(new Date(), 'EEEE, d MMMM yyyy')}
                        />

                        <div className="grid gap-4 lg:grid-cols-3">
                            <MetricGroup
                                icon={Users}
                                title="Audience"
                                tone="bg-blue-50 text-blue-600"
                                hint={totalAccounts !== null && `${formatCount(totalAccounts)} accounts`}
                            >
                                <Metric
                                    label="Creators"
                                    value={loadingData ? undefined : stats?.total_creators ?? null}
                                    caption={totalAccounts !== null && `${percentOf(stats!.total_creators, totalAccounts)} of accounts`}
                                    onClick={() => showUsers({ type: 'creator' })}
                                />
                                <Metric
                                    label="Students"
                                    value={loadingData ? undefined : stats?.total_students ?? null}
                                    caption={totalAccounts !== null && `${percentOf(stats!.total_students, totalAccounts)} of accounts`}
                                    onClick={() => showUsers({ type: 'student' })}
                                />
                            </MetricGroup>

                            <MetricGroup icon={UserPlus} title="Growth" tone="bg-violet-50 text-violet-600" hint="New sign-ups">
                                <Metric
                                    label="Today"
                                    value={loadingData ? undefined : derivedAnalytics.signups_today}
                                    caption={!loadingData && <Delta value={derivedAnalytics.signups_today - derivedAnalytics.signups_yesterday} against="vs yesterday" />}
                                    onClick={() => {
                                        const now = new Date();
                                        showUsers({ time: { type: 'signup', start: startOfDay(now), end: endOfDay(now), label: 'Signed up today' } });
                                    }}
                                />
                                <Metric
                                    label="This month"
                                    value={loadingData ? undefined : derivedAnalytics.signups_month}
                                    caption={!loadingData && <Delta value={derivedAnalytics.signups_month - derivedAnalytics.signups_prev_month_to_date} against="vs last month" />}
                                    onClick={() => {
                                        const now = new Date();
                                        showUsers({ time: { type: 'signup', start: startOfMonth(now), end: endOfDay(now), label: 'Signed up this month' } });
                                    }}
                                />
                            </MetricGroup>

                            <MetricGroup icon={Activity} title="Engagement" tone="bg-orange-50 text-orange-600" hint="Returning users">
                                <Metric
                                    label="Daily active"
                                    value={loadingData ? undefined : derivedAnalytics.dau}
                                    caption={!loadingData && `${percentOf(derivedAnalytics.dau, derivedAnalytics.mau)} of monthly`}
                                    onClick={() => {
                                        const now = new Date();
                                        showUsers({ time: { type: 'active', start: startOfDay(now), end: endOfDay(now), label: 'Active today' } });
                                    }}
                                />
                                <Metric
                                    label="Monthly active"
                                    value={loadingData ? undefined : derivedAnalytics.mau}
                                    caption={!loadingData && `${percentOf(derivedAnalytics.mau, users.length)} of all users`}
                                    onClick={() => {
                                        const now = new Date();
                                        showUsers({ time: { type: 'active', start: startOfMonth(now), end: endOfDay(now), label: 'Active this month' } });
                                    }}
                                />
                            </MetricGroup>
                        </div>
                        <p className="-mt-2 text-xs text-muted-foreground">
                            Active counts use each account&rsquo;s most recent visit. A visit on the day an account signs up doesn&rsquo;t count.
                        </p>

                        <div className="grid gap-4 lg:grid-cols-2">
                            <TrendCard
                                title="New sign-ups"
                                description={trendTab === 'month' ? 'Daily sign-ups this month' : 'Monthly sign-ups this year'}
                                data={trendTab === 'month' ? derivedAnalytics.monthly_trend : derivedAnalytics.yearly_trend}
                                gradientId="signupWash"
                                storageKey="mocksetu.admin.signupTrend.lines"
                                range={trendTab}
                                onRangeChange={setTrendTab}
                                onPointClick={(point, type) => handleTrendPoint('signup', trendTab, point, type)}
                                loading={loadingData}
                            />
                            <TrendCard
                                title="Active users"
                                description={activeTrendTab === 'month' ? 'Returning users by day of their latest visit' : 'Returning users by month of their latest visit'}
                                data={activeTrendTab === 'month' ? derivedAnalytics.active_daily_trend : derivedAnalytics.active_monthly_trend}
                                gradientId="activeWash"
                                storageKey="mocksetu.admin.activeTrend.lines"
                                range={activeTrendTab}
                                onRangeChange={setActiveTrendTab}
                                onPointClick={(point, type) => handleTrendPoint('active', activeTrendTab, point, type)}
                                loading={loadingData}
                            />
                        </div>

                        <div className="grid gap-4 lg:grid-cols-2">
                            <TimeTrendCard
                                title="Total time spent"
                                description={totalTimeTab === 'month' ? 'Time in attempts started each day this month' : 'Time in attempts started each month this year'}
                                metric="total"
                                data={buildTimePoints(timeTrend ?? [], totalTimeTab)}
                                range={totalTimeTab}
                                onRangeChange={setTotalTimeTab}
                                onPointClick={(point) => showAttempts(point.period)}
                                loading={loadingData}
                                missing={timeTrendMissing}
                                gradientId="totalTimeWash"
                            />
                            <TimeTrendCard
                                title="Avg. time per attempt"
                                description={avgTimeTab === 'month' ? 'Total time ÷ attempts, by day this month' : 'Total time ÷ attempts, by month this year'}
                                metric="avg"
                                data={buildTimePoints(timeTrend ?? [], avgTimeTab)}
                                range={avgTimeTab}
                                onRangeChange={setAvgTimeTab}
                                onPointClick={(point) => showAttempts(point.period)}
                                loading={loadingData}
                                missing={timeTrendMissing}
                                gradientId="avgTimeWash"
                            />
                        </div>

                        <div className="grid gap-4 lg:grid-cols-5">
                            <Panel className="min-w-0 lg:col-span-3">
                                <header className="flex items-center justify-between gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
                                    <div>
                                        <h2 className="text-base font-semibold text-foreground">Latest sign-ups</h2>
                                        <p className="mt-0.5 text-xs text-muted-foreground">Newest accounts first</p>
                                    </div>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        className="gap-1 text-muted-foreground"
                                        onClick={() => {
                                            setUserSortField('created_at');
                                            setUserSortOrder('desc');
                                            showUsers({});
                                        }}
                                    >
                                        View all
                                        <ChevronRight className="h-4 w-4" />
                                    </Button>
                                </header>
                                {loadingData ? (
                                    <ListSkeleton rows={5} />
                                ) : recentSignups.length === 0 ? (
                                    <EmptyState icon={Inbox} title="No accounts yet" />
                                ) : (
                                    <ul className="mt-2 divide-y divide-border/60 px-1 pb-2 sm:px-2">
                                        {recentSignups.map(user => (
                                            <li key={user.id} className="flex items-center gap-3 px-3 py-2.5">
                                                <div className="min-w-0 flex-1"><UserIdentity user={user} /></div>
                                                <span className="hidden sm:inline-flex"><TypeBadge user={user} /></span>
                                                <time
                                                    dateTime={user.created_at}
                                                    title={format(new Date(user.created_at), "d MMM yyyy, h:mm a")}
                                                    className="shrink-0 text-xs text-muted-foreground"
                                                >
                                                    {timeAgo(user.created_at)}
                                                </time>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </Panel>

                            <Panel className="min-w-0 p-4 sm:p-5 lg:col-span-2">
                                <header className="flex items-center justify-between gap-3">
                                    <div>
                                        <h2 className="text-base font-semibold text-foreground">Exam library</h2>
                                        <p className="mt-0.5 text-xs text-muted-foreground">Across all creators</p>
                                    </div>
                                    <Button variant="ghost" size="sm" className="gap-1 text-muted-foreground" onClick={() => showExams('all')}>
                                        Manage
                                        <ChevronRight className="h-4 w-4" />
                                    </Button>
                                </header>
                                {loadingData ? (
                                    <div className="mt-5 space-y-3">
                                        <Skeleton className="h-8 w-24" />
                                        <Skeleton className="h-2 w-full" />
                                        <Skeleton className="h-16 w-full" />
                                    </div>
                                ) : (
                                    <>
                                        <p className="mt-4 text-[28px] font-semibold leading-none tracking-tight text-foreground">
                                            {formatCount(librarySummary.total)}
                                            <span className="ml-2 text-sm font-normal tracking-normal text-muted-foreground">exams</span>
                                        </p>
                                        <div
                                            role="img"
                                            aria-label={`${librarySummary.published} of ${librarySummary.total} exams published`}
                                            className="mt-4 h-2 overflow-hidden rounded-full bg-emerald-100"
                                        >
                                            <div
                                                className="h-full rounded-full bg-emerald-500 transition-[width] duration-500"
                                                style={{ width: librarySummary.total ? `${(librarySummary.published / librarySummary.total) * 100}%` : '0%' }}
                                            />
                                        </div>
                                        <div className="mt-3 grid grid-cols-2 gap-1">
                                            <button type="button" onClick={() => showExams('published')} className="rounded-lg p-2 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                                                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                                                    Published
                                                </span>
                                                <span className="mt-0.5 block text-lg font-semibold text-foreground">{formatCount(librarySummary.published)}</span>
                                            </button>
                                            <button type="button" onClick={() => showExams('unpublished')} className="rounded-lg p-2 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                                                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                                    <span className="h-2 w-2 rounded-full bg-emerald-100 ring-1 ring-emerald-300" />
                                                    Drafts
                                                </span>
                                                <span className="mt-0.5 block text-lg font-semibold text-foreground">{formatCount(librarySummary.drafts)}</span>
                                            </button>
                                        </div>
                                        <dl className="mt-3 space-y-2.5 border-t border-border/60 pt-4 text-sm">
                                            <div className="flex items-center justify-between gap-3">
                                                <dt className="text-muted-foreground">Creators with an exam</dt>
                                                <dd className="font-medium tabular-nums text-foreground">
                                                    {formatCount(librarySummary.creatorsWithExams)} of {formatCount(librarySummary.creators)}
                                                </dd>
                                            </div>
                                            <div className="flex items-center justify-between gap-3">
                                                <dt className="text-muted-foreground">Student attempts</dt>
                                                <dd className="font-medium tabular-nums text-foreground">{formatCount(librarySummary.studentAttempts)}</dd>
                                            </div>
                                            <div className="flex items-center justify-between gap-3">
                                                <dt className="text-muted-foreground" title="Attempts where the student submitted the last section. Retakes count again.">Finished attempts</dt>
                                                {finishedAttempts !== null ? (
                                                    <dd className="font-medium tabular-nums text-foreground">
                                                        {formatCount(finishedAttempts)}
                                                        {librarySummary.studentAttempts > 0 && (
                                                            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                                                                {percentOf(finishedAttempts, librarySummary.studentAttempts)} of attempts
                                                            </span>
                                                        )}
                                                    </dd>
                                                ) : (
                                                    <dd className="text-muted-foreground" title={completionStatsMissing ? `Needs ${COMPLETION_STATS_MIGRATION}` : undefined}>—</dd>
                                                )}
                                            </div>
                                            <div className="flex items-center justify-between gap-3">
                                                <dt className="text-muted-foreground">Avg. time per student</dt>
                                                {libraryTime ? (
                                                    <dd>
                                                        <LibraryTimeValue time={libraryTime}>
                                                            {libraryTime.starters > 0 ? formatSpan(libraryTime.seconds / libraryTime.starters) : "—"}
                                                        </LibraryTimeValue>
                                                    </dd>
                                                ) : (
                                                    <dd className="text-muted-foreground" title={completionStatsMissing ? `Needs ${COMPLETION_STATS_MIGRATION}` : undefined}>—</dd>
                                                )}
                                            </div>
                                            <div className="flex items-center justify-between gap-3">
                                                <dt className="text-muted-foreground">Total time spent</dt>
                                                {libraryTime ? (
                                                    <dd>
                                                        <LibraryTimeValue time={libraryTime} total>
                                                            {formatSpan(libraryTime.seconds)}
                                                        </LibraryTimeValue>
                                                    </dd>
                                                ) : (
                                                    <dd className="text-muted-foreground" title={completionStatsMissing ? `Needs ${COMPLETION_STATS_MIGRATION}` : undefined}>—</dd>
                                                )}
                                            </div>
                                        </dl>
                                    </>
                                )}
                            </Panel>
                        </div>

                        <Panel>
                            <header className="flex items-center justify-between gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
                                <div>
                                    <h2 className="text-base font-semibold text-foreground">Latest attempts</h2>
                                    <p className="mt-0.5 text-xs text-muted-foreground">Newest first · answered at least one question</p>
                                </div>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className="gap-1 text-muted-foreground"
                                    onClick={() => showAttempts()}
                                >
                                    View all
                                    <ChevronRight className="h-4 w-4" />
                                </Button>
                            </header>
                            {loadingData ? (
                                <ListSkeleton rows={5} />
                            ) : recentAttemptsMissing ? (
                                <EmptyState icon={Inbox} title={`Needs ${RECENT_ATTEMPTS_MIGRATION}`} />
                            ) : !recentAttempts || recentAttempts.length === 0 ? (
                                <EmptyState icon={Inbox} title={recentAttempts ? "No attempts yet" : "Couldn't load attempts"} />
                            ) : (
                                <ul className="mt-2 divide-y divide-border/60 px-1 pb-2 sm:px-2">
                                    {recentAttempts.slice(0, 6).map(a => (
                                        <RecentAttemptRow key={`${a.user_id}-${a.exam_id}-${a.started_at}`} attempt={a} user={userById.get(a.user_id)} />
                                    ))}
                                </ul>
                            )}
                        </Panel>
                    </TabsContent>

                    {/* ── Users ────────────────────────────────────────── */}
                    <TabsContent value="users" className="mt-0 space-y-6 focus-visible:ring-0 focus-visible:ring-offset-0">
                        <SectionHeader
                            title="Users"
                            description={loadingData ? "Loading accounts…" : `${formatCount(users.length)} accounts · grant creator permissions and review activity`}
                        />

                        <Panel className="overflow-hidden">
                            <div ref={usersListRef} className="scroll-mt-36 space-y-3 lg:scroll-mt-24 border-b border-border/60 p-3 sm:p-4">
                                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                                    <SearchInput value={userSearch} onChange={setUserSearch} placeholder="Search email, username, phone" />
                                    <div className="flex gap-2">
                                        <Popover open={customFilterOpen} onOpenChange={setCustomFilterOpen}>
                                            <PopoverTrigger asChild>
                                                <Button variant="outline" className={cn("h-10 flex-1 gap-2 sm:flex-none", timeFilter && "border-primary/40 text-primary")}>
                                                    <CalendarIcon className="h-4 w-4" />
                                                    Date range
                                                </Button>
                                            </PopoverTrigger>
                                            {/* Capped to the space Radix measures, so on a phone the
                                                calendar scrolls inside the popover instead of pushing
                                                Apply below the fold. */}
                                            <PopoverContent
                                                className="max-h-[var(--radix-popover-content-available-height)] w-auto max-w-[calc(100vw-2rem)] overflow-y-auto p-0"
                                                align="end"
                                                collisionPadding={16}
                                            >
                                                <div className="space-y-3 p-3">
                                                    <SegmentedControl
                                                        label="Date to filter by"
                                                        className="w-full"
                                                        value={customDateType}
                                                        onChange={setCustomDateType}
                                                        options={[{ value: 'signup', label: 'Signed up' }, { value: 'active', label: 'Last active' }]}
                                                    />
                                                    <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
                                                        {([
                                                            ['today', 'Today'],
                                                            ['7d', 'Last 7 days'],
                                                            ['30d', 'Last 30 days'],
                                                            ['month', 'This month'],
                                                            ['year', 'This year'],
                                                        ] as const).map(([preset, label]) => (
                                                            <button
                                                                key={preset}
                                                                type="button"
                                                                onClick={() => applyDatePreset(preset)}
                                                                className="rounded-md px-2.5 py-1.5 text-left text-sm text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                            >
                                                                {label}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>
                                                <div className="border-t border-border/60 p-3">
                                                    <p className="mb-1 text-xs font-medium text-muted-foreground">Custom range</p>
                                                    <Calendar
                                                        initialFocus
                                                        mode="range"
                                                        defaultMonth={customDateRange?.from}
                                                        selected={customDateRange}
                                                        onSelect={setCustomDateRange}
                                                        numberOfMonths={isMobile ? 1 : 2}
                                                        className="p-0"
                                                    />
                                                    <Button className="mt-3 w-full" onClick={applyCustomFilter} disabled={!customDateRange?.from || !customDateRange?.to}>
                                                        Apply range
                                                    </Button>
                                                </div>
                                            </PopoverContent>
                                        </Popover>
                                        <div className="flex-1 lg:hidden">
                                            <Select
                                                value={`${userSortField}:${userSortOrder}`}
                                                onValueChange={(value) => {
                                                    const [field, order] = value.split(':') as [UserSortField, 'asc' | 'desc'];
                                                    setUserSortField(field);
                                                    setUserSortOrder(order);
                                                }}
                                            >
                                                <SelectTrigger className="h-10" aria-label="Sort users">
                                                    <SelectValue placeholder="Sort" />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="created_at:desc">Newest first</SelectItem>
                                                    <SelectItem value="created_at:asc">Oldest first</SelectItem>
                                                    <SelectItem value="last_login:desc">Recently active</SelectItem>
                                                    <SelectItem value="activity:desc">Most activity</SelectItem>
                                                    <SelectItem value="email:asc">Email A–Z</SelectItem>
                                                    <SelectItem value="user_type:asc">Role</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </div>
                                    </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <SegmentedControl
                                        label="Account type"
                                        className="w-full sm:w-auto"
                                        value={userTypeFilter}
                                        onChange={setUserTypeFilter}
                                        options={[
                                            { value: 'all', label: 'All', count: userTypeCounts.all },
                                            { value: 'student', label: 'Students', count: userTypeCounts.student },
                                            { value: 'creator', label: 'Creators', count: userTypeCounts.creator },
                                        ]}
                                    />
                                    {timeFilter && (
                                        <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/5 py-1 pl-2.5 pr-1 text-xs font-medium text-primary">
                                            <CalendarIcon className="h-3 w-3" />
                                            {timeFilter.label}
                                            <button
                                                type="button"
                                                onClick={() => setTimeFilter(null)}
                                                className="rounded-full p-0.5 transition-colors hover:bg-primary/10"
                                                aria-label="Clear date filter"
                                            >
                                                <X className="h-3 w-3" />
                                            </button>
                                        </span>
                                    )}
                                    {userFiltersActive && (
                                        <button type="button" onClick={clearUserFilters} className="px-1 text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                                            Clear all
                                        </button>
                                    )}
                                </div>
                            </div>

                            {loadingData ? (
                                <ListSkeleton />
                            ) : filteredUsers.length === 0 ? (
                                userFiltersActive ? (
                                    <EmptyState
                                        icon={SearchX}
                                        title="No users match these filters"
                                        description="Try a different search or date range."
                                        action={<Button variant="outline" size="sm" onClick={clearUserFilters}>Clear filters</Button>}
                                    />
                                ) : (
                                    <EmptyState icon={Inbox} title="No users found." />
                                )
                            ) : (
                                <>
                                    {/* Desktop: a sortable table. */}
                                    <div className="hidden overflow-x-auto lg:block">
                                        <table className="w-full text-left text-sm">
                                            <thead className="border-b border-border/60 bg-muted/40 text-xs text-muted-foreground">
                                                <tr>
                                                    <SortHeader label="User" active={userSortField === 'email'} order={userSortOrder} onClick={() => toggleUserSort('email', 'asc')} className="pl-5" />
                                                    <th scope="col" className="px-4 py-3 font-medium">Phone</th>
                                                    <SortHeader label="Role" active={userSortField === 'user_type'} order={userSortOrder} onClick={() => toggleUserSort('user_type', 'asc')} />
                                                    <SortHeader label="Activity" active={userSortField === 'activity'} order={userSortOrder} onClick={() => toggleUserSort('activity', 'desc')} />
                                                    <SortHeader label="Joined" active={userSortField === 'created_at'} order={userSortOrder} onClick={() => toggleUserSort('created_at', 'desc')} />
                                                    <SortHeader label="Last active" title="Most recent sign-in or app visit" active={userSortField === 'last_login'} order={userSortOrder} onClick={() => toggleUserSort('last_login', 'desc')} />
                                                    <th scope="col" className="w-14 px-2 py-3"><span className="sr-only">Actions</span></th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-border/60">
                                                {pagedUsers.map((user) => (
                                                    <tr key={user.id} className="transition-colors hover:bg-muted/30">
                                                        <td className="max-w-[300px] py-3 pl-5 pr-4"><UserIdentity user={user} /></td>
                                                        <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{user.phone || "—"}</td>
                                                        <td className="px-4 py-3"><RoleBadges user={user} /></td>
                                                        <td className="whitespace-nowrap px-4 py-3">{renderUserActivity(user)}</td>
                                                        <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{formatDay(user.created_at)}</td>
                                                        <td className="whitespace-nowrap px-4 py-3 text-muted-foreground"><LastActive user={user} /></td>
                                                        <td className="px-2 py-3 text-right">{renderUserActions(user)}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>

                                    {/* Phones and tablets: one card per account. */}
                                    <ul className="divide-y divide-border/60 lg:hidden">
                                        {pagedUsers.map((user) => (
                                            <li key={user.id} className="p-4">
                                                <div className="flex items-start gap-2">
                                                    <div className="min-w-0 flex-1"><UserIdentity user={user} /></div>
                                                    {renderUserActions(user)}
                                                </div>
                                                <div className="mt-3"><RoleBadges user={user} /></div>
                                                <dl className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-muted/40 px-3 py-2.5 text-xs">
                                                    <div className="min-w-0">
                                                        <dt className="text-muted-foreground">Activity</dt>
                                                        <dd className="mt-0.5">{renderUserActivity(user)}</dd>
                                                    </div>
                                                    <div className="min-w-0">
                                                        <dt className="text-muted-foreground">Joined</dt>
                                                        <dd className="mt-0.5 font-medium text-foreground">{formatDay(user.created_at)}</dd>
                                                    </div>
                                                    <div className="min-w-0">
                                                        <dt className="text-muted-foreground">Last active</dt>
                                                        <dd className="mt-0.5 font-medium text-foreground"><LastActive user={user} /></dd>
                                                    </div>
                                                </dl>
                                            </li>
                                        ))}
                                    </ul>

                                    <Pager page={currentUserPage} pageCount={userPageCount} total={filteredUsers.length} noun="users" onPage={changeUserPage} />
                                </>
                            )}
                        </Panel>
                    </TabsContent>

                    {/* ── Exams ────────────────────────────────────────── */}
                    <TabsContent value="exams" className="mt-0 space-y-6 focus-visible:ring-0 focus-visible:ring-offset-0">
                        <SectionHeader
                            title="Exams"
                            description={loadingData
                                ? "Loading exams…"
                                : `${formatCount(exams.length)} exams · ${formatCount(librarySummary.published)} published · ${formatCount(librarySummary.drafts)} drafts`}
                        />

                        <Panel className="overflow-hidden">
                            <div ref={examsListRef} className="scroll-mt-36 space-y-3 lg:scroll-mt-24 border-b border-border/60 p-3 sm:p-4">
                                {/* The search shares its row only from lg, where Sort moves into the
                                    table header: beside three selects it would be squeezed to nothing. */}
                                <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
                                    <SearchInput value={examSearch} onChange={setExamSearch} placeholder="Search by title or creator" />
                                    {/* Phones: group and category side by side, Sort under them.
                                        Below 340px the three triggers pad 8px, not 12px: at 320px a
                                        column is 127px, 12px leaves "All categories" (90px of Inter)
                                        85px, and it wraps at its space — line-clamp shows "All…". */}
                                    <div className="grid grid-cols-2 gap-2 sm:flex">
                                        <div
                                            className="min-w-0 flex-1 lg:w-52 lg:flex-none"
                                            title={examGroupFilterNeeds ? `Group filter needs ${examGroupFilterNeeds}` : undefined}
                                        >
                                            <Select value={examGroup} onValueChange={setExamGroup} disabled={!examGroupsUsable}>
                                                <SelectTrigger
                                                    className={cn("h-10 px-2 min-[340px]:px-3", examGroup !== ALL_GROUPS && "border-primary/40 text-primary")}
                                                    aria-label="Filter by exam group"
                                                >
                                                    <SelectValue>
                                                        {examGroupOptions.find(o => o.value === examGroup)?.label ?? "All groups"}
                                                    </SelectValue>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value={ALL_GROUPS}>
                                                        All groups
                                                        <span className="ml-2 text-[11px] tabular-nums opacity-60">
                                                            {formatCount(examGroupOptions.reduce((n, o) => n + o.count, 0))}
                                                        </span>
                                                    </SelectItem>
                                                    {examGroupOptions.map(option => (
                                                        <SelectItem key={option.value} value={option.value}>
                                                            {option.label}
                                                            <span className="ml-2 text-[11px] tabular-nums opacity-60">{formatCount(option.count)}</span>
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </div>
                                        <div
                                            className="min-w-0 flex-1 lg:w-52 lg:flex-none"
                                            title={!loadingData && exams.length > 0 && !examCategoriesKnown ? `Category filter needs ${EXAM_CATEGORY_MIGRATION}` : undefined}
                                        >
                                            <Select value={examCategory} onValueChange={setExamCategory} disabled={!examCategoriesKnown}>
                                                <SelectTrigger
                                                    className={cn("h-10 px-2 min-[340px]:px-3", examCategory !== ALL_CATEGORIES && "border-primary/40 text-primary")}
                                                    aria-label="Filter by category"
                                                >
                                                    {/* Children, so the trigger shows the name without the count. */}
                                                    <SelectValue>
                                                        {examCategoryOptions.find(o => o.value === examCategory)?.label ?? "All categories"}
                                                    </SelectValue>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value={ALL_CATEGORIES}>
                                                        All categories
                                                        {/* Opacity, not a muted colour: it must stay legible on the highlighted row. */}
                                                        <span className="ml-2 text-[11px] tabular-nums opacity-60">
                                                            {formatCount(examCategoryOptions.reduce((n, o) => n + o.count, 0))}
                                                        </span>
                                                    </SelectItem>
                                                    {examCategoryOptions.map(option => (
                                                        <SelectItem key={option.value} value={option.value}>
                                                            {option.label}
                                                            <span className="ml-2 text-[11px] tabular-nums opacity-60">{formatCount(option.count)}</span>
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </div>
                                        <div className="col-span-2 min-w-0 flex-1 lg:hidden">
                                            <Select
                                                value={`${examSortField}:${examSortOrder}`}
                                                onValueChange={(value) => {
                                                    const [field, order] = value.split(':') as [ExamSortField, 'asc' | 'desc'];
                                                    setExamSortField(field);
                                                    setExamSortOrder(order);
                                                }}
                                            >
                                                <SelectTrigger className="h-10 px-2 min-[340px]:px-3" aria-label="Sort exams">
                                                    <SelectValue placeholder="Sort" />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="created_at:desc">Newest first</SelectItem>
                                                    <SelectItem value="created_at:asc">Oldest first</SelectItem>
                                                    <SelectItem value="name:asc">Title A–Z</SelectItem>
                                                    <SelectItem value="username:asc">Creator A–Z</SelectItem>
                                                    <SelectItem value="status:desc">Published first</SelectItem>
                                                    {completionStats && <SelectItem value="attempted:desc">Most attempted</SelectItem>}
                                                    {completionStats && <SelectItem value="completed:desc">Most completed</SelectItem>}
                                                    {completionStats && <SelectItem value="avg_time:desc">Longest avg. time</SelectItem>}
                                                </SelectContent>
                                            </Select>
                                        </div>
                                    </div>
                                </div>
                                <SegmentedControl
                                    label="Publish status"
                                    className="w-full sm:w-auto"
                                    value={filter}
                                    onChange={setFilter}
                                    options={[
                                        { value: 'all', label: 'All', count: examStatusCounts.all },
                                        { value: 'published', label: 'Published', count: examStatusCounts.published },
                                        { value: 'unpublished', label: 'Drafts', count: examStatusCounts.unpublished },
                                    ]}
                                />
                            </div>

                            {loadingData ? (
                                <ListSkeleton />
                            ) : filteredExams.length === 0 ? (
                                examSearch.trim() || filter !== 'all' || examGroup !== ALL_GROUPS || examCategory !== ALL_CATEGORIES ? (
                                    <EmptyState
                                        icon={SearchX}
                                        title="No exams match these filters"
                                        // Not "group" before the groups migration: that dropdown is disabled.
                                        description={`Try a different search, ${examGroupsUsable ? 'group, ' : ''}category or status.`}
                                        action={<Button variant="outline" size="sm" onClick={() => { setExamSearch(""); setFilter('all'); setExamCategory(ALL_CATEGORIES); setExamGroup(ALL_GROUPS); }}>Clear filters</Button>}
                                    />
                                ) : (
                                    <EmptyState icon={Inbox} title="No exams found." />
                                )
                            ) : (
                                <>
                                    <div className="hidden overflow-x-auto lg:block">
                                        <table className="w-full text-left text-sm">
                                            <thead className="border-b border-border/60 bg-muted/40 text-xs text-muted-foreground">
                                                <tr>
                                                    <SortHeader label="Exam" active={examSortField === 'name'} order={examSortOrder} onClick={() => toggleExamSort('name')} className="pl-5" />
                                                    <SortHeader label="Creator" active={examSortField === 'username'} order={examSortOrder} onClick={() => toggleExamSort('username')} />
                                                    <SortHeader label="Created" active={examSortField === 'created_at'} order={examSortOrder} onClick={() => toggleExamSort('created_at')} />
                                                    <SortHeader label="Attempted" title="Students who answered at least one question or submitted — click a number to see who" active={examSortField === 'attempted'} order={examSortOrder} onClick={() => toggleExamSort('attempted')} />
                                                    <SortHeader label="Completed" title="Students who submitted the last section" active={examSortField === 'completed'} order={examSortOrder} onClick={() => toggleExamSort('completed')} />
                                                    <SortHeader label="Avg. time" title="Total time ÷ students who completed" active={examSortField === 'avg_time'} order={examSortOrder} onClick={() => toggleExamSort('avg_time')} />
                                                    <SortHeader label="Status" active={examSortField === 'status'} order={examSortOrder} onClick={() => toggleExamSort('status')} />
                                                    <th scope="col" className="w-16 px-4 py-3"><span className="sr-only">Preview</span></th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-border/60">
                                                {pagedExams.map((exam) => (
                                                    <tr key={exam.id} className="transition-colors hover:bg-muted/30">
                                                        <td className="max-w-[360px] py-3 pl-5 pr-4">
                                                            <p className="line-clamp-2 font-medium text-foreground" title={exam.name}>{exam.name || "Untitled Exam"}</p>
                                                            {exam.exam_category?.trim() && (
                                                                <p className="mt-0.5 truncate text-xs text-muted-foreground">{tidyCategory(exam.exam_category)}</p>
                                                            )}
                                                        </td>
                                                        <td className="max-w-[260px] px-4 py-3">
                                                            <p className="truncate font-medium text-foreground">{exam.username || "Unknown"}</p>
                                                            <p className="truncate text-xs text-muted-foreground">{userById.get(exam.user_id)?.email || ""}</p>
                                                        </td>
                                                        <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{formatDay(exam.created_at)}</td>
                                                        {completionStats ? (
                                                            <>
                                                                <td className="whitespace-nowrap px-4 py-3">
                                                                    {renderExamAttempted(exam)}
                                                                </td>
                                                                <td className="whitespace-nowrap px-4 py-3 font-medium text-foreground">
                                                                    <CompletionTip stats={completionStats[exam.id]}>
                                                                        {formatCount(completionStats[exam.id]?.students ?? 0)}
                                                                    </CompletionTip>
                                                                </td>
                                                                <td className="whitespace-nowrap px-4 py-3 text-foreground">
                                                                    <CompletionTip stats={completionStats[exam.id]}>
                                                                        {avgExamSeconds(completionStats[exam.id]) === null ? "—" : formatSpan(avgExamSeconds(completionStats[exam.id])!)}
                                                                    </CompletionTip>
                                                                </td>
                                                            </>
                                                        ) : (
                                                            <>
                                                                <td className="px-4 py-3 text-muted-foreground" title={completionStatsMissing ? `Needs ${COMPLETION_STATS_MIGRATION}` : undefined}>—</td>
                                                                <td className="px-4 py-3 text-muted-foreground" title={completionStatsMissing ? `Needs ${COMPLETION_STATS_MIGRATION}` : undefined}>—</td>
                                                                <td className="px-4 py-3 text-muted-foreground" title={completionStatsMissing ? `Needs ${COMPLETION_STATS_MIGRATION}` : undefined}>—</td>
                                                            </>
                                                        )}
                                                        <td className="px-4 py-3">
                                                            <div className="flex items-center gap-3">
                                                                <Switch
                                                                    checked={exam.is_published}
                                                                    onCheckedChange={() => handleToggleStatus(exam.id, exam.is_published)}
                                                                    aria-label={`${exam.is_published ? 'Unpublish' : 'Publish'} ${exam.name || 'exam'}`}
                                                                />
                                                                <PublishedState published={exam.is_published} />
                                                            </div>
                                                        </td>
                                                        <td className="px-4 py-3 text-right">
                                                            <Button
                                                                variant="ghost"
                                                                size="icon"
                                                                className="h-8 w-8"
                                                                title="Quick Glance"
                                                                aria-label={`Preview ${exam.name || 'exam'}`}
                                                                onClick={() => handlePreview(exam)}
                                                            >
                                                                <Eye className="h-4 w-4" />
                                                            </Button>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>

                                    <ul className="divide-y divide-border/60 lg:hidden">
                                        {pagedExams.map((exam) => (
                                            <li key={exam.id} className="p-4">
                                                <p className="line-clamp-2 font-medium text-foreground">{exam.name || "Untitled Exam"}</p>
                                                <p className="mt-1 truncate text-xs text-muted-foreground">
                                                    {exam.username || "Unknown"}
                                                    {userById.get(exam.user_id)?.email && ` · ${userById.get(exam.user_id)?.email}`}
                                                </p>
                                                <p className="mt-0.5 text-xs text-muted-foreground">
                                                    Created {formatDay(exam.created_at)}
                                                    {exam.exam_category?.trim() && ` · ${tidyCategory(exam.exam_category)}`}
                                                </p>
                                                {completionStats && (
                                                    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs">
                                                        {renderExamAttempted(exam, true)}
                                                        <span className="text-muted-foreground" aria-hidden="true">·</span>
                                                        <Popover>
                                                            <PopoverTrigger asChild>
                                                                <button
                                                                    type="button"
                                                                    className="inline-flex items-center gap-1 rounded tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                                >
                                                                    {formatCount(completionStats[exam.id]?.students ?? 0)} completed
                                                                    {avgExamSeconds(completionStats[exam.id]) !== null && ` · avg ${formatSpan(avgExamSeconds(completionStats[exam.id])!)}`}
                                                                    <Info className="h-3.5 w-3.5 text-muted-foreground" aria-label="How this is worked out" />
                                                                </button>
                                                            </PopoverTrigger>
                                                            <PopoverContent side="top" className="w-72 p-3 text-xs">
                                                                <CompletionFormula stats={completionStats[exam.id]} />
                                                            </PopoverContent>
                                                        </Popover>
                                                    </div>
                                                )}
                                                <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-muted/40 px-3 py-2">
                                                    <div className="flex items-center gap-3">
                                                        <Switch
                                                            checked={exam.is_published}
                                                            onCheckedChange={() => handleToggleStatus(exam.id, exam.is_published)}
                                                            aria-label={`${exam.is_published ? 'Unpublish' : 'Publish'} ${exam.name || 'exam'}`}
                                                        />
                                                        <PublishedState published={exam.is_published} />
                                                    </div>
                                                    <Button variant="outline" size="sm" className="h-8 gap-1.5 bg-background" onClick={() => handlePreview(exam)}>
                                                        <Eye className="h-3.5 w-3.5" />
                                                        Preview
                                                    </Button>
                                                </div>
                                            </li>
                                        ))}
                                    </ul>

                                    <Pager page={currentExamPage} pageCount={examPageCount} total={filteredExams.length} noun="exams" onPage={changeExamPage} />
                                </>
                            )}
                        </Panel>
                    </TabsContent>

                    {/* ── Settings ─────────────────────────────────────── */}
                    {/* ── Attempts ─────────────────────────────────────── */}
                    <TabsContent value="attempts" className="mt-0 space-y-6 focus-visible:ring-0 focus-visible:ring-offset-0">
                        <SectionHeader
                            title="Attempts"
                            description={loadingData
                                ? "Loading attempts…"
                                : recentAttempts
                                    ? `${recentAttempts.length >= RECENT_ATTEMPTS_LIMIT ? `The latest ${formatCount(RECENT_ATTEMPTS_LIMIT)} attempts (older ones are not loaded)` : `All ${formatCount(recentAttempts.length)} attempts`} · completed = submitted the last section · a creator sitting their own exam is not listed`
                                    : undefined}
                        />

                        <Panel className="overflow-hidden">
                            <div ref={attemptsListRef} className="scroll-mt-36 space-y-3 lg:scroll-mt-24 border-b border-border/60 p-3 sm:p-4">
                                <SearchInput
                                    value={attemptSearch}
                                    onChange={(v) => { setAttemptSearch(v); setAttemptPage(0); }}
                                    placeholder="Search student email, username or exam"
                                />
                                <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                                    <div className="min-w-0" title={examGroupFilterNeeds ? `Group filter needs ${examGroupFilterNeeds}` : undefined}>
                                        <Select value={attemptGroup} onValueChange={(v) => { setAttemptGroup(v); setAttemptPage(0); }} disabled={!examGroupsUsable}>
                                            <SelectTrigger
                                                className={cn("h-10 px-2 min-[340px]:px-3", attemptGroup !== ALL_GROUPS && "border-primary/40 text-primary")}
                                                aria-label="Filter by exam group"
                                            >
                                                <SelectValue>
                                                    <span className="line-clamp-1">
                                                        {attemptGroupOptions.find(o => o.value === attemptGroup)?.label ?? "All groups"}
                                                    </span>
                                                </SelectValue>
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value={ALL_GROUPS}>
                                                    All groups
                                                    <span className="ml-2 text-[11px] tabular-nums opacity-60">{formatCount(attemptsBase.length)}</span>
                                                </SelectItem>
                                                {attemptGroupOptions.map(option => (
                                                    <SelectItem key={option.value} value={option.value}>
                                                        {option.label}
                                                        <span className="ml-2 text-[11px] tabular-nums opacity-60">{formatCount(option.count)}</span>
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </div>
                                    <div className="min-w-0">
                                        <Select value={attemptExam} onValueChange={(v) => { setAttemptExam(v); setAttemptPage(0); }}>
                                            <SelectTrigger
                                                className={cn("h-10 px-2 min-[340px]:px-3", attemptExam !== 'all' && "border-primary/40 text-primary")}
                                                aria-label="Filter by exam"
                                            >
                                                <SelectValue>
                                                    <span className="line-clamp-1">
                                                        {attemptExamOptions.find(o => o.value === attemptExam)?.label ?? "All exams"}
                                                    </span>
                                                </SelectValue>
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="all">
                                                    All exams
                                                    <span className="ml-2 text-[11px] tabular-nums opacity-60">{formatCount(attemptsInGroup.length)}</span>
                                                </SelectItem>
                                                {attemptExamOptions.map(option => (
                                                    <SelectItem key={option.value} value={option.value}>
                                                        {option.label}
                                                        <span className="ml-2 text-[11px] tabular-nums opacity-60">{formatCount(option.count)}</span>
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </div>
                                    <div className="min-w-0">
                                        <Select value={attemptWhen} onValueChange={(v) => { setAttemptWhen(v as AttemptWhen); setAttemptPage(0); }}>
                                            <SelectTrigger
                                                className={cn("h-10 px-2 min-[340px]:px-3", attemptWhen !== 'any' && "border-primary/40 text-primary")}
                                                aria-label="When the attempt started"
                                            >
                                                <SelectValue>
                                                    <span className="line-clamp-1">
                                                        {attemptWhen === 'picked' ? (attemptPicked?.label ?? 'Any time') : ATTEMPT_WHEN_LABEL[attemptWhen]}
                                                    </span>
                                                </SelectValue>
                                            </SelectTrigger>
                                            <SelectContent>
                                                {(Object.keys(ATTEMPT_WHEN_LABEL) as Exclude<AttemptWhen, 'picked'>[]).map(w => (
                                                    <SelectItem key={w} value={w}>{ATTEMPT_WHEN_LABEL[w]}</SelectItem>
                                                ))}
                                                {attemptPicked && <SelectItem value="picked">{attemptPicked.label}</SelectItem>}
                                            </SelectContent>
                                        </Select>
                                    </div>
                                    <div className="min-w-0">
                                        <Select value={attemptSort} onValueChange={(v) => { setAttemptSort(v as AttemptSort); setAttemptPage(0); }}>
                                            <SelectTrigger className="h-10 px-2 min-[340px]:px-3" aria-label="Sort attempts">
                                                <SelectValue placeholder="Sort" />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="newest">Newest first</SelectItem>
                                                <SelectItem value="oldest">Oldest first</SelectItem>
                                                <SelectItem value="longest">Most time spent</SelectItem>
                                                <SelectItem value="shortest">Least time spent</SelectItem>
                                                <SelectItem value="student">Student A–Z</SelectItem>
                                                <SelectItem value="exam">Exam A–Z</SelectItem>
                                            </SelectContent>
                                        </Select>
                                    </div>
                                </div>
                                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                    <SegmentedControl
                                        label="Completion"
                                        className="w-full sm:w-auto"
                                        value={attemptStatus}
                                        onChange={(v) => { setAttemptStatus(v); setAttemptPage(0); }}
                                        options={[
                                            { value: 'all', label: 'All', count: attemptStatusCounts.all },
                                            { value: 'completed', label: 'Completed', count: attemptStatusCounts.completed },
                                            { value: 'not_completed', label: 'Not completed', count: attemptStatusCounts.not_completed },
                                        ]}
                                    />
                                    {attemptFiltersOn && (
                                        <Button variant="ghost" size="sm" className="self-start text-muted-foreground sm:self-auto" onClick={() => showAttempts()}>
                                            <X className="mr-1 h-3.5 w-3.5" />
                                            Clear filters
                                        </Button>
                                    )}
                                </div>
                            </div>

                            {attemptsCutOff && (
                                <p className="flex items-start gap-2 border-b border-border/60 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">
                                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                    Only the latest {formatCount(RECENT_ATTEMPTS_LIMIT)} attempts are listed here, so this period is incomplete. The Overview curve counts all of them.
                                </p>
                            )}
                            {/* What the list below adds up to. Follows every filter. */}
                            {!loadingData && recentAttempts && filteredAttempts.length > 0 && (
                                <div className="grid grid-cols-2 divide-border/60 border-b border-border/60 bg-muted/20 p-1.5 lg:grid-cols-4 lg:divide-x">
                                    <StatTile
                                        label="Attempts"
                                        value={formatCount(attemptSummary.attempts)}
                                        caption={`${formatCount(attemptSummary.students)} ${attemptSummary.students === 1 ? 'student' : 'students'} · ${formatCount(attemptSummary.exams)} ${attemptSummary.exams === 1 ? 'exam' : 'exams'}`}
                                    />
                                    <StatTile
                                        label="Completed"
                                        value={formatCount(attemptSummary.completed)}
                                        caption={`${percentOf(attemptSummary.completed, attemptSummary.attempts)} of attempts`}
                                        title="Attempts where the student submitted the last section"
                                    />
                                    <StatTile
                                        label="Total time spent"
                                        value={formatSpan(attemptSummary.seconds)}
                                        caption="Across these attempts"
                                        title="Time spent in every attempt listed, finished or not"
                                    />
                                    <StatTile
                                        label="Avg. time per attempt"
                                        value={attemptSummary.avgSeconds === null ? "—" : formatSpan(attemptSummary.avgSeconds)}
                                        caption={attemptSummary.avgCompletedSeconds === null ? "No completed attempts" : `Completed ones: ${formatSpan(attemptSummary.avgCompletedSeconds)}`}
                                        title="Total time ÷ attempts. The caption averages only the completed attempts."
                                    />
                                </div>
                            )}

                            {loadingData ? (
                                <ListSkeleton />
                            ) : recentAttemptsMissing ? (
                                <EmptyState icon={Inbox} title={`Needs ${RECENT_ATTEMPTS_MIGRATION}`} />
                            ) : !recentAttempts ? (
                                <EmptyState icon={AlertCircle} title="Couldn't load attempts" description="Try the refresh button at the top." />
                            ) : filteredAttempts.length === 0 ? (
                                attemptFiltersOn ? (
                                    <EmptyState
                                        icon={SearchX}
                                        title="No attempts match these filters"
                                        description="Try a different search, group, exam, date or status."
                                        action={<Button variant="outline" size="sm" onClick={() => showAttempts()}>Clear filters</Button>}
                                    />
                                ) : (
                                    <EmptyState icon={Inbox} title="No attempts yet" />
                                )
                            ) : (
                                <>
                                    <ul className="divide-y divide-border/60 px-1 py-1 sm:px-2">
                                        {pagedAttempts.map(a => (
                                            <RecentAttemptRow key={`${a.user_id}-${a.exam_id}-${a.started_at}`} attempt={a} user={userById.get(a.user_id)} />
                                        ))}
                                    </ul>
                                    <Pager page={currentAttemptPage} pageCount={attemptPageCount} total={filteredAttempts.length} noun="attempts" onPage={changeAttemptPage} />
                                </>
                            )}
                        </Panel>
                    </TabsContent>

                    <TabsContent value="settings" className="mt-0 space-y-6 focus-visible:ring-0 focus-visible:ring-offset-0">
                        <SectionHeader title="Settings" description="Lists creators choose from when they set up an exam, and the exam groups students browse them by." />

                        <div className="grid items-start gap-4 lg:grid-cols-2">
                            {/* Categories and groups share one state: a category moved or a group
                                renamed in either panel shows in the other, and in the Exams tab's
                                group filter, without a refetch. The left column stacks Categories
                                over Paper years so the taller Groups panel on the right leaves no
                                empty cell beside it. */}
                            <div className="space-y-4">
                            <ExamCategoriesPanel
                                categories={categories}
                                onCategoriesChange={setCategories}
                                groups={groups}
                                onGroupsChange={setGroups}
                                rules={rules}
                                onRulesChange={setRules}
                                loading={loadingData}
                                exams={exams}
                                examCategoriesKnown={examCategoriesKnown}
                                groupsKnown={groupsKnown}
                            />

                            {/* Paper Years — how far ahead a paper may be dated.
                                Sits with Exam Categories and Exam Groups because it is the same
                                kind of thing: a list creators choose from, curated here. */}
                            <Panel>
                                <header className="flex items-start gap-3 border-b border-border/60 p-4 sm:p-5">
                                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                                        <CalendarIcon className="h-4 w-4" />
                                    </span>
                                    <div className="min-w-0">
                                        <h2 className="text-base font-semibold text-foreground">Paper years</h2>
                                        <p className="mt-0.5 text-sm text-muted-foreground">
                                            Creators picking <span className="font-medium text-foreground">Previous Year Paper</span> choose a year from {paperYearMax} back to {PAPER_YEAR_MIN}.
                                        </p>
                                    </div>
                                </header>
                                <div className="space-y-5 p-4 sm:p-5">
                                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/40 p-4">
                                        <div>
                                            <p className="text-xs text-muted-foreground">Years creators can pick</p>
                                            <p className="mt-0.5 text-2xl font-semibold tracking-tight text-foreground">{PAPER_YEAR_MIN}–{paperYearMax}</p>
                                        </div>
                                        {/* The common case, as one click. Exam cycles are named for
                                            the year ahead, so "we need next year now" is the only
                                            reason this setting usually moves. */}
                                        <Button
                                            variant="outline"
                                            onClick={() => handleSavePaperYearMax(paperYearMax + 1)}
                                            disabled={savingPaperYear || paperYearMax >= 2100}
                                            className="gap-2 whitespace-nowrap bg-background"
                                        >
                                            <Plus className="h-4 w-4" />
                                            Add {paperYearMax + 1}
                                        </Button>
                                    </div>

                                    <div>
                                        <Label htmlFor="paper-year-max" className="text-xs font-medium text-muted-foreground">
                                            Newest year a paper can be dated
                                        </Label>
                                        <div className="mt-2 flex items-center gap-2">
                                            <Input
                                                id="paper-year-max"
                                                type="number"
                                                inputMode="numeric"
                                                min={currentPaperYear()}
                                                max={2100}
                                                className="h-10 w-32 bg-background"
                                                value={paperYearDraft}
                                                onChange={(e) => setPaperYearDraft(e.target.value)}
                                                onKeyDown={(e) => { if (e.key === 'Enter') handleSavePaperYearMax(Number(paperYearDraft)); }}
                                            />
                                            <Button
                                                onClick={() => handleSavePaperYearMax(Number(paperYearDraft))}
                                                disabled={savingPaperYear || paperYearDraft.trim() === "" || Number(paperYearDraft) === paperYearMax}
                                                className="h-10 whitespace-nowrap"
                                            >
                                                {savingPaperYear ? "Saving..." : "Save"}
                                            </Button>
                                        </div>
                                    </div>

                                    <div className="space-y-1.5 border-t border-border/60 pt-4 text-sm text-muted-foreground">
                                        <p>
                                            Normally this is just the current year ({currentPaperYear()}). Push it forward when a
                                            cycle named for a future year is already being written — &ldquo;JEE Main 2027&rdquo; papers
                                            are made throughout 2026.
                                        </p>
                                        <p>
                                            Lowering it again never changes a paper that is already dated: those keep their year,
                                            and their creator still sees it in the dropdown.
                                        </p>
                                        <p className="text-xs text-muted-foreground/80 [overflow-wrap:anywhere]">
                                            Needs {PAPER_YEAR_MAX_MIGRATION}. Until that is applied the ceiling stays at the
                                            current year and saving here will say so.
                                        </p>
                                    </div>
                                </div>
                            </Panel>

                            {/* Exam languages — type a name, Add, and every creator can
                                pick it. Loads by itself; names its migration until pasted. */}
                            <ExamLanguagesSettings />

                            {/* Custom tests — the switch and limits for tests students
                                build. Loads by itself; names its migration until pasted. */}
                            <CustomTestsSettings />
                            <CustomTestsAskSettings />
                            </div>

                            <ExamGroupsPanel
                                categories={categories}
                                onCategoriesChange={setCategories}
                                groups={groups}
                                onGroupsChange={setGroups}
                                rules={rules}
                                onRulesChange={setRules}
                                loading={loadingData}
                                exams={exams}
                                examCategoriesKnown={examCategoriesKnown}
                                groupsKnown={groupsKnown}
                            />
                        </div>
                    </TabsContent>

                    <TabsContent value="topics" className="mt-0 space-y-6 focus-visible:ring-0 focus-visible:ring-offset-0">
                        <SectionHeader
                            title="Topics"
                            description="The syllabus every question is tagged against, what the AI added, and whether the tagger is healthy."
                        />
                        <TopicsPanelBoundary>
                            <Suspense fallback={<Panel className="overflow-hidden"><ListSkeleton rows={4} /></Panel>}>
                                <AdminTopicsPanel />
                            </Suspense>
                        </TopicsPanelBoundary>
                    </TabsContent>
                </main>
            </Tabs>

            {/* Verification Confirmation Dialog */}
            <AlertDialog open={verifyConfirmOpen} onOpenChange={setVerifyConfirmOpen}>
                <AlertDialogContent className="w-[calc(100vw-2rem)] rounded-2xl sm:w-full">
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {verifyTargetUser?.is_verified ? 'Remove Blue Tick?' : 'Give Blue Tick?'}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {verifyTargetUser?.is_verified
                                ? `Are you sure you want to remove the blue tick from ${verifyTargetUser?.username || verifyTargetUser?.email}? They will no longer appear as verified across MockSetu.`
                                : `Are you sure you want to give a blue tick to ${verifyTargetUser?.username || verifyTargetUser?.email}? They will appear as "Verified by MockSetu" across the platform.`
                            }
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter className="gap-2 sm:gap-0">
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={() => verifyTargetUser && handleToggleVerified(verifyTargetUser)}>
                            {verifyTargetUser?.is_verified ? 'Remove Blue Tick' : 'Give Blue Tick'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            {/* Preview Dialog */}
            <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
                {/* The questions are the content; there is no summary line to describe it. */}
                <DialogContent aria-describedby={undefined} className="flex max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-4xl flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:w-full">
                    <DialogHeader className="border-b border-border/60 px-5 py-4 pr-12 text-left">
                        <p className="text-xs font-medium text-muted-foreground">Quick glance</p>
                        <DialogTitle className="line-clamp-2 text-lg">{previewExamName}</DialogTitle>
                    </DialogHeader>

                    {previewLoading ? (
                        <div className="flex items-center justify-center gap-2 p-10 text-sm text-muted-foreground">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Loading exam content...
                        </div>
                    ) : (
                        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">
                            {previewData.length === 0 ? (
                                <p className="py-8 text-center text-muted-foreground">No content found for this exam.</p>
                            ) : (
                                <Tabs defaultValue={previewData[0]?.id} className="w-full">
                                    <TabsList className="h-auto w-full flex-nowrap justify-start overflow-x-auto">
                                        {previewData.map((section) => (
                                            <TabsTrigger key={section.id} value={section.id} className="shrink-0">
                                                {section.name} ({(section.questions?.length || 0)})
                                            </TabsTrigger>
                                        ))}
                                    </TabsList>

                                    {previewData.map((section) => (
                                        <TabsContent key={section.id} value={section.id} className="mt-4 space-y-4">
                                            {section.questions && section.questions.length > 0 ? (
                                                section.questions.map((q: any) => (
                                                    <Card key={q.id} className="border-border/70 shadow-none">
                                                        <CardHeader className="p-4 pb-2">
                                                            <CardTitle className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                                                Question {q.question_number}
                                                            </CardTitle>
                                                        </CardHeader>
                                                        <CardContent className="space-y-4 p-4 pt-0">
                                                            {/* Images from fields */}
                                                            {q.image_url && (
                                                                <img
                                                                    src={q.image_url}
                                                                    alt="Question Image"
                                                                    className="max-w-full h-auto rounded-lg mb-2"
                                                                />
                                                            )}
                                                            {q.image_urls && Array.isArray(q.image_urls) && q.image_urls.map((url: string, imgIdx: number) => (
                                                                <img
                                                                    key={imgIdx}
                                                                    src={url}
                                                                    alt={`Question Image ${imgIdx + 1}`}
                                                                    className="max-w-full h-auto rounded-lg mb-2"
                                                                />
                                                            ))}

                                                            {/* Question Text (HTML or Plain) */}
                                                            <div
                                                                className="prose prose-sm max-w-none overflow-x-auto [&>img]:max-w-full [&>img]:h-auto [&>img]:rounded-lg"
                                                                dangerouslySetInnerHTML={{ __html: renderMathInHtml(q.question_text || "") }}
                                                            />
                                                            {(!q.question_text && !q.image_url && (!q.image_urls || q.image_urls.length === 0)) && (
                                                                <p className="text-muted-foreground italic">No text or image content.</p>
                                                            )}

                                                            {/* Options List */}
                                                            <div className="space-y-2">
                                                                {q.options && Array.isArray(q.options) && q.options.map((opt: string, idx: number) => (
                                                                    <div
                                                                        key={idx}
                                                                        className={`p-2.5 rounded-lg border text-sm ${q.correct_answer === String.fromCharCode(65 + idx) || optionMatchKey(q.correct_answer) === optionMatchKey(opt)
                                                                            ? "bg-green-50 border-green-200 text-green-800"
                                                                            : "bg-muted/40 border-border/60"
                                                                            }`}
                                                                    >
                                                                        <span className="font-semibold mr-2">{String.fromCharCode(65 + idx)}.</span>
                                                                        <span dangerouslySetInnerHTML={{ __html: renderMathInRichText(opt) }} />
                                                                        {(q.correct_answer === String.fromCharCode(65 + idx) || optionMatchKey(q.correct_answer) === optionMatchKey(opt)) && (
                                                                            <span className="ml-2 text-xs font-bold text-green-600">(Correct)</span>
                                                                        )}
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </CardContent>
                                                    </Card>
                                                ))
                                            ) : (
                                                <div className="text-center py-8 text-muted-foreground">
                                                    No questions in this section.
                                                </div>
                                            )}
                                        </TabsContent>
                                    ))}
                                </Tabs>
                            )}
                        </div>
                    )}
                </DialogContent>
            </Dialog>

            {/* Exam Attempters Dialog (who sat one exam) */}
            <Dialog open={attemptersOpen} onOpenChange={setAttemptersOpen}>
                <DialogContent className="w-[calc(100vw-1.5rem)] max-w-md rounded-2xl sm:w-full">
                    <DialogHeader className="pr-6 text-left">
                        <DialogTitle>Who attempted</DialogTitle>
                        <DialogDescription>
                            {attemptersExam?.name || "Untitled Exam"}
                            {!attemptersLoading && ` — ${formatCount(attemptersData.length)} ${attemptersData.length === 1 ? 'student' : 'students'}`}
                        </DialogDescription>
                        <p className="text-xs text-muted-foreground/80">
                            Students who answered at least one question or submitted. The creator's own attempts are not counted.
                        </p>
                    </DialogHeader>

                    {attemptersLoading ? (
                        <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Loading students...
                        </div>
                    ) : attemptersData.length === 0 ? (
                        <p className="text-center text-muted-foreground py-10 text-sm">
                            No one has attempted this exam yet.
                        </p>
                    ) : (
                        <div className="max-h-[60vh] overflow-y-auto pr-1 divide-y divide-border/60">
                            {attemptersData.map((person) => {
                                const name = person.full_name?.trim() || person.username || person.email || "Unknown";
                                const finished = person.completions > 0;
                                return (
                                    <div key={person.user_id} className="py-3 flex items-center justify-between gap-3">
                                        <div className="min-w-0">
                                            <p className="text-sm font-medium text-foreground truncate" title={name}>{name}</p>
                                            {person.email && name !== person.email && (
                                                <p className="text-xs text-muted-foreground truncate" title={person.email}>{person.email}</p>
                                            )}
                                            <p className="text-xs text-muted-foreground mt-0.5">
                                                {person.sittings > 1 ? `${person.sittings} times · last ` : ''}
                                                {formatDay(person.last_attempted_at)}
                                            </p>
                                        </div>
                                        <span
                                            className={cn(
                                                "shrink-0 inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset",
                                                finished ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-muted text-muted-foreground ring-border"
                                            )}
                                        >
                                            {finished ? 'Completed' : 'Not finished'}
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </DialogContent>
            </Dialog>

            {/* User Activity Dialog (student attempts / creator's exams) */}
            <Dialog open={activityOpen} onOpenChange={setActivityOpen}>
                <DialogContent className="w-[calc(100vw-1.5rem)] max-w-md rounded-2xl sm:w-full">
                    <DialogHeader className="pr-6 text-left">
                        <DialogTitle>
                            {activityMode === 'attempted' ? 'Attempted Exams' : 'Created Exams'}
                        </DialogTitle>
                        <DialogDescription>
                            {activityUser?.username || activityUser?.email}
                            {!activityLoading && ` — ${activityData.length} ${
                                activityMode === 'attempted'
                                    ? `attempt${activityData.length === 1 ? '' : 's'}`
                                    : `exam${activityData.length === 1 ? '' : 's'}`
                            }`}
                        </DialogDescription>
                        {activityMode === 'attempted' && (
                            // Says what the number counts, because it is smaller
                            // than the raw row count and the difference is the
                            // whole point: opening a paper is not attempting it.
                            <p className="text-xs text-muted-foreground/80">
                                Counts sittings where at least one question was answered.
                            </p>
                        )}
                    </DialogHeader>

                    {activityLoading ? (
                        <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Loading attempts...
                        </div>
                    ) : activityData.length === 0 ? (
                        <p className="text-center text-muted-foreground py-10 text-sm">
                            {activityMode === 'attempted'
                                ? 'No answered attempts found for this user.'
                                : 'No exams found for this creator.'}
                        </p>
                    ) : (
                        <div className="max-h-[60vh] overflow-y-auto pr-1 divide-y divide-border/60">
                            {activityMode === 'attempted' ? (
                                activityData.map((att) => (
                                    <div key={att.attempt_id} className="py-3 flex items-center justify-between gap-3">
                                        <div className="min-w-0">
                                            <p className="text-sm font-medium text-foreground truncate" title={att.exam_name}>
                                                {att.exam_name || "Untitled Exam"}
                                            </p>
                                            <p className="text-xs text-muted-foreground mt-0.5">
                                                {formatDay(att.attempted_at)}
                                            </p>
                                        </div>
                                        {att.attempt_language && (
                                            <span className="shrink-0 inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground ring-1 ring-inset ring-border">
                                                {att.attempt_language}
                                            </span>
                                        )}
                                    </div>
                                ))
                            ) : (
                                activityData.map((exam) => (
                                    <div key={exam.id} className="py-3 flex items-center justify-between gap-3">
                                        <div className="min-w-0">
                                            <p className="text-sm font-medium text-foreground truncate" title={exam.name}>
                                                {exam.name || "Untitled Exam"}
                                            </p>
                                            <p className="text-xs text-muted-foreground mt-0.5">
                                                {formatDay(exam.created_at)}
                                            </p>
                                        </div>
                                        <span className="shrink-0"><PublishedState published={exam.is_published} /></span>
                                    </div>
                                ))
                            )}
                        </div>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    );
};

export default AdminDashboard;
