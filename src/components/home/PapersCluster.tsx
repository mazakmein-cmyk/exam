import { useMemo } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, FileText, Play } from "lucide-react";
import SectionHeader from "@/components/home/SectionHeader";
import Reveal from "@/components/home/Reveal";
import { readExamYear, type PublishedExam } from "@/lib/publishedExams";
import { rememberLastExam } from "@/lib/lastExamMemo";
import { PAPER_TYPE_PYQ, readPaperType } from "@/lib/paperType.js";
import { type ExamGroup, GROUP_PARAM, isOthersGroup } from "@/lib/examGroups";
import { type PapersCopy } from "@/i18n/homeCopy";
import { HOME_COPY_EN } from "@/i18n/homeCopy.en";

/**
 * Cluster B — the previous-year-paper rail for the chosen exam.
 *
 * Cards lead with the YEAR numeral, because "MTS 2024 paper" is how the search
 * arrives and the year is the one token every aspirant scans for. Four cards,
 * never more (Miller's law) — the full shelf is one honest link away, carrying
 * the same ?category&type params the library already understands.
 *
 * With only a group tab chosen (no exam inside it) the rail covers that
 * group's exams instead, and its link carries the library's ?group= filter.
 *
 * A category with no tagged previous-year papers falls back to its newest
 * mocks, and SAYS so — an empty rail teaches the visitor to stop scrolling.
 */

const PapersCluster = ({
    exams,
    selectedCategory,
    selectedGroup = null,
    groupOf,
    copy = HOME_COPY_EN.papers,
}: {
    exams: PublishedExam[];
    selectedCategory: string | null;
    /** The group tab, consulted only when no exam is chosen. Needs groupOf. */
    selectedGroup?: ExamGroup | null;
    /** useExamCategories().groupOf — which group an exam's category is filed under. */
    groupOf?: (category: string | null | undefined) => ExamGroup | null;
    copy?: PapersCopy;
}) => {
    // The scope, narrowest first: the chosen exam, else the chosen group, else everything.
    const scopeGroup = !selectedCategory && selectedGroup && groupOf ? selectedGroup : null;

    const { papers, showingPyq } = useMemo(() => {
        const inScope = selectedCategory
            ? exams.filter((e) => e.exam_category === selectedCategory)
            : scopeGroup
              ? exams.filter((e) => groupOf(e.exam_category)?.id === scopeGroup.id)
              : exams;
        const pyq = inScope
            .filter((e) => readPaperType(e) === PAPER_TYPE_PYQ)
            .sort((a, b) => (readExamYear(b) ?? 0) - (readExamYear(a) ?? 0));
        if (pyq.length > 0) return { papers: pyq.slice(0, 4), showingPyq: true };
        // Newest-first is the fetch order, so a plain slice is already "latest".
        return { papers: inScope.slice(0, 4), showingPyq: false };
    }, [exams, groupOf, scopeGroup, selectedCategory]);

    const libraryHref = selectedCategory
        ? `/marketplace?category=${encodeURIComponent(selectedCategory)}${showingPyq ? "&type=pyq" : ""}`
        : scopeGroup
          ? `/marketplace?${GROUP_PARAM}=${encodeURIComponent(scopeGroup.slug)}${showingPyq ? "&type=pyq" : ""}`
          : `/marketplace${showingPyq ? "?type=pyq" : ""}`;

    // The card IS the link now, so this is only the bookkeeping half of the old
    // start(): react-router runs a <Link>'s onClick before it navigates, so the
    // breadcrumb is still written — and on a Cmd+click it is written and the
    // browser opens the paper in its own tab.
    const remember = (exam: PublishedExam) => {
        rememberLastExam({ id: exam.id, name: exam.name, category: exam.exam_category });
    };

    if (papers.length === 0) return null;

    // What the shelf is narrowed to, by name — the exam or the group; null for
    // everything. The system group "Others" is a catch-all rather than a name
    // ("View all Others papers"), so it is called "other exams" instead and
    // its two sentences have wording of their own.
    const othersScope = scopeGroup !== null && isOthersGroup(scopeGroup);
    const scopeName = selectedCategory ?? (othersScope ? copy.scopeOthers : scopeGroup?.name) ?? null;
    const scopeLabel = scopeName ?? copy.scopeAll;

    return (
        <section aria-label="Previous year papers" className="bg-secondary/40 border-y border-border/40">
            <div className="container mx-auto max-w-6xl px-5 py-14 sm:py-16">
                <Reveal>
                <SectionHeader
                    icon={FileText}
                    eyebrow={showingPyq ? copy.eyebrowPyq : copy.eyebrowFresh}
                    title={showingPyq ? copy.titlePyq(scopeLabel) : copy.titleMock(scopeLabel)}
                    subtitle={
                        showingPyq
                            ? copy.subtitlePyq
                            : othersScope
                              ? copy.subtitleFallbackOthers
                              : scopeName
                                ? copy.subtitleFallback(scopeName)
                                : copy.subtitleAll
                    }
                    accent="#F59E0B"
                />
                </Reveal>

                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {papers.map((exam, i) => {
                        const year = readExamYear(exam);
                        return (
                            <Reveal key={exam.id} delay={i * 90} className="h-full">
                            <Link
                                to={`/exam/${exam.id}/intro?from=home`}
                                onClick={() => remember(exam)}
                                className="group h-full w-full flex flex-col text-left rounded-2xl border border-border/60 bg-card p-5 hover:shadow-lg hover:shadow-black/5 hover:-translate-y-0.5 hover:border-[#6C3EF4]/30 transition-all duration-200"
                            >
                                <div className="flex items-baseline justify-between mb-3">
                                    <span className="text-[30px] font-black tracking-tight text-foreground leading-none">
                                        {year ?? <FileText className="h-7 w-7 text-[#6C3EF4]" aria-hidden="true" />}
                                    </span>
                                    {showingPyq && (
                                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                                            PYQ
                                        </span>
                                    )}
                                </div>
                                <span className="text-[14px] font-bold text-foreground leading-snug line-clamp-2 mb-1">
                                    {exam.name}
                                </span>
                                {exam.exam_category && (
                                    <span className="text-[11.5px] text-muted-foreground">{exam.exam_category}</span>
                                )}
                                <span className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-bold text-[#6C3EF4] group-hover:gap-2.5 transition-all duration-200">
                                    <Play className="h-3.5 w-3.5 fill-current" /> {copy.practiceAsMock}
                                </span>
                            </Link>
                            </Reveal>
                        );
                    })}
                </div>

                <div className="mt-6">
                    <Link
                        to={libraryHref}
                        className="inline-flex items-center gap-2 text-[13.5px] font-bold text-[#6C3EF4] hover:text-[#5B2FE3] transition-colors"
                    >
                        {othersScope ? copy.viewAllOthers : copy.viewAll(scopeName)} <ArrowRight className="h-4 w-4" />
                    </Link>
                </div>
            </div>
        </section>
    );
};

export default PapersCluster;
