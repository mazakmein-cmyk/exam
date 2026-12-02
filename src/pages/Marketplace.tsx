import { lazy, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { FileText, BookOpen, Search, ArrowLeft, Share2, MoreVertical, Radio, Plus } from "lucide-react";
import VerifiedBadge from "@/components/VerifiedBadge";
import { getVerificationTier } from "@/lib/verification";
import Navbar from "@/components/Navbar";
import SEO from "@/components/SEO";
import { STATIC_PAGE_SEO } from "@/data/staticPageSeo";
import { MultiSelectDropdown } from "@/components/MultiSelectDropdown";
import { ExamGroupPicker } from "@/components/ExamGroupPicker";
import { orderExamCategories, useExamCategories } from "@/hooks/use-exam-categories";
import {
    GROUP_PARAM,
    canonicalizeGroupSlugs,
    categoryKey,
    parseGroupParam,
} from "@/lib/examGroups";
import {
    type GroupPickerSelection,
    buildPickerGroups,
    cachedGroupOf,
    matchesLibraryGroupFilter,
    selectedGroupNames,
    withOthersGroup,
} from "@/lib/libraryGroupFilter";
import {
    PUBLISHED_EXAMS_QUERY_KEY,
    fetchPublishedExams,
    type PublishedExam,
} from "@/lib/publishedExams";
import { useInfiniteList } from "@/hooks/use-infinite-list";
import LazyDialogHost from "@/components/LazyDialogHost";
import {
    PAPER_TYPE_PYQ,
    matchesPaperTypeFilter,
    matchesPaperYearFilter,
    paperTypeFilterOptions,
    paperTypeLabel,
    parsePaperTypeParam,
    parsePaperYearParam,
    readPaperType,
    readPaperYear,
} from "@/lib/paperType.js";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/components/ui/use-toast";
import { fetchMyParticipatedLiveExams } from "@/services/liveExamService";

// Both of these are behind something the visitor has to do first — finishing
// onboarding, or clicking "Join with code" — so they load on demand instead of
// riding along in the library's own chunk.
const OnboardingModal = lazy(() => import("@/components/OnboardingModal"));
const JoinLiveExamDialog = lazy(() => import("@/components/live/JoinLiveExamDialog"));

// The row shape and its fetch moved to publishedExams.ts so the home page can
// share this page's cache entry — see that module for why.
type Exam = PublishedExam;

import { useUserRole } from "@/hooks/use-user-role";
import { fileExpiredAttempts } from "@/services/attemptFiling";

/**
 * How many cards to put in the DOM before the reader asks for more by scrolling.
 *
 * The filters run over the WHOLE library, so this is purely about how much the
 * browser is asked to lay out at once — nothing becomes unreachable or
 * unsearchable. It matters because each card mounts a dropdown-menu root, and a
 * library of several hundred paid that cost up front on first paint.
 */
const CARD_PAGE_SIZE = 24;

/**
 * Static structured data. Hoisted out of the component so the reference is
 * stable — as an inline literal it was a new object on every render, which (see
 * SEO.tsx) made the whole <head> get rewritten on every keystroke in the search
 * box.
 */
const MARKETPLACE_JSON_LD = [
    {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        "name": "MockSetu (Mockset) Exam Library",
        "alternateName": "Mockset Free Mock Test Library",
        "description": "Free collection of timed mock tests and exam simulations on MockSetu (Mockset) for JEE, NEET, CAT, GATE, and UPSC aspirants.",
        "url": "https://mocksetu.in/marketplace",
        "isPartOf": { "@id": "https://mocksetu.in/#website" },
        "about": [
            { "@type": "Thing", "name": "JEE Main Mock Test" },
            { "@type": "Thing", "name": "NEET Mock Test" },
            { "@type": "Thing", "name": "CAT Mock Test" },
            { "@type": "Thing", "name": "GATE Mock Test" },
            { "@type": "Thing", "name": "UPSC Mock Test" },
            { "@type": "Thing", "name": "Mockset Mock Test Series" },
            { "@type": "Thing", "name": "Online Assessment Platform" }
        ],
        "publisher": { "@id": "https://mocksetu.in/#organization" }
    },
    {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
            { "@type": "ListItem", "position": 1, "name": "Home", "item": "https://mocksetu.in/" },
            { "@type": "ListItem", "position": 2, "name": "Mock Test Library", "item": "https://mocksetu.in/marketplace" }
        ]
    }
];

/**
 * Category filters live in the URL so a filtered library is a shareable link.
 *
 * This is what the exam landing pages point at — /marketplace?category=SSC%20MTS
 * drops an aspirant straight into their own papers instead of the full library.
 * Accepts both ?category=A&category=B and ?category=A,B.
 */
const parseCategoryParam = (params: URLSearchParams): string[] => {
    const values = params
        .getAll("category")
        .flatMap((v) => v.split(","))
        .map((v) => v.trim())
        .filter(Boolean);
    return Array.from(new Set(values));
};

/**
 * Snap URL-supplied categories onto the exact casing/spacing used by the exams
 * themselves. Without this the filter compares a hand-written query string
 * against a creator-entered category and silently matches nothing. Returns the
 * original array when nothing moved, so this can't trigger a pointless render.
 *
 * "ssc-mts" and "ssc mts" both have to reach the "SSC MTS" a creator typed:
 * categoryKey, the one identity rule the group filter files categories by
 * too. It keeps every script's letters, where an a-z/0-9 key read every
 * Hindi name as "" and snapped a link onto whichever Hindi category came
 * last; a text with no letters or digits at all keys to nothing and stays
 * as written.
 */
const canonicalizeCategories = (selected: string[], exams: Exam[]): string[] => {
    if (selected.length === 0) return selected;
    const known = new Map<string, string>();
    exams.forEach((e) => {
        const key = e.exam_category ? categoryKey(e.exam_category) : "";
        if (key) known.set(key, e.exam_category);
    });
    let changed = false;
    const next = selected.map((s) => {
        const key = categoryKey(s);
        const hit = key ? known.get(key) : undefined;
        if (hit && hit !== s) {
            changed = true;
            return hit;
        }
        return s;
    });
    return changed ? next : selected;
};

/**
 * The exam-group half of the same filter rides alongside it as ?group=<slug>
 * (parsed and canonicalised by examGroups.ts), so /marketplace?group=engineering
 * is every engineering paper, while an old ?category= link still means exactly
 * what it always did. Until the groups are known (still loading, or a database
 * without 20261202000000_exam_groups.sql) the group half filters nothing: the
 * library is then the one that existed before groups did.
 */
const NO_GROUPS: string[] = [];

/**
 * Creator bylines, fetched as a SECOND query rather than folded into the one
 * above.
 *
 * It cannot be merged — the ids to look up are only known once the exams come
 * back — but it does not have to be waited for either. Splitting it lets the
 * grid paint a full network round trip earlier, with the byline resolving in
 * place. That is the same "paint now, fill in as it arrives" shape the creator
 * dashboard already uses for its participant counts.
 *
 * public_profiles, not profiles: RLS on the base table is own-row only
 * (20260803030000), so reading it here returns nothing and every byline falls
 * back to "Unknown".
 */
type CreatorInfo = { username: string; is_verified: boolean; is_admin_gold: boolean };

const fetchCreators = async (userIds: string[]): Promise<Map<string, CreatorInfo>> => {
    const { data, error } = await supabase
        .from("public_profiles")
        .select("id, username, is_verified, is_admin_gold")
        .in("id", userIds);
    if (error) throw error;
    return new Map(
        (data || []).map((p: any) => [
            p.id as string,
            {
                username: p.username,
                is_verified: p.is_verified ?? false,
                is_admin_gold: p.is_admin_gold ?? false,
            },
        ])
    );
};

/**
 * Where a card goes. This used to be a `window.open(..., '_blank')` behind an
 * onClick, which opened the tab but hid the destination from the browser: no
 * status-bar preview, no "copy link address", no middle-click. As an href on a
 * real anchor the plain click behaves exactly as before and everything the
 * browser does with a link comes back for free.
 */
const examIntroPath = (examId: string) => `/exam/${examId}/intro?from=marketplace`;

/**
 * One library card.
 *
 * Split out and memoized because the search box re-renders this page on every
 * keystroke: without it, typing re-rendered every card in the grid (each with a
 * dropdown-menu root) for a list that had not changed. The callbacks it takes
 * are stable, so a card only re-renders when its own exam or byline changes.
 */
type ExamCardProps = {
    exam: Exam;
    creator?: CreatorInfo;
    creatorsPending: boolean;
    onShare: (examId: string) => void;
};

const ExamCard = memo(({ exam, creator, creatorsPending, onShare }: ExamCardProps) => {
    const tier = getVerificationTier({
        is_admin_gold: creator?.is_admin_gold,
        is_verified: creator?.is_verified,
    });
    // Null for every mock, and for the previous-year papers tagged before the
    // year field existed — the badge just says less in that case.
    const paperYear = readPaperYear(exam);
    return (
        <div className="group flex flex-col justify-between rounded-xl border border-border/60 bg-card hover:shadow-lg hover:shadow-black/5 hover:-translate-y-0.5 transition-all duration-200 overflow-hidden">
            <div className="p-5">
                <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex-1 min-w-0">
                        <h3 className="text-base font-bold text-foreground break-words leading-tight mb-1">{exam.name}</h3>
                        <div className="flex flex-wrap items-center gap-1">
                            {exam.exam_category && (
                                <Badge variant="secondary" className="text-[10px] font-medium">{exam.exam_category}</Badge>
                            )}
                            {/* Only the previous-year papers are called out. Mock is
                                the default and the tab above already says so — a
                                "Mock Exam" chip on every card would be noise. */}
                            {readPaperType(exam) === PAPER_TYPE_PYQ && (
                                <Badge className="text-[10px] font-medium bg-amber-100 text-amber-800 border border-amber-200 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                                    {paperYear ? `Previous Year Paper · ${paperYear}` : "Previous Year Paper"}
                                </Badge>
                            )}
                        </div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" onClick={() => onShare(exam.id)}>
                            <Share2 className="h-3.5 w-3.5" />
                        </Button>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground">
                                    <MoreVertical className="h-3.5 w-3.5" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem asChild>
                                    <Link to={examIntroPath(exam.id)} target="_blank" rel="noopener noreferrer">View Details</Link>
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                </div>
                <p className="text-xs text-muted-foreground line-clamp-2 mb-3">{exam.description || "No description provided."}</p>
                <div className="text-[11px] text-muted-foreground flex items-center gap-1">
                    by{" "}
                    {/* The byline lands one round trip after the card. A placeholder
                        while it is in flight, rather than "Unknown", so the name
                        never appears wrong on its way to being right. */}
                    {creator ? (
                        <>
                            <span className="font-semibold text-[#6C3EF4]">{creator.username || "Unknown"}</span>
                            {tier && <VerifiedBadge size={14} tier={tier} />}
                        </>
                    ) : creatorsPending ? (
                        <span className="inline-block h-3 w-20 rounded bg-muted animate-pulse align-middle" aria-hidden="true" />
                    ) : (
                        <span className="font-semibold text-[#6C3EF4]">Unknown</span>
                    )}
                </div>
            </div>
            <div className="px-5 pb-5">
                <Link
                    to={examIntroPath(exam.id)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full h-9 rounded-xl bg-[#6C3EF4] hover:bg-[#5B2FE3] text-white font-semibold text-sm shadow-md shadow-[#6C3EF4]/20 hover:shadow-[#6C3EF4]/30 hover:-translate-y-px transition-all duration-200 flex items-center justify-center gap-2"
                >
                    <BookOpen className="h-4 w-4" />
                    Take Exam
                </Link>
            </div>
        </div>
    );
});
ExamCard.displayName = "ExamCard";

const Marketplace = () => {
    const { role, loading: roleLoading } = useUserRole();
    const { toast } = useToast();
    const [searchParams, setSearchParams] = useSearchParams();
    const [searchQuery, setSearchQuery] = useState("");
    // Seeded from the URL once, on mount — the landing pages link in pre-filtered.
    const [selectedCategories, setSelectedCategories] = useState<string[]>(() =>
        parseCategoryParam(searchParams)
    );
    // The group half of that filter, seeded the same way. The slugs stay as
    // written until the group list arrives to canonicalise them (see below).
    const [selectedGroups, setSelectedGroups] = useState<string[]>(() =>
        parseGroupParam(searchParams)
    );
    // Mock vs previous-year paper. Same URL treatment as the category filter, so
    // "every SSC MTS previous year paper" is one link. Unlike categories these
    // keys are fixed, so no canonicalization pass is needed — an unrecognized
    // ?type= value is simply dropped and the library shows everything.
    const [selectedPaperTypes, setSelectedPaperTypes] = useState<string[]>(() =>
        parsePaperTypeParam(searchParams)
    );
    // Which years of previous-year paper. This filter only EXISTS alongside the
    // "Previous Year Paper" tick, so a ?year= that arrives without ?type=pyq is
    // dropped on the way in: an active filter the reader cannot see is a
    // library quietly hiding papers for no visible reason.
    const [selectedYears, setSelectedYears] = useState<string[]>(() =>
        parsePaperTypeParam(searchParams).includes(PAPER_TYPE_PYQ)
            ? parsePaperYearParam(searchParams)
            : []
    );
    const [showOnboardingModal, setShowOnboardingModal] = useState(false);
    const [activeTab, setActiveTab] = useState<"mock" | "live">("mock");
    const [joinOpen, setJoinOpen] = useState(false);

    // Joining by code is a student action. Creators are bounced off this page by
    // use-user-role anyway, and a creator account cannot sit an exam at all
    // (see examAccess.ts) — so the button never offers them a dead end. `null`
    // is a visitor who hasn't signed in yet: they get the button, and the live
    // exam screen sends them through student auth and back to the room.
    const canJoinLive = role !== "creator";

    // Lazy filing of abandoned attempts (resume spec): "the student opening
    // the app at all" is the trigger, and this page is the app's front door.
    // Fire-and-forget, once per tab session, no-op for signed-out visitors —
    // see attemptFiling.ts for the cost accounting.
    useEffect(() => {
        void fileExpiredAttempts();
    }, []);

    // Cached by react-query, so coming back from an exam page inside the stale
    // window repaints the library instantly instead of refetching it.
    const {
        data: exams = [],
        isPending: loading,
        error: examsError,
    } = useQuery({ queryKey: PUBLISHED_EXAMS_QUERY_KEY, queryFn: fetchPublishedExams });

    useEffect(() => {
        if (examsError) console.error("Error loading exams:", examsError);
    }, [examsError]);

    const creatorIds = useMemo(
        () => Array.from(new Set(exams.map((e) => e.user_id).filter(Boolean))),
        [exams]
    );

    const { data: creators, isPending: creatorsQueryPending } = useQuery({
        queryKey: ["marketplace", "creators", creatorIds],
        queryFn: () => fetchCreators(creatorIds),
        enabled: creatorIds.length > 0,
    });
    // A disabled query reports `isPending: true` forever, which would leave the
    // byline skeleton up for good if there were ever nothing to look up.
    const creatorsPending = creatorIds.length > 0 && creatorsQueryPending;

    // Only now do we know the real category strings, so this is the first point a
    // URL-supplied filter can be matched to one. canonicalizeCategories returns
    // the SAME array when nothing moved, so this cannot loop.
    useEffect(() => {
        if (exams.length === 0) return;
        setSelectedCategories((prev) => canonicalizeCategories(prev, exams));
    }, [exams]);

    // The admin's exam groups, through the one memoised read the home page and
    // the creator's category picker share. groupsKnown stays false on a
    // database without the migration, and everything below then behaves as
    // the library always has.
    const {
        loading: groupsLoading,
        groups: categoryGroups,
        groupsKnown,
        groupIndex,
    } = useExamCategories();
    const libraryGroups = useMemo(() => withOthersGroup(categoryGroups), [categoryGroups]);
    const groupsReady = groupsKnown && libraryGroups.length > 0;

    // The categories' canonicalisation, for groups: ?group=Engineering snaps
    // onto "engineering", and a slug no group carries is dropped rather than
    // hiding the whole library behind a filter nobody can see or untick. The
    // filter and the picker read this canonical list straight away. The effect
    // below only brings the state into line, and it runs after a paint:
    // filtering on the raw state would let an unknown slug empty the grid for
    // a frame.
    const activeGroups = useMemo(
        () => (groupsReady ? canonicalizeGroupSlugs(selectedGroups, libraryGroups) : NO_GROUPS),
        [groupsReady, selectedGroups, libraryGroups]
    );
    useEffect(() => {
        if (!groupsReady) return;
        setSelectedGroups((prev) => {
            const next = canonicalizeGroupSlugs(prev, libraryGroups);
            return next.length === prev.length && next.every((slug, i) => slug === prev[i]) ? prev : next;
        });
    }, [groupsReady, libraryGroups]);

    // The live tab's data is fetched when the tab is first opened, not on mount.
    // Every visitor pays for a mount-time fetch; almost none of them open this
    // tab, and for a signed-out visitor the request cannot succeed at all. Same
    // approach the creator dashboard already takes with its own live tab.
    const [liveRequested, setLiveRequested] = useState(false);
    const { data: liveExams = [], isPending: livePendingRaw, error: liveError } = useQuery({
        queryKey: ["marketplace", "my-live-exams"],
        queryFn: fetchMyParticipatedLiveExams,
        enabled: liveRequested,
    });
    const loadingLive = liveRequested && livePendingRaw;

    useEffect(() => {
        if (liveError) console.error("Error fetching live exams:", liveError);
    }, [liveError]);

    useEffect(() => {
        const checkProfile = async () => {
            // getSession() reads the persisted session locally; getUser() was a
            // network round trip on every visit just to decide whether to show
            // the onboarding modal.
            const { data: { session } } = await supabase.auth.getSession();
            const user = session?.user;
            if (!user) return;

            // `select("id")` — this only ever asks "does a row exist", and
            // maybeSingle keeps "no row" out of the error channel.
            const { data: profile, error } = await supabase
                .from("profiles")
                .select("id")
                .eq("id", user.id)
                .maybeSingle();

            if (!error && !profile) setShowOnboardingModal(true);
        };

        checkProfile();
    }, []);

    // Only show categories that actually have a published exam — no dead filter
    // options. (Creators still pick from the full admin list when tagging exams.)
    // The exception is a category that is already selected: a shared link can
    // arrive with ?category=X before any published exam carries X, and an option
    // you cannot see in the list is an option you cannot switch back off.
    const categoryOptions = useMemo(() => {
        const examCategories = Array.from(new Set([
            ...(exams.map(e => e.exam_category).filter(Boolean) as string[]),
            ...selectedCategories,
        ]));
        return orderExamCategories(examCategories).map(c => ({ label: c, value: c }));
    }, [exams, selectedCategories]);

    // The same rule one level up, for the group picker: only groups and
    // categories with a published paper behind them, plus whatever is already
    // selected. The counts are papers a student can actually open.
    const pickerGroups = useMemo(
        () =>
            groupsReady
                ? buildPickerGroups({
                      examCategories: exams.map((e) => e.exam_category),
                      groups: libraryGroups,
                      index: groupIndex,
                      selectedGroups: activeGroups,
                      selectedCategories,
                      orderCategories: orderExamCategories,
                  })
                : [],
        [groupsReady, exams, libraryGroups, groupIndex, activeGroups, selectedCategories]
    );

    const paperTypeOptions = useMemo(() => paperTypeFilterOptions(), []);

    // Unlike the two type options, years are NOT a fixed list: offering 1990
    // through today would be 37 rows of which three have papers behind them.
    // So this is derived from what is actually published, newest first — plus
    // anything already selected, because an option you cannot see is an option
    // you cannot switch back off.
    const yearOptions = useMemo(() => {
        const years = new Set<string>(selectedYears);
        for (const exam of exams) {
            const year = readPaperYear(exam);
            if (year !== null) years.add(String(year));
        }
        return Array.from(years)
            .sort((a, b) => Number(b) - Number(a))
            .map((year) => ({ label: year, value: year }));
    }, [exams, selectedYears]);

    // The year dropdown is shown only next to the tick it belongs to, and only
    // when it has something to offer — a database without the migration, or a
    // library whose previous-year papers predate the field, has no years to
    // choose from and gets no empty dropdown.
    const showYearFilter =
        selectedPaperTypes.includes(PAPER_TYPE_PYQ) && yearOptions.length > 0;

    // Keep the URL honest as the user edits filters, so the page they are looking
    // at is always the page they can copy out of the address bar. `replace` keeps
    // Back pointing at wherever they came from rather than at every filter tweak.
    //
    // Every filter writes through writeParams, and each write starts from the
    // one before it. setSearchParams resolves a function update against the
    // params of the render it was made in. The router itself moves at once
    // (no loaders, so the navigation completes inside the call), but this page
    // does not re-render until the click handler has returned, so the writes
    // "Show all exams" makes in one click all started from the same stale URL
    // and the last one won: the address bar kept a ?category= the screen had
    // already dropped. The ref is re-synced only when the URL itself changes
    // (a layout effect, never an assignment during render). A render of this
    // page that lands before the router's own cannot wind it back (that is
    // the order React Router's v7_startTransition would give), and a Link or
    // Back that moves the URL from elsewhere is picked up before the next write.
    const latestParams = useRef(searchParams);
    useLayoutEffect(() => {
        latestParams.current = searchParams;
    }, [searchParams]);
    const writeParams = useCallback((edit: (params: URLSearchParams) => void) => {
        const params = new URLSearchParams(latestParams.current);
        edit(params);
        latestParams.current = params;
        setSearchParams(params, { replace: true });
    }, [setSearchParams]);

    const handleCategoryChange = useCallback((next: string[]) => {
        setSelectedCategories(next);
        writeParams((params) => {
            params.delete("category");
            next.forEach((c) => params.append("category", c));
        });
    }, [writeParams]);

    // The group picker edits both halves of the filter at once (ticking a group
    // drops its categories; unticking one category of a ticked group spells out
    // the rest), so it writes both params together. They may share one link:
    // ?group=ssc&category=JEE%20Main is every SSC paper plus JEE Main.
    const handleGroupPickerChange = useCallback((next: GroupPickerSelection) => {
        setSelectedGroups(next.groups);
        setSelectedCategories(next.categories);
        writeParams((params) => {
            params.delete(GROUP_PARAM);
            next.groups.forEach((g) => params.append(GROUP_PARAM, g));
            params.delete("category");
            next.categories.forEach((c) => params.append("category", c));
        });
    }, [writeParams]);

    // Same contract as handleCategoryChange: the address bar always describes
    // the list on screen, and Back leaves the library rather than replaying
    // every filter tweak.
    const handlePaperTypeChange = useCallback((next: string[]) => {
        setSelectedPaperTypes(next);
        // Untick "Previous Year Paper" and the year goes with it. Leaving it
        // armed would hide papers behind a control that is no longer on screen
        // — and the URL has to forget it too, or a copied link resurrects it.
        const keepYears = next.includes(PAPER_TYPE_PYQ);
        if (!keepYears) setSelectedYears([]);
        writeParams((params) => {
            params.delete("type");
            next.forEach((t) => params.append("type", t));
            if (!keepYears) params.delete("year");
        });
    }, [writeParams]);

    // Same contract again: the address bar always describes the list on screen.
    const handleYearChange = useCallback((next: string[]) => {
        setSelectedYears(next);
        writeParams((params) => {
            params.delete("year");
            next.forEach((y) => params.append("year", y));
        });
    }, [writeParams]);

    // Stable identity so the memoized cards actually stay memoized. (Opening an
    // exam needs no callback at all any more — the card carries its own href.)
    const handleShare = useCallback((examId: string) => {
        const url = `${window.location.origin}/exam/${examId}/intro`;
        navigator.clipboard.writeText(url);
        toast({
            title: "Link copied",
            description: "The exam link has been copied to your clipboard.",
        });
    }, [toast]);


    const visibleExams = useMemo(() => {
        const query = searchQuery.toLowerCase();
        // Both the search and the group filter below ask for each paper's
        // group, and this runs on every keystroke: one lookup per category
        // text for the pass, not one per paper (see cachedGroupOf).
        const groupOf = cachedGroupOf(groupIndex, libraryGroups);
        return exams.filter(exam => {
            const nameMatch = exam.name.toLowerCase().includes(query);
            const categoryMatch = exam.exam_category?.toLowerCase().includes(query);
            // Typing "previous year" finds the papers tagged as such — that label is
            // what the card shows. ONLY the non-default label joins the search:
            // every untagged paper reads as "Mock Exam", so letting that match would
            // return the whole library for a query as short as "m".
            const typeMatch =
                readPaperType(exam) === PAPER_TYPE_PYQ &&
                paperTypeLabel(exam.paper_type).toLowerCase().includes(query);
            // "banking" finds every paper filed under Banking & Insurance: the
            // group name is what the picker calls them, so it is what a reader
            // types. Last in the chain, so the lookup only runs for papers the
            // cheaper checks missed; before the groups are known it finds none.
            const textMatch =
                nameMatch ||
                categoryMatch ||
                typeMatch ||
                (groupOf(exam.exam_category)?.name.toLowerCase().includes(query) ?? false);
            // A ticked group passes every paper filed under it; a ticked
            // category passes that exact category text, as it always has.
            const filterMatch = matchesLibraryGroupFilter(
                exam.exam_category,
                selectedCategories,
                activeGroups,
                groupIndex,
                libraryGroups,
                groupOf
            );
            // An empty selection is "no filter", and an exam with no paper_type
            // (pre-migration row) counts as a mock — never as invisible.
            const paperTypeMatch = matchesPaperTypeFilter(exam, selectedPaperTypes);
            // ANDed with the rest, like every other filter here. An empty
            // selection passes everything; a chosen year excludes the papers
            // that do not claim it, including the ones carrying no year at all.
            const paperYearMatch = matchesPaperYearFilter(exam, selectedYears);
            return textMatch && filterMatch && paperTypeMatch && paperYearMatch;
        });
    }, [exams, searchQuery, selectedCategories, selectedPaperTypes, selectedYears, activeGroups, groupIndex, libraryGroups]);

    // Infinite scroll: cards materialise in batches as the reader comes down the
    // page. Filtering and search still run over the whole library above.
    const {
        visible: shownExams,
        hasMore,
        sentinelRef,
    } = useInfiniteList(visibleExams, CARD_PAGE_SIZE);

    // The live tab gets the same treatment, so both tabs on this page scroll the
    // same way. A student's joined-room list only grows.
    const {
        visible: shownLiveExams,
        hasMore: liveHasMore,
        sentinelRef: liveSentinelRef,
    } = useInfiniteList(liveExams, CARD_PAGE_SIZE);

    const handleTabChange = useCallback((tab: "mock" | "live") => {
        setActiveTab(tab);
        if (tab === "live") setLiveRequested(true);
    }, []);

    const hasActiveFilters =
        selectedCategories.length > 0 ||
        activeGroups.length > 0 ||
        selectedPaperTypes.length > 0 ||
        selectedYears.length > 0;

    // A link that arrives with ?group= cannot be resolved until the groups have
    // loaded. Painting the whole library first and snapping to the filter a
    // moment later would flash every paper at a reader who asked for one group.
    const awaitingGroups = groupsLoading && selectedGroups.length > 0;

    return (
        <div className="min-h-screen bg-background">
            <SEO
                {...STATIC_PAGE_SEO.marketplace}
                jsonLd={MARKETPLACE_JSON_LD}
            />
            <Navbar navButtonLabel="Analytics" navButtonLink="/analytics?from=marketplace" />
            <LazyDialogHost open={showOnboardingModal}>
                <OnboardingModal
                    isOpen={showOnboardingModal}
                    onComplete={() => setShowOnboardingModal(false)}
                />
            </LazyDialogHost>
            <LazyDialogHost open={joinOpen}>
                <JoinLiveExamDialog open={joinOpen} onOpenChange={setJoinOpen} />
            </LazyDialogHost>

            <main className="container mx-auto max-w-7xl px-6 py-8">
                {/* Back Button. `w-fit` is the one class this gained on its way
                    from <button> to <Link>: a button shrink-wraps its content
                    even at display:flex, while a block-level anchor would stretch
                    the full container and turn the whole empty line into a hit
                    target. Same pixels drawn, same area clickable. */}
                <Link
                    to="/"
                    className="mb-6 flex w-fit items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                    <ArrowLeft className="h-4 w-4" />
                    Back to Home
                </Link>

                <div className="flex items-center justify-between mb-8">
                    <div>
                        <div className="flex items-center gap-2 mb-2">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#6C3EF4]/10 border border-[#6C3EF4]/20 text-[11px] font-semibold text-[#A855F7] uppercase tracking-wider">Public Library</span>
                        </div>
                        <h1 className="text-3xl font-bold tracking-tight text-foreground">Exam Library</h1>
                        <p className="text-muted-foreground text-sm mt-1">
                            Browse and take free MockSetu mock tests shared by the community — the same Mockset exam simulator,
                            now with thousands of timed JEE, NEET, CAT, GATE &amp; UPSC papers.
                        </p>
                    </div>
                </div>

                {/* Tabs and the join action share one line. The join button is
                    NOT scoped to the live tab: a student arriving while a room is
                    already waiting for them shouldn't have to discover a tab
                    first, and it is the one time-critical action on this page. */}
                <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
                    <div className="flex items-center gap-1 p-1 bg-muted/50 rounded-xl w-fit border border-border/50">
                        <button
                            onClick={() => handleTabChange("mock")}
                            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all duration-200 ${
                                activeTab === "mock"
                                    ? "bg-background text-foreground shadow-sm border border-border/60"
                                    : "text-muted-foreground hover:text-foreground"
                            }`}
                        >
                            <FileText className="h-4 w-4" />
                            Mock Exams
                        </button>
                        <button
                            onClick={() => handleTabChange("live")}
                            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all duration-200 ${
                                activeTab === "live"
                                    ? "bg-background text-foreground shadow-sm border border-border/60"
                                    : "text-muted-foreground hover:text-foreground"
                            }`}
                        >
                            <Radio className="h-4 w-4" />
                            My Live Exams
                        </button>
                    </div>

                    {canJoinLive && (
                        <Button
                            onClick={() => setJoinOpen(true)}
                            className="h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-md shadow-emerald-600/20 hover:shadow-emerald-600/30 hover:-translate-y-px transition-all duration-200"
                        >
                            <Plus className="h-4 w-4" />
                            Join with code
                        </Button>
                    )}
                </div>

                {activeTab === "mock" && (
                    <>
                        <div className="flex flex-col md:flex-row gap-3 mb-8">
                    <div className="relative flex-1">
                        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input
                            placeholder="Search by title or category..."
                            className="pl-10 h-11 rounded-xl border-border/60 bg-card/60 focus-visible:border-[#6C3EF4]/40"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                        />
                    </div>
                    {/* Exam group first, a category one drill-down away. Before
                        the groups exist (still loading, or the migration not
                        pasted) it is the flat category list, unchanged. */}
                    <div className="w-full md:w-56">
                        {groupsReady ? (
                            <ExamGroupPicker
                                groups={pickerGroups}
                                selectedGroups={activeGroups}
                                selectedCategories={selectedCategories}
                                onChange={handleGroupPickerChange}
                                placeholder="Filter by exam group"
                            />
                        ) : (
                            <MultiSelectDropdown
                                options={categoryOptions}
                                selected={selectedCategories}
                                onChange={handleCategoryChange}
                                placeholder="Filter by category"
                            />
                        )}
                    </div>
                    {/* Mock vs previous-year paper. Both options are always
                        offered — unlike categories, these are not derived from
                        what happens to be published, so "no previous year
                        papers here yet" is an answer worth being able to get. */}
                    <div className="w-full md:w-56">
                        <MultiSelectDropdown
                            options={paperTypeOptions}
                            selected={selectedPaperTypes}
                            onChange={handlePaperTypeChange}
                            placeholder="Filter by paper type"
                        />
                    </div>
                    {/* Appears only once "Previous Year Paper" is ticked — a
                        year means nothing to a mock, and the control would be
                        asking a question the library cannot answer. */}
                    {showYearFilter && (
                        <div className="w-full md:w-40">
                            <MultiSelectDropdown
                                options={yearOptions}
                                selected={selectedYears}
                                onChange={handleYearChange}
                                placeholder="Filter by year"
                            />
                        </div>
                    )}
                </div>

                {loading || awaitingGroups ? (
                    <div className="text-center py-12">
                        <p className="text-muted-foreground">Loading exams...</p>
                    </div>
                ) : exams.length === 0 ? (
                    <Card>
                        <CardContent className="flex flex-col items-center justify-center py-12">
                            <FileText className="h-16 w-16 text-muted-foreground mb-4" />
                            <h3 className="text-lg font-semibold mb-2">No exams available</h3>
                            <p className="text-muted-foreground mb-4">Check back later for public exams</p>
                        </CardContent>
                    </Card>
                ) : visibleExams.length === 0 ? (
                    /* Filters are URL-addressable now, so this branch is reachable
                       by following a link rather than only by typing — it has to
                       explain itself and offer the way back. */
                    <Card>
                        <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                            <Search className="h-16 w-16 text-muted-foreground mb-4" />
                            <h3 className="text-lg font-semibold mb-2">No matching exams</h3>
                            <p className="text-muted-foreground mb-5 max-w-sm text-sm">
                                {hasActiveFilters
                                    ? `Nothing published under ${[
                                          ...selectedGroupNames(activeGroups, libraryGroups),
                                          ...selectedCategories,
                                          ...selectedPaperTypes.map((t) => paperTypeLabel(t)),
                                          ...selectedYears,
                                      ].join(", ")} yet. New papers get added regularly — try the full library in the meantime.`
                                    : groupsReady
                                        ? "No exams match your search. Try a different title, category or exam group."
                                        : "No exams match your search. Try a different title or category."}
                            </p>
                            <Button
                                variant="outline"
                                onClick={() => {
                                    setSearchQuery("");
                                    // Groups and categories in one write; each
                                    // write below starts from the one before.
                                    handleGroupPickerChange({ groups: [], categories: [] });
                                    handleYearChange([]);
                                    handlePaperTypeChange([]);
                                }}
                            >
                                Show all exams
                            </Button>
                        </CardContent>
                    </Card>
                ) : (
                    <>
                        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
                            {shownExams.map((exam) => (
                                <ExamCard
                                    key={exam.id}
                                    exam={exam}
                                    creator={creators?.get(exam.user_id)}
                                    creatorsPending={creatorsPending}
                                    onShare={handleShare}
                                />
                            ))}
                        </div>
                        {/* Trip-wire for the next batch. Deliberately has height:
                            a zero-height element can sit exactly on a scroll
                            boundary and never register as intersecting. */}
                        {hasMore && <div ref={sentinelRef} aria-hidden="true" className="h-8" />}
                    </>
                )}
                </>
                )}

                {activeTab === "live" && (
                    <>
                        {loadingLive ? (
                            <div className="text-center py-12">
                                <p className="text-muted-foreground">Loading live exams...</p>
                            </div>
                        ) : liveExams.length === 0 ? (
                            // The list is empty for every student until their first
                            // join — which is exactly the moment a code is in hand,
                            // so the way in belongs here rather than only up in the
                            // header.
                            <Card>
                                <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                                    <Radio className="h-16 w-16 text-muted-foreground mb-4" />
                                    <h3 className="text-lg font-semibold mb-2">No live exams yet</h3>
                                    <p className="text-muted-foreground mb-5 max-w-sm text-sm">
                                        Rooms you join show up here. Got a code from your teacher? Enter it and you're in.
                                    </p>
                                    {canJoinLive && (
                                        <Button
                                            onClick={() => setJoinOpen(true)}
                                            className="h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-md shadow-emerald-600/20 hover:shadow-emerald-600/30 hover:-translate-y-px transition-all duration-200"
                                        >
                                            <Plus className="h-4 w-4" />
                                            Join with code
                                        </Button>
                                    )}
                                </CardContent>
                            </Card>
                        ) : (
                            <>
                            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
                                {shownLiveExams.map((participant) => {
                                    const exam = participant.live_exam;
                                    if (!exam) return null;
                                    return (
                                        <div key={participant.id} className="group flex flex-col justify-between rounded-xl border border-border/60 bg-card hover:shadow-lg hover:shadow-black/5 hover:-translate-y-0.5 transition-all duration-200 overflow-hidden">
                                            <div className="p-5">
                                                <div className="flex items-start justify-between gap-2 mb-2">
                                                    <div className="flex-1 min-w-0">
                                                        <h3 className="text-base font-bold text-foreground break-words leading-tight mb-1">{exam.name}</h3>
                                                        <Badge variant="secondary" className="text-[10px] font-medium">
                                                            {exam.status === "live" ? "🔴 LIVE" : exam.status === "ended" ? "ENDED" : exam.status}
                                                        </Badge>
                                                    </div>
                                                </div>
                                                {exam.description && (
                                                    <p className="text-sm text-muted-foreground line-clamp-2 mt-1 leading-relaxed">{exam.description}</p>
                                                )}

                                                {/* Stats */}
                                                <div className="mt-4 flex items-center justify-between text-sm">
                                                    <div className="flex items-center gap-1.5 text-emerald-600">
                                                        <span className="font-semibold">{participant.total_correct}</span>
                                                        <span className="text-muted-foreground">correct</span>
                                                    </div>
                                                    <div className="flex items-center gap-1.5 text-amber-600">
                                                        <span className="font-semibold">Rank {participant.rank || "-"}</span>
                                                    </div>
                                                </div>
                                            </div>
                                            <div className="p-5 pt-0 mt-auto">
                                                {/* Already opened a new tab via window.open; as an
                                                    anchor the plain click is unchanged and the room
                                                    link can finally be copied or middle-clicked. */}
                                                <Button
                                                    asChild
                                                    className="w-full bg-emerald-600 hover:bg-emerald-700 shadow-md shadow-emerald-600/20 transition-all duration-200 hover:-translate-y-px"
                                                >
                                                    <Link to={`/live/${exam.share_code}`} target="_blank" rel="noopener noreferrer">
                                                        {exam.status === "ended" ? "View Results" : "Rejoin Live Exam"}
                                                    </Link>
                                                </Button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                            {liveHasMore && <div ref={liveSentinelRef} aria-hidden="true" className="h-8" />}
                            </>
                        )}
                    </>
                )}
            </main>
        </div>
    );
};

export default Marketplace;
