import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Play } from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import SEO from "@/components/SEO";
import StudentHero from "@/components/home/StudentHero";
import CycleCluster from "@/components/home/CycleCluster";
import PapersCluster from "@/components/home/PapersCluster";
import CbtPreview from "@/components/home/CbtPreview";
import UpdatesCluster from "@/components/home/UpdatesCluster";
import {
  PUBLISHED_EXAMS_QUERY_KEY,
  fetchPublishedExams,
  type PublishedExam,
} from "@/lib/publishedExams";
import {
  MIN_GROUP_TABS,
  homeBrowseHref,
  homeBrowseLabel,
  homeChipHref,
  homeGroupOf,
  homeGroupTabHref,
  homeGroupTabs,
  isHomeContextNavigation,
  nextGroupContext,
  rankHomeCategories,
  rankHomeCategoriesInGroup,
  readPreferredExam,
  readPreferredGroup,
  rememberPreferredExam,
  rememberPreferredGroup,
  resolveHomeContext,
} from "@/lib/homeExamContext";
import { useExamCategories } from "@/hooks/use-exam-categories";
import { type ExamGroup } from "@/lib/examGroups";
import { rememberLastExam } from "@/lib/lastExamMemo";
import { PAPER_TYPE_MOCK, readPaperType } from "@/lib/paperType.js";
import { type HomeCopy } from "@/i18n/homeCopy";

/**
 * HomeLanding — the student home page, once, for both languages.
 *
 * The home page is a STUDENT page — a doing page, not a brochure. Its DOM
 * order is the information architecture:
 *
 *   1. Hero        — find your exam, one saturated CTA (StudentHero)
 *   2. Cycle       — countdown + resume, the two open loops (CycleCluster)
 *   3. Papers      — previous-year rail for the chosen exam (PapersCluster)
 *   4. CBT demo    — the real exam screen, touchable inline (CbtPreview)
 *   5. Updates     — three tag-matched guides (UpdatesCluster)
 *
 * Four content clusters, no more (Miller's law). Everything below the hero
 * re-filters in place when the exam context changes — the context lives in
 * ?exam= (shareable) and localStorage (sticky), and the data is the same
 * cached list the marketplace uses, so a chip tap costs zero network. With
 * no context chosen the page stays generic: every exam's papers and guides.
 *
 * Once the exam-groups migration is pasted, a row of group tabs sits over the
 * chips (Engineering, SSC, Banking & Insurance …) — the same contract one
 * level up: ?group=<slug> plus a sticky preference, and a chosen group narrows
 * the chips, the big button and the papers shelf. Before the migration the
 * row simply never appears.
 *
 * ENGLISH (/) and HINDI (/hindi) are two indexable URLs over ONE component:
 * only the copy table and the SEO block differ, so the pages can never drift
 * behaviourally. There is deliberately NO language switcher — the Hindi page
 * exists to win Hindi queries ("फ्री मॉक टेस्ट", "पिछले वर्ष के प्रश्न पत्र"),
 * and search engines pair the two through the bidirectional hreflang
 * alternates declared below. Google decides which one a reader sees.
 *
 * The body is all student; the creator platform's one home-page entry point
 * is the footer's Educators column, which routes to /for-creators.
 */

import { HOME_ALTERNATES, HOME_PATHS, HOME_SEO_BY_LANG, type HomeLang } from "@/i18n/pageSeo";

/**
 * Page-level structured data.
 *
 * Deliberately does NOT re-declare the site-wide WebSite node: index.html
 * already ships it (with both languages in inLanguage), and emitting a second
 * node under the same @id with different properties leaves the two URLs
 * describing the same entity in conflicting terms. This adds only what is
 * genuinely page-specific, tied back to the site node by isPartOf. The
 * WebPage node with the right inLanguage comes from SEO.tsx.
 */
const buildJsonLd = (lang: HomeLang) => {
  const seo = HOME_SEO_BY_LANG[lang];
  return [
    {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      "@id": `https://mocksetu.in${HOME_PATHS[lang]}#collection`,
      name: seo.title,
      description: seo.description,
      inLanguage: seo.lang,
      url: `https://mocksetu.in${HOME_PATHS[lang]}`,
      isPartOf: { "@id": "https://mocksetu.in/#website" },
    },
  ];
};

/** One empty list for "not loaded yet", so the memos below hold still until the library arrives. */
const NO_EXAMS: PublishedExam[] = [];

/**
 * `copy` is INJECTED by the two page wrappers rather than looked up here, so
 * each language's table is only imported by the page that renders it. That
 * keeps the Hindi strings (including its CBT demo questions) out of the eager
 * main chunk that every English visitor downloads — the same discipline that
 * keeps sonner and katex off the shared critical path.
 */
const HomeLanding = ({ lang, copy }: { lang: HomeLang; copy: HomeCopy }) => {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const seo = HOME_SEO_BY_LANG[lang];

  // Same cache entry the marketplace reads — see publishedExams.ts.
  const { data: exams = NO_EXAMS, isPending: loading } = useQuery({
    queryKey: PUBLISHED_EXAMS_QUERY_KEY,
    queryFn: fetchPublishedExams,
  });

  // The exam groups above the categories: the same memoised request the
  // library makes (examCategoryData.ts), so whichever page a visit opens
  // second pays nothing for it. groupsKnown stays false until the exam-groups
  // migration is pasted — no tabs then, and nothing below changes.
  const { groups, groupsKnown, groupOf: libraryGroupOf, groupIndex } = useExamCategories();

  // The library's filing, except that a flagship with no paper and no row in
  // the admin list joins no group rather than padding out "Others" — see
  // homeGroupOf. Everything on this page files through this one.
  const groupOf = useMemo(
    () => homeGroupOf(exams, libraryGroupOf, groupIndex),
    [exams, groupIndex, libraryGroupOf]
  );

  const categories = useMemo(() => rankHomeCategories(exams), [exams]);

  // The group tabs. Held back until the library has loaded, because which
  // groups earn a tab depends on it: a row that filled in tab by tab — or a
  // shared ?group= link snapping onto its tab a beat late — would jitter the
  // hero twice instead of settling once.
  const groupTabs = useMemo(
    () => (groupsKnown && !loading ? homeGroupTabs(exams, groups, groupOf) : []),
    [exams, groupOf, groups, groupsKnown, loading]
  );
  const groupTabsShown = groupTabs.length >= MIN_GROUP_TABS;

  // The sticky preferences fill in whatever the URL leaves out — except after
  // a chip or tab tap (HOME_CONTEXT_STATE), whose link wrote the whole context
  // into the URL. Read on every arrival, not once per mount: a once-per-mount
  // snapshot kept putting back a chip that came from storage after a second
  // tap had dropped it from the URL, and the logo (or a sign-out) landing here
  // should pick up what the last tap remembered. A Cmd+click writes storage
  // but does not navigate, so it leaves this tab's page alone.
  const stored = useMemo(
    () =>
      isHomeContextNavigation(location.state)
        ? { exam: null, group: null }
        : { exam: readPreferredExam(), group: readPreferredGroup() },
    [location]
  );

  // URL first, then storage; each snapped onto something real. No slug (or an
  // unknown one) means NO context: the page opens generic — every exam's
  // papers, every guide — until the visitor states a preference. MockSetu
  // serves many exams; the home page must never look like it serves one.
  const { selectedCategory, selectedGroup } = useMemo(
    () => resolveHomeContext({ params: searchParams, stored, categories, groupTabs, groupOf }),
    [categories, groupOf, groupTabs, searchParams, stored]
  );

  // The chips under the chosen tab: the same ranking, kept to the group.
  const chipCategories = useMemo(
    () => (selectedGroup ? rankHomeCategoriesInGroup(exams, selectedGroup, groupOf) : categories),
    [categories, exams, groupOf, selectedGroup]
  );

  // Tapping the active chip deselects it — back to the generic view.
  //
  // ?exam=ssc-mts is a real, shareable address for this page, so the chips are
  // LINKS rather than buttons: Cmd+click opens the home page already filtered
  // to that exam, and the status bar previews where a chip goes. That makes the
  // URL write the <Link>'s job — `replace` keeps Back leaving the page instead
  // of replaying chip taps, and every OTHER param (utm_*, anything a campaign
  // appended) is carried through exactly as the old setSearchParams did. The
  // group tab the chip sits under rides along too — see homeChipHref.
  const categoryHref = useCallback(
    (category: string) =>
      homeChipHref(
        { path: HOME_PATHS[lang], params: searchParams, selectedCategory, selectedGroup, groupTabsShown },
        category
      ),
    [groupTabsShown, lang, searchParams, selectedCategory, selectedGroup]
  );

  // What is left of the old handler: the sticky half. The <Link> runs this
  // before it navigates, so it fires on a Cmd+click too — which is right,
  // "the exam I care about" is true whether the filtered page opened here or
  // in a new tab. The tab the chip sits under is remembered with it, so the
  // next visit opens on the page this tap leads to.
  const handleSelectCategory = useCallback(
    (category: string) => {
      rememberPreferredExam(category === selectedCategory ? null : category);
      if (groupTabsShown) rememberPreferredGroup(selectedGroup?.slug ?? null);
    },
    [groupTabsShown, selectedCategory, selectedGroup]
  );

  // The group tabs follow the chips' rules one level up: real addresses
  // (?group=<slug>), `replace`, every other param carried. "All" is null.
  const groupHref = useCallback(
    (group: ExamGroup | null) =>
      homeGroupTabHref(
        { path: HOME_PATHS[lang], params: searchParams, selectedCategory, selectedGroup, groupOf },
        group
      ),
    [groupOf, lang, searchParams, selectedCategory, selectedGroup]
  );

  // The sticky half for a tab: the next visit opens on what this tap leads
  // to — the group, and the exam only if it survived the switch.
  const handleSelectGroup = useCallback(
    (group: ExamGroup | null) => {
      const next = nextGroupContext({ selectedCategory, selectedGroup, groupOf }, group);
      rememberPreferredGroup(next.group?.slug ?? null);
      rememberPreferredExam(next.category);
    },
    [groupOf, selectedCategory, selectedGroup]
  );

  // The hero button's pre-resolved target: the newest MOCK in the chosen
  // category — or, with only a group chosen, across that group's exams (a
  // first tap should land in a practice paper, not burn a previous-year
  // attempt), falling back to the newest paper of any type.
  const primaryExam = useMemo<PublishedExam | null>(() => {
    const inScope = selectedCategory
      ? exams.filter((e) => e.exam_category === selectedCategory)
      : selectedGroup
        ? exams.filter((e) => groupOf(e.exam_category)?.id === selectedGroup.id)
        : exams;
    return inScope.find((e) => readPaperType(e) === PAPER_TYPE_MOCK) ?? inScope[0] ?? null;
  }, [exams, groupOf, selectedCategory, selectedGroup]);

  // The fixed thumb-zone CTA is a RELAY, not a twin: it slides in only once
  // the hero (which carries the same button) has scrolled away, so the screen
  // never shows the action twice — and the arrival itself nudges the eye.
  const heroRef = useRef<HTMLDivElement>(null);
  const [heroGone, setHeroGone] = useState(false);
  useEffect(() => {
    const el = heroRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => setHeroGone(!entry.isIntersecting),
      { rootMargin: "-64px 0px 0px 0px", threshold: 0.05 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // The relay CTA's destination is resolved at render time, so it ships as a
  // real link: Cmd+click, middle-click and "copy link address" all work, and
  // the status bar previews the paper before the thumb commits. The breadcrumb
  // write stays in onClick because <Link> runs it before it navigates — so it
  // happens on a modified click too, which is what we want. With no paper to
  // start it goes where the hero's button goes: the library, filtered to the
  // chosen exam or group, as its label promises.
  const primaryHref = primaryExam
    ? `/exam/${primaryExam.id}/intro?from=home`
    : homeBrowseHref(selectedCategory, selectedGroup);

  const rememberPrimary = () => {
    if (primaryExam) {
      rememberLastExam({
        id: primaryExam.id,
        name: primaryExam.name,
        category: primaryExam.exam_category,
      });
    }
  };

  return (
    // Bottom padding on mobile keeps the fixed thumb-zone CTA from covering
    // the footer's last rows.
    <div className="min-h-screen pb-20 md:pb-0">
      <SEO
        title={seo.title}
        description={seo.description}
        path={HOME_PATHS[lang]}
        keywords={seo.keywords}
        lang={seo.lang}
        alternates={HOME_ALTERNATES}
        jsonLd={buildJsonLd(lang)}
      />
      <Navbar />

      <div ref={heroRef}>
        <StudentHero
          exams={exams}
          loading={loading}
          categories={chipCategories}
          selectedCategory={selectedCategory}
          categoryHref={categoryHref}
          onSelectCategory={handleSelectCategory}
          groupTabs={groupTabs}
          groupsKnown={groupsKnown}
          selectedGroup={selectedGroup}
          groupHref={groupHref}
          onSelectGroup={handleSelectGroup}
          primaryExam={primaryExam}
          copy={copy.hero}
        />
      </div>

      <main>
        <CycleCluster selectedCategory={selectedCategory} selectedGroup={selectedGroup} copy={copy.cycle} />
        <PapersCluster
          exams={exams}
          selectedCategory={selectedCategory}
          selectedGroup={selectedGroup}
          groupOf={groupOf}
          copy={copy.papers}
        />
        <CbtPreview primaryExam={primaryExam} browseHref={homeBrowseHref(selectedCategory, selectedGroup)} copy={copy.cbt} />
        <UpdatesCluster selectedCategory={selectedCategory} copy={copy.updates} />
      </main>

      {/* Full footer, Educators column included — the creator funnel's home
          entry point lives here, below every student cluster. */}
      <Footer />

      {/* Mobile thumb-zone CTA (Fitts's law): the one action this page exists
          for, parked where the thumb already rests. Slides in only after the
          hero's copy of the button has scrolled away — see heroGone above. */}
      <div
        className={`md:hidden fixed bottom-0 left-0 right-0 z-40 p-3 pb-[max(12px,env(safe-area-inset-bottom))] bg-background/90 backdrop-blur-xl border-t border-border/60 transition-transform duration-300 ease-out ${
          heroGone ? "translate-y-0" : "translate-y-full"
        }`}
        aria-hidden={!heroGone}
      >
        <Link
          to={primaryHref}
          onClick={rememberPrimary}
          className="w-full h-14 rounded-2xl bg-[#6C3EF4] hover:bg-[#5B2FE3] text-white shadow-lg shadow-[#6C3EF4]/30 flex flex-col items-center justify-center transition-colors"
        >
          <span className="inline-flex items-center gap-2 text-[15.5px] font-extrabold tracking-tight">
            <Play className="h-4 w-4 fill-current" /> {copy.hero.ctaTitle}
          </span>
          <span className="text-[11px] font-medium text-white/70 truncate max-w-[85vw]">
            {primaryExam ? primaryExam.name : homeBrowseLabel(copy.hero, selectedCategory, selectedGroup)}
          </span>
        </Link>
      </div>
    </div>
  );
};

export default HomeLanding;
