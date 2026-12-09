/**
 * homeCopy.ts — every human-readable string on the student home page, in
 * English and Hindi, as one typed table per component.
 *
 * The Hindi landing page (/hindi) is a separate URL for SEO — "फ्री मॉक टेस्ट"
 * and "पिछले वर्ष के प्रश्न पत्र" are queries the English page can never win —
 * NOT a UI language toggle. Both pages render the same components with the
 * same logic; only this table changes hands, so the two can never drift
 * behaviourally.
 *
 * Conventions: brand ("MockSetu"), exam names ("SSC MTS"), and interface
 * proper nouns students meet in the real English CBT ("Save & Next" stays
 * translated here because SSC's own CBT is bilingual) follow common coaching
 * usage — Hinglish where aspirants actually speak Hinglish, shuddh Hindi
 * nowhere it would read like a government circular.
 */

export type HeroCopy = {
    forLabel: string;
    h1a: string;
    h1b: string;
    subA: string;
    subB: string;
    searchPlaceholder: string;
    searchAria: string;
    pyqBadge: string;
    start: string;
    browseFull: string;
    noMatchLead: string;
    noMatchBrowse: string;
    chipsQuestion: string;
    /** The first exam-group tab: every group at once. */
    groupsAll: string;
    /**
     * The tab for the system group "Others". Every other tab shows the
     * admin's group name as written (like exam names, those stay English on
     * /hindi); "Others" is a plain word rather than a name, so it is
     * translated like "All".
     */
    groupsOthers: string;
    /** What a screen reader calls the row of group tabs. */
    groupsAria: string;
    more: string;
    ctaTitle: string;
    browseCategory: (category: string) => string;
    /** The button's label when a group tab is chosen but no paper can be started in it. */
    browseGroup: (group: string) => string;
    /** browseGroup for the system group "Others", whose name the sentence cannot take ("Browse Others exams"). */
    browseOthers: string;
    browseLibrary: string;
    trustLine: string;
};

export type CycleCopy = {
    eyebrow: string;
    titleMts: string;
    titleGeneric: string;
    titleCategory: (category: string) => string;
    mtsBadge: string;
    opensIn: string;
    calendarNote: string;
    openNowTitleA: string;
    openNowTitleB: string;
    openNowNote: string;
    closedTitle: string;
    closedNote: string;
    cycleLink: string;
    countdown: { days: string; hrs: string; min: string; sec: string };
    shelfEyebrow: string;
    shelfTitle: (category: string) => string;
    shelfNote: string;
    /**
     * shelfNote for a group's shelf (a group tab chosen, no exam). shelfNote
     * promises papers narrowed to the one exam being prepared for ("filtered to
     * exactly what you're preparing for", "ठीक उसी परीक्षा के लिए"), which a
     * shelf spanning every exam in a group is not. The title and the button
     * read naturally with a group's name, so only the note needs its own.
     */
    shelfNoteGroup: (group: string) => string;
    shelfButton: (category: string) => string;
    resumeEyebrow: string;
    resumeNote: (category: string | null) => string;
    resumeButton: string;
    firstEyebrow: string;
    firstTitle: string;
    firstNote: string;
    firstLink: string;
};

/**
 * A "scope" below is what the shelf is narrowed to: an exam ("SSC MTS") or,
 * with only a group tab chosen, the group ("Engineering"). Every string that
 * takes one has to read naturally with either.
 *
 * The system group "Others" is the exception: a catch-all, not a name, so it
 * cannot stand where a name goes ("View all Others papers"). The titles take
 * scopeOthers as their scope; the two sentences have their own wording.
 */
export type PapersCopy = {
    eyebrowPyq: string;
    eyebrowFresh: string;
    titlePyq: (scope: string) => string;
    titleMock: (scope: string) => string;
    scopeAll: string;
    /** The titles' scope when the shelf is the system group "Others". */
    scopeOthers: string;
    subtitlePyq: string;
    subtitleFallback: (scope: string) => string;
    /** subtitleFallback for the system group "Others". */
    subtitleFallbackOthers: string;
    subtitleAll: string;
    practiceAsMock: string;
    viewAll: (scope: string | null) => string;
    /** viewAll for the system group "Others". */
    viewAllOthers: string;
};

export type CbtCopy = {
    eyebrow: string;
    title: string;
    subtitle: string;
    demoTitle: string;
    questionOf: (n: number, total: number) => string;
    optionsAria: string;
    markForReview: string;
    marked: string;
    saveNext: string;
    palette: string;
    goToQuestion: (n: number) => string;
    legendAnswered: string;
    legendMarked: string;
    legendVisited: string;
    legendNotVisited: string;
    answeredSuffix: string;
    cta: string;
    questions: Array<{ text: string; options: string[] }>;
};

export type UpdatesCopy = {
    eyebrow: string;
    titleGeneric: string;
    titleCategory: (category: string) => string;
    minRead: (minutes: number) => string;
    pillarLink: string;
    /**
     * Link labels for the other exams that have a landing page, keyed by the
     * category slug (slugifyCategory of the exam category) that UpdatesCluster
     * maps to a route. Shown only when that exam is the chosen category;
     * pillarLink (SSC MTS) keeps its own line, so no other exam's view changes.
     */
    pillarLinksByExam: Record<string, string>;
    allGuides: string;
};

export type HomeCopy = {
    hero: HeroCopy;
    cycle: CycleCopy;
    papers: PapersCopy;
    cbt: CbtCopy;
    updates: UpdatesCopy;
};
