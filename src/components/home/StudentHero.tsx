import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronDown, FileText, Play, Search, Sparkles } from "lucide-react";
import type { PublishedExam } from "@/lib/publishedExams";
import { readExamYear } from "@/lib/publishedExams";
import { searchExams } from "@/lib/homeSearch";
import { rememberLastExam } from "@/lib/lastExamMemo";
import { PAPER_TYPE_PYQ, readPaperType } from "@/lib/paperType.js";
import { type ExamGroup, isOthersGroup } from "@/lib/examGroups";
import { HOME_CONTEXT_STATE, MIN_GROUP_TABS, homeBrowseHref, homeBrowseLabel } from "@/lib/homeExamContext";
import { cn } from "@/lib/utils";
import { type HeroCopy } from "@/i18n/homeCopy";
import { HOME_COPY_EN } from "@/i18n/homeCopy.en";

/**
 * The student hero. Its whole job is the 15-second contract:
 *   1. "What is this?"        — the H1 (free mock tests + previous year papers)
 *   2. "Is my exam here?"     — the chips (Hick's law: 3 + More, never a wall),
 *                               under a row of exam-group tabs once groups exist
 *   3. "What do I press?"     — ONE saturated CTA, pre-resolved to a real paper
 *
 * Everything here filters the same cached library list the marketplace uses,
 * so chip and tab taps and search keystrokes never touch the network.
 */

type StudentHeroProps = {
    exams: PublishedExam[];
    loading: boolean;
    /** Ranked category chips (rankHomeCategories), kept to the chosen group (rankHomeCategoriesInGroup). */
    categories: string[];
    selectedCategory: string | null;
    /** Where a chip tap leads — the same ?exam= URL the page reads on load. */
    categoryHref: (category: string) => string;
    /** The sticky-preference write; the <Link> owns the URL itself. */
    onSelectCategory: (category: string) => void;
    /** The exam-group tabs over the chips (homeGroupTabs), admin order. Fewer than two: no row. */
    groupTabs?: ExamGroup[];
    /** false until the exam-groups migration is pasted — no row then, whatever groupTabs holds. */
    groupsKnown?: boolean;
    selectedGroup?: ExamGroup | null;
    /** Where a tab tap leads (null = "All") — the same ?group= URL the page reads on load. */
    groupHref?: (group: ExamGroup | null) => string;
    /** The sticky-preference write for a tab; the <Link> owns the URL itself. */
    onSelectGroup?: (group: ExamGroup | null) => void;
    /** The exam the big button starts. Null while loading / empty library. */
    primaryExam: PublishedExam | null;
    /** Language table — English by default, Hindi on /hindi. */
    copy?: HeroCopy;
};

/** How many chips before choices hide behind "More" (Hick's law). */
const VISIBLE_CHIPS = 4;

/** The breadth strip — says "every big exam lives here" in one glance. */
const TRUSTED_BY = ["SSC", "JEE", "NEET", "CAT", "GATE", "UPSC"];

const startExamPath = (exam: PublishedExam) => `/exam/${exam.id}/intro?from=home`;

/**
 * The breadcrumb every "start this paper" click owes, split out from the
 * navigation itself: the links below hand this to <Link onClick>, which
 * react-router runs BEFORE it navigates — so the memo is written on a plain
 * click and on a Cmd+click alike. "The last paper I opened" is true whether it
 * opened here or in a new tab.
 */
const rememberExam = (exam: PublishedExam) =>
    rememberLastExam({ id: exam.id, name: exam.name, category: exam.exam_category });

/* ─────────────────────────────────────────────
   Predictive search: type "mts 2024" → live rows
   with the start action embedded in the row.
   ───────────────────────────────────────────── */
const HeroSearch = ({
    exams,
    onPick,
    copy,
}: {
    exams: PublishedExam[];
    /** Used by the Enter key, which has no anchor to click — the rows are links. */
    onPick: (exam: PublishedExam) => void;
    copy: HeroCopy;
}) => {
    const [value, setValue] = useState("");
    const [query, setQuery] = useState("");
    const [open, setOpen] = useState(false);
    const boxRef = useRef<HTMLDivElement>(null);

    // 150ms debounce keeps ranking off the critical path of each keystroke
    // while still feeling instant.
    useEffect(() => {
        const t = setTimeout(() => setQuery(value), 150);
        return () => clearTimeout(t);
    }, [value]);

    const hits = useMemo(() => (query.trim() ? searchExams(exams, query) : []), [exams, query]);

    useEffect(() => {
        const onPointerDown = (e: PointerEvent) => {
            if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener("pointerdown", onPointerDown);
        return () => document.removeEventListener("pointerdown", onPointerDown);
    }, []);

    const showPanel = open && value.trim().length > 0;

    return (
        <div ref={boxRef} className="relative w-full max-w-xl mx-auto">
            <div className="relative">
                {/* z-10: the input's backdrop-blur paints over anything positioned
                    before it in the markup, which turned this icon into a grey smear. */}
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 z-10 h-[18px] w-[18px] text-white/40" />
                <input
                    type="search"
                    inputMode="search"
                    enterKeyHint="go"
                    value={value}
                    onChange={(e) => {
                        setValue(e.target.value);
                        setOpen(true);
                    }}
                    onFocus={() => setOpen(true)}
                    onKeyDown={(e) => {
                        if (e.key === "Escape") setOpen(false);
                        if (e.key === "Enter" && hits[0]) onPick(hits[0].exam);
                    }}
                    placeholder={copy.searchPlaceholder}
                    aria-label={copy.searchAria}
                    className="w-full h-[52px] pl-11 pr-4 rounded-2xl bg-white/[0.06] border border-white/[0.12] text-[15px] text-white placeholder:text-white/35 outline-none focus:border-[#6C3EF4]/60 focus:bg-white/[0.08] focus:shadow-[0_0_0_4px_rgba(108,62,244,0.15)] transition-all duration-200 backdrop-blur-sm"
                />
            </div>

            {showPanel && (
                <div
                    role="listbox"
                    aria-label="Matching papers"
                    className="absolute left-0 right-0 top-[60px] z-30 rounded-2xl border border-white/[0.1] bg-[#0D1022]/95 backdrop-blur-2xl shadow-2xl shadow-black/50 overflow-hidden text-left"
                >
                    {hits.length > 0 ? (
                        <>
                            {hits.map(({ exam }) => {
                                const year = readExamYear(exam);
                                const isPyq = readPaperType(exam) === PAPER_TYPE_PYQ;
                                return (
                                    <Link
                                        key={exam.id}
                                        to={startExamPath(exam)}
                                        role="option"
                                        aria-selected="false"
                                        onClick={() => rememberExam(exam)}
                                        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-white/[0.06] transition-colors text-left border-b border-white/[0.05] last:border-b-0"
                                    >
                                        <div className="shrink-0 w-9 h-9 rounded-xl bg-[#6C3EF4]/15 border border-[#6C3EF4]/25 flex items-center justify-center">
                                            <FileText className="h-4 w-4 text-[#A78BFA]" />
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <div className="text-[14px] font-semibold text-white truncate">{exam.name}</div>
                                            <div className="flex items-center gap-1.5 mt-0.5">
                                                {exam.exam_category && (
                                                    <span className="text-[10px] font-semibold px-1.5 py-px rounded bg-white/[0.08] text-white/55">
                                                        {exam.exam_category}
                                                    </span>
                                                )}
                                                {year && (
                                                    <span className="text-[10px] font-semibold px-1.5 py-px rounded bg-white/[0.08] text-white/55">
                                                        {year}
                                                    </span>
                                                )}
                                                {isPyq && (
                                                    <span className="text-[10px] font-semibold px-1.5 py-px rounded bg-amber-400/15 text-amber-300">
                                                        {copy.pyqBadge}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                        <span className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#6C3EF4] text-white text-[12px] font-bold">
                                            <Play className="h-3 w-3 fill-current" /> {copy.start}
                                        </span>
                                    </Link>
                                );
                            })}
                            {/* `block` replaces the <button>'s inline-block box:
                                w-full and the vertical padding would do nothing
                                on a default-inline anchor. */}
                            <Link
                                to="/marketplace"
                                className="block w-full px-4 py-2.5 text-[12px] font-semibold text-[#A78BFA] hover:bg-white/[0.05] transition-colors text-center"
                            >
                                {copy.browseFull}
                            </Link>
                        </>
                    ) : (
                        <div className="px-4 py-4 text-[13px] text-white/50">
                            {copy.noMatchLead}{" "}
                            <button
                                className="font-semibold text-[#A78BFA]"
                                onClick={() => setValue("SSC MTS")}
                            >
                                SSC MTS
                            </button>
                            {" · "}
                            {/* `inline-block` is the <button> box this replaced:
                                its sibling in the same sentence is still one, and
                                a default-inline anchor would align on a different
                                baseline and break mid-phrase when the line wraps
                                (a real risk with the longer Hindi string). */}
                            <Link to="/marketplace" className="inline-block font-semibold text-[#A78BFA]">
                                {copy.noMatchBrowse}
                            </Link>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

const StudentHero = ({
    exams,
    loading,
    categories,
    selectedCategory,
    categoryHref,
    onSelectCategory,
    groupTabs = [],
    groupsKnown = false,
    selectedGroup = null,
    groupHref,
    onSelectGroup,
    primaryExam,
    copy = HOME_COPY_EN.hero,
}: StudentHeroProps) => {
    const navigate = useNavigate();
    const [mounted, setMounted] = useState(false);
    const [chipsExpanded, setChipsExpanded] = useState(false);
    // 0 at the top of the page → 1 once the hero has scrolled away. Drives the
    // depth parallax: background layers trail the scroll at different speeds
    // so leaving the hero feels like pulling back from a scene, not sliding a
    // flat page. rAF-throttled, transform/opacity only, off under
    // prefers-reduced-motion.
    const [scrollAway, setScrollAway] = useState(0);

    useEffect(() => {
        const t = setTimeout(() => setMounted(true), 50);
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            return () => clearTimeout(t);
        }
        let raf = 0;
        const onScroll = () => {
            if (raf) return;
            raf = requestAnimationFrame(() => {
                raf = 0;
                setScrollAway(Math.min(1, window.scrollY / 640));
            });
        };
        window.addEventListener("scroll", onScroll, { passive: true });
        return () => {
            clearTimeout(t);
            window.removeEventListener("scroll", onScroll);
            if (raf) cancelAnimationFrame(raf);
        };
    }, []);

    // Still programmatic, and deliberately so: this is what the search box's
    // Enter key runs, and a keystroke has no anchor for the browser to follow.
    const startExam = (exam: PublishedExam) => {
        rememberExam(exam);
        navigate(startExamPath(exam));
    };

    // THE button's destination is known before anyone clicks it, so its normal
    // state is a real link — Cmd+click opens the paper in a new tab, the status
    // bar previews it, "copy link address" works. The loading state has to stay
    // a <button>: an <a> ignores `disabled` and would stay clickable while the
    // library is still resolving and the target is still unknown.
    const ctaDisabled = loading && !primaryExam;
    const ctaHref = primaryExam ? startExamPath(primaryExam) : homeBrowseHref(selectedCategory, selectedGroup);
    const ctaClassName =
        "group relative w-full sm:w-auto sm:min-w-[340px] inline-flex flex-col items-center justify-center px-8 py-4 rounded-2xl bg-[#6C3EF4] hover:bg-[#5B2FE3] disabled:opacity-60 text-white overflow-hidden shadow-[0_0_0_1px_rgba(108,62,244,0.5),0_12px_44px_rgba(108,62,244,0.45)] hover:shadow-[0_0_0_1px_rgba(108,62,244,0.6),0_16px_56px_rgba(108,62,244,0.55)] transition-all duration-200 hover:-translate-y-0.5";
    const ctaInner = (
        <>
            <span className="absolute inset-0 bg-gradient-to-r from-transparent via-white/15 to-transparent -translate-x-full group-hover:translate-x-full transition-transform duration-700 ease-out" aria-hidden="true" />
            <span className="relative inline-flex items-center gap-2.5 text-[17px] font-extrabold tracking-tight">
                <Play className="h-[18px] w-[18px] fill-current" />
                {copy.ctaTitle}
            </span>
            <span className="relative mt-0.5 text-[12px] font-medium text-white/70 truncate max-w-[300px]">
                {primaryExam ? primaryExam.name : homeBrowseLabel(copy, selectedCategory, selectedGroup)}
            </span>
        </>
    );

    const visibleChips = chipsExpanded ? categories : categories.slice(0, VISIBLE_CHIPS);
    const hiddenCount = categories.length - VISIBLE_CHIPS;

    // The tab row's link builder, present only when there is a row to show:
    // the groups are known (the migration is pasted) and at least two of them
    // have something to offer. One tab would be no choice at all.
    const tabHref = groupsKnown && groupTabs.length >= MIN_GROUP_TABS ? groupHref : undefined;
    const activeGroupId = selectedGroup?.id ?? null;

    // A returning visitor's group can sit past the edge of the phone-width
    // row, where "which tab am I on?" has no visible answer. Bring the active
    // tab into view — sideways only: scrollIntoView could move the page too.
    const tabRowRef = useRef<HTMLDivElement>(null);
    const showsTabs = tabHref !== undefined;
    useEffect(() => {
        const row = tabRowRef.current;
        const tab = row?.querySelector<HTMLElement>('[aria-current="true"]');
        if (!row || !tab) return;
        const rowBox = row.getBoundingClientRect();
        const tabBox = tab.getBoundingClientRect();
        if (tabBox.left >= rowBox.left && tabBox.right <= rowBox.right) return;
        row.scrollLeft += tabBox.left - rowBox.left - (rowBox.width - tabBox.width) / 2;
    }, [activeGroupId, showsTabs]);

    // Per-element stagger comes from an inline transitionDelay next to each use.
    const reveal = `transition-all duration-700 ${mounted ? "opacity-100 translate-y-0" : "opacity-0 translate-y-5"}`;

    return (
        <section aria-label="Find your exam" className="relative overflow-hidden bg-[#07091A]">
            {/* Same deep-navy visual language the old hero established — the
                navbar's transparent-on-home treatment depends on it. */}
            <div className="absolute inset-0" aria-hidden="true">
                {/* Each glow trails the scroll at its own speed — cheap depth. */}
                <div
                    className="absolute top-[-25%] left-1/2 -translate-x-1/2 w-[900px] h-[560px] rounded-full bg-[#6C3EF4] opacity-[0.13] blur-[120px]"
                    style={{ transform: `translate(-50%, ${scrollAway * 110}px)` }}
                />
                <div
                    className="absolute top-[15%] left-[12%] w-[420px] h-[360px] rounded-full bg-[#A855F7] opacity-[0.08] blur-[100px]"
                    style={{ transform: `translate(${scrollAway * -50}px, ${scrollAway * 70}px)` }}
                />
                <div
                    className="absolute top-[35%] right-[8%] w-[380px] h-[380px] rounded-full bg-[#3B82F6] opacity-[0.06] blur-[100px]"
                    style={{ transform: `translate(${scrollAway * 55}px, ${scrollAway * 45}px)` }}
                />
            </div>
            <div
                aria-hidden="true"
                className="absolute inset-0 opacity-[0.1]"
                style={{
                    backgroundImage: "radial-gradient(circle, rgba(255,255,255,0.5) 1px, transparent 1px)",
                    backgroundSize: "32px 32px",
                    maskImage: "radial-gradient(ellipse 80% 80% at 50% 40%, black 30%, transparent 100%)",
                    WebkitMaskImage: "radial-gradient(ellipse 80% 80% at 50% 40%, black 30%, transparent 100%)",
                    // The grid crawls slowest of all — the furthest layer back.
                    transform: `translateY(${scrollAway * 40}px)`,
                }}
            />
            <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-white/10 to-transparent" aria-hidden="true" />

            {/* The foreground recedes slightly slower than the page scrolls and
                dims as it goes — the "pulling back from the scene" beat. */}
            <div
                className="relative z-10 container mx-auto max-w-4xl px-5 pt-24 pb-16 sm:pb-20 text-center"
                style={{ opacity: 1 - scrollAway * 0.5, transform: `translateY(${scrollAway * 48}px)` }}
            >
                {/* Breadth strip — MockSetu serves every major exam, and the
                    first thing on the page says so. */}
                <div className={`flex justify-center mb-8 ${reveal}`} style={{ transitionDelay: "50ms" }}>
                    <div className="inline-flex items-center rounded-full border border-white/10 bg-white/[0.04] backdrop-blur-sm px-4 py-2">
                        <span className="text-[11px] font-semibold text-white/40 tracking-widest uppercase mr-3">{copy.forLabel}</span>
                        {TRUSTED_BY.map((exam, i) => (
                            <span key={exam} className="text-[12px] font-bold text-white/60">
                                {exam}
                                {i < TRUSTED_BY.length - 1 && <span className="text-white/20 mx-1.5">·</span>}
                            </span>
                        ))}
                    </div>
                </div>

                {/* H1 — mirrors the query cluster this page exists to win. */}
                <h1 className={reveal} style={{ transitionDelay: "100ms" }}>
                    <span className="block text-[34px] sm:text-[52px] md:text-[64px] font-black text-white leading-[1.05] tracking-[-0.04em]">
                        {copy.h1a}
                    </span>
                    <span
                        className="block text-[34px] sm:text-[52px] md:text-[64px] font-black leading-[1.05] tracking-[-0.04em] mt-1"
                        style={{
                            background: "linear-gradient(135deg, #A78BFA 0%, #7C3AED 40%, #C084FC 100%)",
                            WebkitBackgroundClip: "text",
                            WebkitTextFillColor: "transparent",
                            backgroundClip: "text",
                        }}
                    >
                        {copy.h1b}
                    </span>
                </h1>
                <p
                    className={`mt-5 text-[15.5px] sm:text-[17px] text-white/50 max-w-lg mx-auto leading-[1.6] ${reveal}`}
                    style={{ transitionDelay: "200ms" }}
                >
                    {copy.subA}
                    <span className="text-white/80 font-medium">{copy.subB}</span>
                </p>

                {/* Predictive search — looks like the search box they came from.
                    relative z-20: the reveal transforms below create sibling
                    stacking contexts, and without this the chips and CTA paint
                    over the open results panel. */}
                <div className={`mt-8 relative z-20 ${reveal}`} style={{ transitionDelay: "300ms" }}>
                    <HeroSearch exams={exams} onPick={startExam} copy={copy} />
                </div>

                {/* Exam context chips. They ARE addresses — each one is the
                    page at ?exam=<slug> — so they render as links and a
                    Cmd+click opens that filtered home page in its own tab.
                    `inline-flex items-center` replaces the <button>'s own
                    box: an anchor would otherwise sit its text at the top of
                    the h-10 chip. aria-current takes over from aria-pressed,
                    which only belongs on something with a button role. */}
                <div className={`mt-8 ${reveal}`} style={{ transitionDelay: "400ms" }}>
                    <p className="text-[13px] font-semibold text-white/45 mb-3">{copy.chipsQuestion}</p>
                    {/* Exam-group tabs — a coarser first cut over the chips.
                        Links for the same reason the chips are: each tab is
                        this page at ?group=<slug>. On a phone they keep to ONE
                        row that scrolls sideways (a second wall of wrapped
                        pills would bury the chips), and -mx-5 px-5 runs that
                        row to the screen edge so a tab cut in half says
                        "swipe". `w-max mx-auto` centres the row while it fits
                        and starts it flush left once it overflows, where
                        justify-center would push the first tabs off the left
                        edge, out of reach. From md up a mouse cannot swipe a
                        row with no scrollbar, so there it wraps instead.
                        A sideways scroller clips vertically too, at its
                        padding edge: py-3 leaves room for the current tab's
                        glow and a keyboard focus ring, which would otherwise
                        be cut flat along the pills' top and bottom, and -mt-3
                        hands that room back (it collapses into the question's
                        mb-3), so the row sits exactly where mb-3 put it. */}
                    {tabHref && (
                        <div
                            ref={tabRowRef}
                            role="group"
                            aria-label={copy.groupsAria}
                            className="no-scrollbar -mx-5 px-5 -mt-3 py-3 overflow-x-auto md:mx-0 md:px-0 md:overflow-visible"
                        >
                            <div className="flex w-max mx-auto gap-1.5 md:w-auto md:flex-wrap md:justify-center">
                                {[null, ...groupTabs].map((group) => {
                                    const active = (group?.id ?? null) === activeGroupId;
                                    return (
                                        <Link
                                            key={group?.id ?? "all"}
                                            to={tabHref(group)}
                                            replace
                                            state={HOME_CONTEXT_STATE}
                                            onClick={() => onSelectGroup?.(group)}
                                            aria-current={active ? "true" : undefined}
                                            className={cn(
                                                "h-8 px-3 shrink-0 inline-flex items-center rounded-lg border text-[12.5px] font-semibold tracking-tight whitespace-nowrap transition-all duration-200",
                                                active
                                                    ? "bg-[#6C3EF4] border-[#6C3EF4] text-white shadow-[0_2px_14px_rgba(108,62,244,0.35)]"
                                                    : "bg-white/[0.03] border-white/[0.08] text-white/50 hover:bg-white/[0.08] hover:text-white/80"
                                            )}
                                        >
                                            {group ? (isOthersGroup(group) ? copy.groupsOthers : group.name) : copy.groupsAll}
                                        </Link>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                    <div className="flex flex-wrap items-center justify-center gap-2 max-w-xl mx-auto">
                        {loading && categories.length === 0 ? (
                            [0, 1, 2].map((i) => (
                                <span key={i} className="h-10 w-24 rounded-xl bg-white/[0.06] animate-pulse" aria-hidden="true" />
                            ))
                        ) : (
                            <>
                                {visibleChips.map((category) => {
                                    const active = category === selectedCategory;
                                    return (
                                        <Link
                                            key={category}
                                            to={categoryHref(category)}
                                            replace
                                            state={HOME_CONTEXT_STATE}
                                            onClick={() => onSelectCategory(category)}
                                            aria-current={active ? "true" : undefined}
                                            className={`h-10 px-4 inline-flex items-center rounded-xl text-[13.5px] font-bold tracking-tight transition-all duration-200 border ${
                                                active
                                                    ? "bg-[#6C3EF4] border-[#6C3EF4] text-white shadow-[0_4px_20px_rgba(108,62,244,0.4)]"
                                                    : "bg-white/[0.05] border-white/[0.12] text-white/70 hover:bg-white/[0.1] hover:text-white"
                                            }`}
                                        >
                                            {category}
                                        </Link>
                                    );
                                })}
                                {hiddenCount > 0 && !chipsExpanded && (
                                    <button
                                        onClick={() => setChipsExpanded(true)}
                                        className="h-10 px-4 rounded-xl text-[13.5px] font-bold bg-white/[0.05] border border-white/[0.12] text-white/50 hover:bg-white/[0.1] hover:text-white transition-all duration-200 inline-flex items-center gap-1"
                                    >
                                        {copy.more} <ChevronDown className="h-3.5 w-3.5" />
                                    </button>
                                )}
                            </>
                        )}
                    </div>
                </div>

                {/* THE button (Fitts's law: oversized, isolated contrast, zero
                    ambiguity about what it starts). Pre-resolved to a real paper
                    so the first tap of the visit already delivers value. */}
                <div className={`mt-10 ${reveal}`} style={{ transitionDelay: "500ms" }}>
                    {ctaDisabled ? (
                        <button disabled className={ctaClassName}>
                            {ctaInner}
                        </button>
                    ) : (
                        <Link
                            to={ctaHref}
                            onClick={() => {
                                if (primaryExam) rememberExam(primaryExam);
                            }}
                            className={ctaClassName}
                        >
                            {ctaInner}
                        </Link>
                    )}
                    <div className="mt-4 flex items-center justify-center gap-2 text-[12px] text-white/35 font-medium">
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                        {copy.trustLine}
                    </div>
                </div>
            </div>
        </section>
    );
};

export default StudentHero;
