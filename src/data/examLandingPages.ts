export type ExamFaq = { question: string; answer: string };

export type ExamSection = {
  heading: string;
  body: string;
  bullets?: string[];
};

/** A blog article this landing page hubs into. See `guides` below. */
export type ExamGuide = { slug: string; label: string; blurb: string };

/**
 * The exam group a landing page sits under: one layer above its category, and
 * the same groups the library filters by (/marketplace?group=<slug>).
 *
 * Both halves are load-bearing. `label` must be a group the admin console
 * actually has (the starting set is seeded by
 * supabase/migrations/20261202000000_exam_groups.sql), and `slug` must be
 * exactly the slug the database derives from that name (exam_group_slug,
 * mirrored by slugifyGroup in src/lib/examGroups.ts), because the library
 * finds a group BY SLUG. Rename a group in the admin dashboard and rename it
 * here too, or these links quietly open an unfiltered library.
 * src/__tests__/exam-groups-landing.test.mjs pins both halves to the seed.
 *
 * Plain strings rather than slugifyGroup(label) on purpose: scripts/prerender.mjs
 * bundles this module at build time, and keeping it free of imports keeps
 * anything it might pull in from breaking that step.
 */
export type ExamLandingGroup = { slug: string; label: string };

export type ExamLanding = {
  slug: string;
  examName: string;
  examShort: string;
  /**
   * Exam cycle this page is written for, e.g. "2027". Used in headings so the
   * year lives in data rather than in JSX — a hardcoded year silently goes
   * stale on every page at once and is the sort of thing nobody notices until
   * a candidate does.
   */
  cycle?: string;
  /**
   * See ExamLandingGroup. Drives the breadcrumb's group level, the hero's
   * "Browse <group> Mocks" CTA, the cross-link grid's lead cards (the group's
   * other landing pages, before `related`; see landingCrossLinks) and its last
   * card, "All <group> exams". Not the grid's heading: that is always the
   * generic "More Free Mock Tests", because the grid also holds hand-picked
   * pages from other groups.
   */
  group: ExamLandingGroup;
  tagline: string;
  metaTitle: string;
  metaDescription: string;
  keywords: string;
  hero: {
    badge: string;
    h1: string;
    intro: string;
    stats: { value: string; label: string }[];
  };
  pattern: {
    heading: string;
    rows: { label: string; value: string }[];
  };
  sections: ExamSection[];
  syllabus: { subject: string; topics: string[] }[];
  whyMockSetu: { title: string; desc: string }[];
  faqs: ExamFaq[];
  /**
   * Articles in this exam's topic cluster. The landing page is the URL the
   * cluster exists to lift, so it links back out to the cluster deliberately —
   * a hub with no outbound links to its spokes is a hub in name only.
   */
  guides?: ExamGuide[];
  /**
   * Hand-picked cross-links, always shown, after the other landing pages in
   * this page's group (see landingCrossLinks); one the group already lists is
   * not shown twice. The group's pages lead because they are the better next
   * page, but these never drop out: they are the other pages' inbound links.
   */
  related: { slug: string; label: string }[];
  /**
   * ISO date of the last editorial refresh of this page's cycle facts, shown
   * in the hero as "Updated …" so a reader (and a crawler) can tell a current
   * calendar from a stale one. Bump it whenever a dated claim on the page
   * changes; a page without one shows nothing.
   */
  updatedAt?: string;
  /**
   * The current cycle's dated milestones — registration, city slip, admit
   * card, exam days, result — rendered as a list straight after the pattern
   * table, and mirrored by scripts/prerender.mjs in the same position. Plain
   * data so the prerenderer can read it; refresh it with `updatedAt` each
   * cycle, and keep "expected" in the value of any date that is not official.
   */
  keyDates?: { heading: string; note?: string; rows: { label: string; value: string }[] };
};

export const EXAM_LANDING_PAGES: Record<string, ExamLanding> = {
  "jee-main": {
    slug: "jee-main",
    examName: "JEE Main",
    examShort: "JEE Main",
    cycle: "2027",
    // Bump whenever a dated claim on this page changes. The 2027 calendar
    // below was taken from the NTA bulletin of 24 October 2026 as reported
    // across several sources; the owner re-checks jeemain.nta.nic.in before
    // each milestone (city slip, admit card, result).
    updatedAt: "2026-12-06",
    group: { slug: "engineering", label: "Engineering" },
    tagline: "Free JEE Main Mock Test 2027 — Practice in Real NTA Conditions",
    metaTitle: "Free JEE Main Mock Test 2027 — Online Exam Simulator | MockSetu",
    metaDescription:
      "Free JEE Main 2027 mock test in real NTA conditions. Session 1 is 20–28 January: full 75-question, 300-mark papers with the real palette, Section B keypad and analytics.",
    keywords:
      "JEE Main mock test, free JEE Main mock test, JEE Main online mock test, JEE Main 2027 mock test, JEE Main mock test 2027, jee mains mock test, jee mains 2027, JEE Main exam simulator, NTA mock test, NTA pattern mock test, JEE mock test free, JEE Main practice paper, JEE Main sample paper 2027, JEE Main model paper, JEE Main previous year question papers, JEE Main test series free, JEE Main online test free, JEE Main 2027 exam date, JEE Main 2027 session 1, JEE Main 2027 admit card",
    hero: {
      badge: "JEE Main 2027 · Session 1 from 20 January · 300 Marks · 3 Hours",
      h1: "Free JEE Main Mock Test — Practice in NTA Exam-Day Conditions",
      intro:
        "JEE Main 2027 Session 1 runs on 20–24 and 28 January 2027 and Session 2 on 2–7 April. Practise under the exact conditions of the real National Testing Agency (NTA) paper: MockSetu's free JEE Main mock test simulator gives you a 3-hour, 300-mark, full-length paper with the real question palette, mark-for-review states, a Section B numerical keypad where all five numericals per subject are compulsory and carry −1, and analytics that show where you actually lose marks. No payment, no limits — just disciplined practice.",
      stats: [
        { value: "75", label: "Questions" },
        { value: "3 hrs", label: "Duration" },
        { value: "300", label: "Max Marks" },
      ],
    },
    pattern: {
      heading: "JEE Main 2027 Exam Pattern",
      rows: [
        { label: "Conducting body", value: "National Testing Agency (NTA)" },
        { label: "Mode", value: "Computer-Based Test (CBT), multiple days and two daily shifts" },
        { label: "Sections", value: "Physics, Chemistry, Mathematics" },
        { label: "Total questions", value: "75 (25 per subject, all compulsory)" },
        { label: "Section A (MCQ)", value: "20 per subject, all compulsory, 4 marks each" },
        { label: "Section B (Numerical)", value: "5 per subject, all compulsory, 4 marks each" },
        { label: "Marking scheme", value: "+4 correct, −1 incorrect, 0 unattempted — the penalty applies in Section B as well as Section A" },
        { label: "Total marks", value: "300 (100 per subject)" },
        { label: "Duration", value: "3 hours (4 hours for eligible PwD candidates)" },
        { label: "Shift timings", value: "9:00 AM – 12:00 noon and 3:00 PM – 6:00 PM (Paper 2A/2B run to 12:30 PM and 6:30 PM)" },
        { label: "Scoring", value: "Shift-wise percentile (normalisation); better of your two sessions counts" },
        { label: "Languages", value: "13 languages including English, Hindi, Tamil, Telugu, Marathi" },
        { label: "Sessions", value: "Two — Session 1 on 20, 21, 22, 23, 24 and 28 January 2027; Session 2 on 2–7 April 2027" },
      ],
    },
    keyDates: {
      heading: "JEE Main 2027 Important Dates",
      note:
        "From the NTA information bulletin of 24 October 2026 and later public notices, as reported. Confirm every date on jeemain.nta.nic.in before acting on it; the admit card is the only document that names your own day and shift.",
      rows: [
        { label: "Session 1 registration", value: "24 October – 22 November 2026 (closed; late-fee window to 26 November, corrections 27–29 November)" },
        { label: "Session 1 city intimation slip", value: "30 December 2026" },
        { label: "Session 1 admit card", value: "13 January 2027" },
        { label: "Session 1 exam", value: "20, 21, 22, 23, 24 and 28 January 2027 — two shifts a day" },
        { label: "Session 1 answer key and result", value: "Not yet dated; result expected in February 2027" },
        { label: "Session 2 registration", value: "5 January – 3 February 2027 (likely to close before the Session 1 result — register regardless)" },
        { label: "Session 2 city slip / admit card", value: "12 March 2027 / 25 March 2027" },
        { label: "Session 2 exam", value: "2 – 7 April 2027" },
        { label: "Final result and JEE Advanced qualifying list", value: "Expected second half of April 2027" },
        { label: "JEE Advanced 2027", value: "Sunday, 23 May 2027 (IIT Delhi)" },
      ],
    },
    sections: [
      {
        heading: "Why JEE Main mock tests matter more than reading theory",
        body:
          "Most JEE aspirants fail not because they don't know the syllabus — they fail because they can't apply it under 3 hours of relentless pressure. Real JEE Main toppers consistently report that mock tests, not textbooks, were what moved their score from 200 to 270+. A serious mock test plan trains four things that no amount of theory can: question-selection instinct, time-per-question pacing, mental stamina across 180 minutes, and the ability to recover after a brutal Physics section. MockSetu's JEE simulator replicates every UI element of the real NTA portal so that on exam day, nothing surprises you.",
      },
      {
        heading: "How to use MockSetu for JEE Main preparation",
        body:
          "Work backwards from your session. Start at one full-length paper a fortnight from around six months out, accepting that parts will be unattempted — an early mock measures navigation, pacing and three-hour stamina, none of which need a finished syllabus. Move to weekly about three months out, then twice weekly at eight weeks. In the final fortnight, drop back to one and spend the freed hours on your error log: that taper is deliberate, because the last two weeks build no new capability and a punishing schedule there simply arrives at the exam exhausted. For Session 1 on 20 January 2027 that means two papers a week from about 20 December and the last one no later than three days before your shift. Budget an hour and a half of review for every hour attempted, or you are taking too many mocks rather than too few.",
        bullets: [
          "Take mocks in the same shift slot as your expected exam shift (9 AM or 3 PM) — the admit card on 13 January fixes which",
          "All five Section B numericals per subject are scored and a wrong value costs −1, so commit a number only when your method is complete",
          "Always enter an answer before marking a question for review; marked-and-empty is not counted",
          "Sort every lost mark into concept gap, application gap, execution error or selection error",
          "Also review correct answers that took over four minutes — they cost you two other questions",
          "Track accuracy and marks lost to negatives per subject, not just the total score",
        ],
      },
    ],
    syllabus: [
      {
        subject: "Physics",
        topics: [
          "Mechanics (Kinematics, Laws of Motion, Work-Energy-Power, Rotational Motion)",
          "Thermodynamics & Kinetic Theory of Gases",
          "Electrostatics & Current Electricity",
          "Magnetism & Electromagnetic Induction",
          "Optics (Ray + Wave)",
          "Modern Physics (Dual Nature, Atoms, Nuclei, Semiconductors)",
          "Oscillations & Waves",
          "Experimental Skills (vernier, screw gauge, metre bridge, potentiometer, focal length)",
        ],
      },
      {
        subject: "Chemistry",
        topics: [
          "Physical: Mole concept, Thermodynamics, Equilibrium, Electrochemistry, Chemical Kinetics",
          "Organic: GOC, Hydrocarbons, Alcohols/Phenols/Ethers, Aldehydes/Ketones, Amines, Biomolecules",
          "Inorganic: Periodic table, Chemical bonding, Coordination compounds, d & f block elements",
          "Solutions & colligative properties",
          "Purification & Characterisation of Organic Compounds",
        ],
      },
      {
        subject: "Mathematics",
        topics: [
          "Algebra (Quadratic equations, Sequences, Permutations & Combinations, Binomial theorem)",
          "Calculus (Limits, Continuity, Differentiation, Application of Derivatives, Integration)",
          "Coordinate Geometry (Straight lines, Circles, Parabola, Ellipse, Hyperbola)",
          "Trigonometry & Inverse Trigonometric Functions",
          "Vectors & 3D Geometry",
          "Probability & Statistics",
          "Matrices & Determinants",
        ],
      },
    ],
    whyMockSetu: [
      {
        title: "Identical NTA interface",
        desc: "Question palette, colour-coded status, mark-for-review, section switcher — pixel-matched to the real CBT portal.",
      },
      {
        title: "One clock, three subjects — like the real paper",
        desc: "JEE Main has no per-section timer, so the simulator gives you one 3-hour clock and lets you rehearse your own per-subject budget instead of enforcing a fake one.",
      },
      {
        title: "Section B enforced properly",
        desc: "Numerical answers on an on-screen keypad, all five per subject compulsory with −1 for a wrong value, and the rounding and unit traps that only show up on a real interface.",
      },
      {
        title: "Deep analytics",
        desc: "See your accuracy per chapter, time-per-question trend, and ranks vs. previous attempts — not just a final score.",
      },
      {
        title: "100% free, unlimited attempts",
        desc: "Other platforms gate the good mocks behind paywalls. MockSetu's full JEE Main library is free forever.",
      },
    ],
    faqs: [
      {
        question: "Is the MockSetu JEE Main mock test really free?",
        answer:
          "Yes. Every JEE Main mock test on MockSetu is 100% free with unlimited attempts. There is no paid tier, no card required, and no daily limit.",
      },
      {
        question: "When is JEE Main 2027?",
        answer:
          "Session 1 is scheduled for 20, 21, 22, 23, 24 and 28 January 2027 and Session 2 for 2 to 7 April 2027, each in two daily shifts (9 AM–12 noon and 3–6 PM). NTA published the information bulletin on 24 October 2026. The Session 1 city intimation slip is scheduled for 30 December 2026 and the admit card for 13 January 2027; confirm every date on jeemain.nta.nic.in.",
      },
      {
        question: "Is JEE Main 2027 registration still open?",
        answer:
          "Session 1 registration closed on 22 November 2026, with a late-fee window to 26 November and corrections on 27–29 November. Session 2 registration is reported to run from 5 January to 3 February 2027 — likely before the Session 1 result is out — so register for April inside that window rather than waiting for your January score. Only your better session counts.",
      },
      {
        question: "Does the MockSetu JEE simulator match the actual NTA interface?",
        answer:
          "Yes. We replicate the NTA Computer-Based Test interface — including the question palette, colour codes for answered/marked/visited questions, mark-for-review flag, section switcher, and forced-time-up auto-submit.",
      },
      {
        question: "How many JEE Main mock tests should I take before the exam?",
        answer:
          "Serious candidates sit around 25–40 full-length papers across the cycle. For Session 1 on 20 January 2027, that means one a week through early December, two a week from about 20 December, and the last no later than three days before your shift; for Session 2 in April, one a week from mid-February rising to two a week in March. Every paper needs a ninety-minute review the same day, or it is not worth sitting.",
      },
      {
        question: "Will MockSetu show me my JEE Main rank?",
        answer:
          "MockSetu shows your percentile rank compared to other students who have taken the same mock, plus a detailed score breakdown by subject, chapter, and question type. The actual NTA rank only becomes available after the official JEE exam.",
      },
      {
        question: "Can I take a JEE Main mock test on mobile?",
        answer:
          "Yes — MockSetu's JEE simulator works fully on mobile browsers. That said, we strongly recommend taking timed mocks on a laptop or desktop to replicate the real exam-hall environment.",
      },
      {
        question: "Does MockSetu support Section B (numerical answer type) questions?",
        answer:
          "Yes. Both Section A (MCQ) and Section B (numerical answer) are fully supported on the current NTA scheme — 20 MCQs and 5 numericals per subject, all 75 compulsory, with −1 applied to a wrong numerical exactly as NTA scores it.",
      },
      {
        question: "When is the JEE Main 2027 admit card released?",
        answer:
          "The Session 1 admit card is scheduled for 13 January 2027 and the Session 2 admit card for 25 March 2027. The city intimation slip comes first — 30 December 2026 for Session 1, 12 March 2027 for Session 2 — and names only your city so you can arrange travel; the admit card names the centre, date and shift.",
      },
      {
        question: "Is there negative marking in JEE Main Section B?",
        answer:
          "Yes. One mark is deducted for a wrong numerical answer, the same as in Section A. Section B was penalty-free only under the older optional structure, and NTA discontinued that from the 2025 cycle — the choice of 5 out of 10 is gone and all five numericals per subject are compulsory. Because there is no option list to eliminate from, a blind guess at a numerical value is close to pure loss; a considered one is still worth making.",
      },
      {
        question: "How many marks are needed for 99 percentile in JEE Main?",
        answer:
          "Historically around the mid-hundreds out of 300, but the figure moves every cycle with candidate numbers and paper difficulty. Percentile is your position among candidates in your own shift, not a percentage of marks, so treat any specific number as an indicative band and train against a raw-marks target with a fifteen-to-twenty-mark buffer.",
      },
      {
        question: "Does a harder JEE Main shift lower my score?",
        answer:
          "No. Percentiles are computed within your own shift, so a harder paper means fewer candidates in that shift scored well and the percentile attached to any given raw mark rises. The top scorer in every shift receives a percentile of 100 regardless of that shift's difficulty, which is why shift-hunting is wasted effort.",
      },
      {
        question: "What is the JEE Main cutoff for JEE Advanced?",
        answer:
          "It is the category-wise NTA score of the last candidate inside the top 2,50,000, published only with the final result. In 2026 the lines were 93.41 for General, 82.42 for GEN-EWS, 80.92 for OBC-NCL, 63.92 for SC and 52.02 for ST. They move every cycle with the candidate pool, so plan a buffer above your category's 2026 line rather than aiming at it.",
      },
      {
        question: "Has the 75 percent criteria been removed for JEE Main?",
        answer:
          "No. Admission to NITs, IIITs and other centrally funded institutes through JoSAA requires at least 75 percent aggregate in Class 12 or a place in the top twenty percentile of your board — 65 percent for SC and ST candidates. It was waived in some pandemic-affected cycles, which is why claims of permanent removal still circulate.",
      },
    ],
    guides: [
      {
        slug: "jee-main-2027-exam-date-and-notification",
        label: "JEE Main 2027 Exam Date & Schedule",
        blurb: "Session 1 on 20–28 January, Session 2 on 2–7 April, and every date in between — what has closed and what is next.",
      },
      {
        slug: "jee-main-2027-city-intimation-slip",
        label: "City Intimation Slip (30 December)",
        blurb: "What the slip shows, how to download it, how it differs from the admit card, and what to do the day it arrives.",
      },
      {
        slug: "jee-main-admit-card-and-exam-day-guide",
        label: "Admit Card & Exam Day (13 January)",
        blurb: "What to check on the card, what to carry, reporting and gate-closing times, and the first ten minutes at the terminal.",
      },
      {
        slug: "jee-main-2027-session-1-final-six-weeks-plan",
        label: "Final Six Weeks Plan for Session 1",
        blurb: "Week by week to 20 January, how many mocks to sit, and the date after which nothing new is learnt.",
      },
      {
        slug: "jee-main-last-30-days-revision-plan",
        label: "Last 30 Days Revision Plan",
        blurb: "The taper: fewer mocks, sharper review, the formula sheet that is actually yours, and the day before the paper.",
      },
      {
        slug: "jee-main-syllabus-2027",
        label: "JEE Main Syllabus 2027",
        blurb: "Full PCM topic list, what the 2024 reduction removed, and which chapters carry marks.",
      },
      {
        slug: "jee-main-exam-pattern-and-marking-scheme",
        label: "Exam Pattern & Marking Scheme",
        blurb: "75 compulsory questions, +4/−1 in both sections, and what each rule implies for how you attempt the paper.",
      },
      {
        slug: "jee-main-chapter-wise-weightage",
        label: "Chapter-Wise Weightage",
        blurb: "Where the marks concentrate across all three subjects, and how to sequence them.",
      },
      {
        slug: "jee-main-previous-year-question-papers",
        label: "Previous Year Question Papers",
        blurb: "How many years to solve, chapter-wise versus year-wise, and the review that pays.",
      },
      {
        slug: "jee-main-mock-test-strategy",
        label: "Mock Test Strategy",
        blurb: "How many, how often, and the four-bucket review that actually raises scores.",
      },
      {
        slug: "jee-main-numerical-value-questions",
        label: "Section B Numerical Questions",
        blurb: "Five compulsory numericals per subject at +4/−1, and avoiding rounding and entry errors.",
      },
      {
        slug: "jee-main-attempt-strategy",
        label: "Attempt Strategy",
        blurb: "Which questions to leave, when a guess is worth it, and the subject order that protects accuracy.",
      },
      {
        slug: "jee-main-common-mistakes",
        label: "Common Mistakes",
        blurb: "The errors that cost marks every cycle, and how each one is caught in a mock before it is made in the hall.",
      },
      {
        slug: "jee-main-2027-registration-and-application-form",
        label: "Session 2 Registration (5 Jan – 3 Feb)",
        blurb: "Session 1 has closed. The Session 2 window, the fees, and the form fields that are effectively permanent.",
      },
      {
        slug: "jee-main-session-1-vs-session-2",
        label: "Session 1 vs Session 2",
        blurb: "Why best-of-two makes January near free, and how to use the ten-week gap.",
      },
      {
        slug: "jee-main-answer-key-and-response-sheet",
        label: "Answer Key & Response Sheet",
        blurb: "Score yourself to the mark within days of the paper, and decide whether a challenge is worth the fee.",
      },
      {
        slug: "jee-main-2027-result-date-and-scorecard",
        label: "Result & Scorecard",
        blurb: "When the Session 1 result is expected, how to read the percentile, and why no rank appears yet.",
      },
      {
        slug: "jee-main-normalisation-and-nta-score",
        label: "Normalisation & NTA Score",
        blurb: "How shift-wise percentile is computed, and why your marks are not your score.",
      },
      {
        slug: "jee-main-marks-vs-percentile",
        label: "Marks vs Percentile",
        blurb: "The shape of the curve, and where your next twenty marks should come from.",
      },
      {
        slug: "jee-main-qualifying-cutoff-for-jee-advanced",
        label: "Cutoff for JEE Advanced",
        blurb: "The 2026 category-wise lines, the top 2,50,000 rule, and what to do when your score sits near the line.",
      },
      {
        slug: "jee-main-cutoff-for-nits-and-iiits",
        label: "NIT & IIIT Cutoffs",
        blurb: "Opening and closing ranks, home-state quota, and what moves between JoSAA rounds.",
      },
      {
        slug: "jee-main-eligibility-criteria",
        label: "Eligibility Criteria",
        blurb: "Age, attempts, subject requirements and the 75 percent rule, stated precisely.",
      },
      {
        slug: "jee-advanced-2027-exam-date-eligibility-and-pattern",
        label: "JEE Advanced 2027",
        blurb: "23 May under IIT Delhi: who qualifies, the two-paper pattern, and the road from JEE Main.",
      },
      {
        slug: "jee-main-josaa-counselling-guide",
        label: "JoSAA Counselling",
        blurb: "Choice filling, rounds, freeze and float, and the documents that trip candidates up.",
      },
    ],
    related: [
      { slug: "neet-ug", label: "NEET UG Mock Test" },
      { slug: "cat", label: "CAT Mock Test" },
      { slug: "gate", label: "GATE Mock Test" },
    ],
  },

  "jee-advanced": {
    slug: "jee-advanced",
    examName: "JEE Advanced",
    examShort: "JEE Advanced",
    cycle: "2027",
    // The date and organising IIT come from IIT Delhi's announcement of
    // 13 November 2026 (jeeadv.ac.in); registration, admit card and result
    // dates are expectations from recent cycles until the brochure is out.
    updatedAt: "2026-12-06",
    group: { slug: "engineering", label: "Engineering" },
    tagline: "Free JEE Advanced Mock Test 2027 — Paper 1 and Paper 2 in Real CBT Conditions",
    metaTitle: "Free JEE Advanced Mock Test 2027 — Paper 1 & 2 Simulator | MockSetu",
    metaDescription:
      "Free JEE Advanced 2027 mock tests: two three-hour papers with multiple-correct questions, partial marking and numerical answers on the real CBT screen. Exam on 23 May 2027.",
    keywords:
      "JEE Advanced mock test, free JEE Advanced mock test, JEE Advanced 2027 mock test, JEE Advanced online test series free, JEE Advanced paper 1 paper 2 mock test, JEE Advanced practice test, JEE Advanced exam simulator, IIT JEE mock test free, JEE Advanced 2027, JEE Advanced 2027 exam date, JEE Advanced previous year papers, JEE Advanced test series, JEE Advanced sample paper",
    hero: {
      badge: "JEE Advanced 2027 · Sunday 23 May · Two Papers · IIT Delhi",
      h1: "Free JEE Advanced Mock Test — Two Papers, Real IIT-Style Marking",
      intro:
        "JEE Advanced 2027 is on Sunday, 23 May 2027, organised by IIT Delhi: Paper 1 in the morning, Paper 2 in the afternoon, both compulsory, three hours each. MockSetu's free JEE Advanced mock tests rehearse exactly that — multiple-correct questions with partial marks and a penalty the moment a wrong option is added, numerical answers typed on a real keypad, one clock per paper with no per-subject timer — and the analytics show where Paper 2 falls away from Paper 1. No payment, no limits.",
      stats: [
        { value: "2", label: "Papers" },
        { value: "3 hrs", label: "Each paper" },
        { value: "23 May", label: "Exam 2027" },
      ],
    },
    pattern: {
      heading: "JEE Advanced 2027 Exam Pattern",
      rows: [
        { label: "Organising institute", value: "IIT Delhi, on behalf of the Joint Admission Board (JAB), for 2027" },
        { label: "Exam date", value: "Sunday, 23 May 2027" },
        { label: "Mode", value: "Computer-Based Test (CBT)" },
        { label: "Papers", value: "Two — Paper 1 and Paper 2, both compulsory, on the same day" },
        { label: "Duration", value: "3 hours each (4 hours each for eligible PwD candidates)" },
        { label: "Subjects", value: "Physics, Chemistry, Mathematics in each paper" },
        { label: "Question types", value: "Single-correct MCQ, multiple-correct MCQ with partial marking, numerical-value, and matching or paragraph-based sets — the mix is set by the organising IIT" },
        { label: "Marking scheme", value: "Announced on the paper and differs by question type: full, partial, zero and negative marks per section" },
        { label: "Total marks", value: "Not fixed in advance; recent papers carried 180 marks each, 360 in total" },
        { label: "Eligibility gate", value: "Top 2,50,000 in JEE Main 2027 Paper 1 across categories, plus the age, attempt and Class 12 conditions" },
        { label: "Attempts", value: "Maximum two, in consecutive years" },
        { label: "Languages", value: "English and Hindi" },
      ],
    },
    keyDates: {
      heading: "JEE Advanced 2027 Important Dates",
      note:
        "The exam date and organising institute are from IIT Delhi's announcement on jeeadv.ac.in; registration, admit card and result dates are expectations from recent cycles until the information brochure is published. Confirm each one on the official portal.",
      rows: [
        { label: "JEE Main 2027 Session 1", value: "20, 21, 22, 23, 24 and 28 January 2027" },
        { label: "JEE Main 2027 Session 2", value: "2 – 7 April 2027" },
        { label: "JEE Main final result and Advanced qualifying list", value: "Expected second half of April 2027" },
        { label: "JEE Advanced registration", value: "Not yet dated — expected late April to early May 2027, open for about a week" },
        { label: "Admit card", value: "Expected mid-May 2027" },
        { label: "JEE Advanced 2027 exam", value: "Sunday, 23 May 2027 — Paper 1 morning, Paper 2 afternoon, both compulsory" },
        { label: "Result", value: "Expected early June 2027" },
        { label: "Architecture Aptitude Test (AAT)", value: "Expected June 2027, for qualified B.Arch aspirants" },
        { label: "JoSAA counselling", value: "Expected to open in June 2027" },
      ],
    },
    sections: [
      {
        heading: "Why JEE Advanced needs its own mock habit",
        body:
          "By the time a candidate qualifies for JEE Advanced they have sat dozens of JEE Main papers, and every habit those papers built is wrong for the IIT exam: one risk rule applied everywhere, 75 questions at speed, one sitting. JEE Advanced is two papers on one day, fifty-odd questions in three hours each, several marking rules in the same paper, and problems that bind two or three concepts into one. A mock that keeps the Main habits rehearses the wrong exam. MockSetu's JEE Advanced mocks are built as separate Paper 1 and Paper 2 sittings with the real question types and the real marking rules, so the instincts you build — mark only what you are sure of on a multiple-correct question, attempt every no-penalty numerical, budget three subjects across one clock twice in a day — are the ones 23 May rewards.",
      },
      {
        heading: "How to use MockSetu for JEE Advanced preparation",
        body:
          "Between the JEE Main result and 23 May there is room for ten to fourteen full two-paper days, and fewer is fine if each one is reviewed properly. Sit Paper 1 and Paper 2 on the same day with the real break between them, at the real times, every time: the afternoon paper is where Advanced candidates lose marks they would not lose in isolation, and a mock sat on two separate days never finds that out. Score each paper by the format's own rules, label every lost mark, and re-solve the multi-concept problems cold the next morning. Previous Advanced papers sat whole and unseen are the best mocks available; strip the out-of-syllabus items from papers older than the 2023 revision.",
        bullets: [
          "Sit both papers in one day: morning paper from about 9 AM, the brochure's break, afternoon paper from about 2:30 PM — no phone and no notes between them",
          "On multiple-correct questions, mark only the options you are sure of; one wrong option turns partial marks into a negative score",
          "Attempt every numerical-value question in a no-penalty section, however uncertain — a blank there is the one guaranteed zero",
          "Read the marking instructions for every section in the first two minutes of each paper; they change between years",
          "Compare Paper 2 accuracy against Paper 1 after every mock — a drop is a stamina problem, fixed by more same-day sittings, not more theory",
          "Keep a running list of marks lost to the marking rule rather than the physics; it should be empty within three mocks",
        ],
      },
    ],
    syllabus: [
      {
        subject: "Physics",
        topics: [
          "General: units and dimensions, error analysis, and the experiments (vernier calipers, screw gauge, metre bridge, calorimeter)",
          "Mechanics: kinematics, Newton's laws, work-energy, rigid-body rotation and rolling, gravitation, SHM, waves, fluids and elasticity",
          "Thermal physics: thermal expansion, calorimetry, kinetic theory, laws of thermodynamics, heat transfer and radiation laws",
          "Electricity and magnetism: electrostatics, capacitance, current electricity, magnetic fields and forces, electromagnetic induction, AC circuits",
          "Electromagnetic waves and optics: ray optics through lens and mirror combinations, wave optics (interference, diffraction, polarisation)",
          "Modern physics: atomic models, photoelectric effect, X-rays, de Broglie wavelength, nuclei and radioactivity",
        ],
      },
      {
        subject: "Chemistry",
        topics: [
          "Physical: atomic structure, chemical bonding, gaseous and liquid states, thermodynamics, chemical and ionic equilibrium, electrochemistry, kinetics, solid state, solutions, surface chemistry",
          "Inorganic: periodicity, s-, p-, d- and f-block elements, coordination compounds, isolation of metals, qualitative analysis of salts",
          "Organic: basic principles and reaction mechanisms, stereochemistry, hydrocarbons, haloalkanes and haloarenes, alcohols, phenols and ethers, carbonyl compounds and carboxylic acids, amines, biomolecules, polymers",
          "Practical chemistry: detection of ions and functional groups, titration-based calculations",
        ],
      },
      {
        subject: "Mathematics",
        topics: [
          "Algebra: sets, relations and functions, complex numbers, quadratic equations, sequences and series, permutations and combinations, binomial theorem, logarithms",
          "Matrices and determinants; probability and statistics",
          "Trigonometry and inverse trigonometric functions",
          "Analytical geometry: straight lines, circles, conics, and three-dimensional geometry",
          "Differential calculus: limits, continuity, differentiation and its applications",
          "Integral calculus: indefinite and definite integrals, areas, differential equations",
          "Vectors: algebra of vectors, scalar and vector products, applications to geometry",
        ],
      },
    ],
    whyMockSetu: [
      {
        title: "Two papers, one day",
        desc: "Paper 1 and Paper 2 as separate three-hour sittings, each on its own clock, so you rehearse the afternoon paper the way the hall runs it.",
      },
      {
        title: "Partial marking scored the IIT way",
        desc: "Multiple-correct questions award part marks for a correct subset and a negative mark the moment a wrong option is added — set per section, exactly as the paper instructs.",
      },
      {
        title: "Numerical answers on a real keypad",
        desc: "Type values to the stated precision. Rounding, sign and unit traps show up here, not on 23 May.",
      },
      {
        title: "One clock, three subjects",
        desc: "No per-subject timer, so you practise your own split across Physics, Chemistry and Mathematics twice in a day.",
      },
      {
        title: "Analytics that compare the two papers",
        desc: "Accuracy by chapter and question type, time per question, and how far Paper 2 fell away from Paper 1 — the number no other practice gives you.",
      },
      {
        title: "100% free, unlimited attempts",
        desc: "No paid tier, no card, no daily limit. Every JEE Advanced and JEE Main mock on MockSetu is free forever.",
      },
    ],
    faqs: [
      {
        question: "Is the MockSetu JEE Advanced mock test really free?",
        answer:
          "Yes. Every JEE Advanced mock test on MockSetu is 100% free with unlimited attempts, as is every JEE Main mock. There is no paid tier, no card required, and no daily limit.",
      },
      {
        question: "When is JEE Advanced 2027?",
        answer:
          "Sunday, 23 May 2027, organised by IIT Delhi, with Paper 1 in the morning and Paper 2 in the afternoon, both compulsory. IIT Delhi announced the date in mid-November 2026 on jeeadv.ac.in. Registration has not been dated; in recent cycles it has opened in late April, just after the JEE Main Session 2 result.",
      },
      {
        question: "Who is eligible for JEE Advanced 2027?",
        answer:
          "Candidates in the top 2,50,000 of JEE Main 2027 Paper 1 across categories (40.5 percent open, 10 percent GEN-EWS, 27 percent OBC-NCL, 15 percent SC, 7.5 percent ST, with 5 percent of each for PwD); born on or after 1 October 2002, or 1 October 1997 for SC, ST and PwD candidates; with at most two Advanced attempts in consecutive years; whose first Class 12 appearance was in 2026 or 2027; and who have not previously been admitted to an IIT. Confirm the exact wording in the IIT Delhi brochure.",
      },
      {
        question: "Does the simulator support multiple-correct questions with partial marking?",
        answer:
          "Yes. A multiple-correct question can award full marks for every correct option, partial marks for a correct subset, and a negative mark when a wrong option is included, with the scheme set per section the way the paper instructs. Numerical-value answers are typed on an on-screen keypad and compared to the stated precision.",
      },
      {
        question: "Can I sit Paper 1 and Paper 2 on the same day on MockSetu?",
        answer:
          "Yes, and you should. Each paper is its own timed three-hour mock, so sit Paper 1 in the morning, take the brochure's break, and sit Paper 2 in the afternoon with no notes in between. The analytics then show how far the afternoon paper fell away from the morning one, which is the measurement that tells you whether your problem is knowledge or stamina.",
      },
      {
        question: "How many JEE Advanced mock tests should I take?",
        answer:
          "Ten to fourteen full two-paper days between the JEE Main Session 2 paper and 23 May, roughly two a week, plus a fortnightly Advanced-style day in February and March if you commit early. Each day needs a full review the same evening, which is why the count is lower than for JEE Main: eight reviewed papers beat twenty unreviewed ones.",
      },
      {
        question: "What is the JEE Advanced exam pattern?",
        answer:
          "Two three-hour papers on the same day, both compulsory, each covering Physics, Chemistry and Mathematics. The organising IIT sets the question count, the types and the marking, and reveals them on the paper. Recent papers have carried 180 marks each and mixed single-correct, multiple-correct with partial marks, numerical-value and matching-style questions, with marking rules that differ by type.",
      },
      {
        question: "Are JEE Advanced previous year papers available as mock tests?",
        answer:
          "Educators publish papers to MockSetu's free Engineering library, and any previous-year JEE Advanced paper they tag appears there alongside fresh mocks. Sit them whole, unseen and as full two-paper days; papers from before the 2023 syllabus revision carry a few questions on topics no longer examined, which the review should discount.",
      },
      {
        question: "How is a JEE Advanced mock different from a JEE Main mock?",
        answer:
          "A JEE Main mock is one sitting of 75 compulsory questions at plus four and minus one everywhere. A JEE Advanced mock is two sittings of fifty-odd questions each with several marking rules in the same paper — partial marks on multiple-correct questions, no penalty on some numericals — and problems that bind two or three concepts together. Sitting one as if it were the other trains the wrong instincts.",
      },
    ],
    guides: [
      {
        slug: "jee-advanced-2027-exam-date-eligibility-and-pattern",
        label: "JEE Advanced 2027: Date, Eligibility, Pattern",
        blurb: "23 May under IIT Delhi, who qualifies, the two-paper structure, and the timeline from JEE Main.",
      },
      {
        slug: "jee-advanced-2027-syllabus",
        label: "JEE Advanced 2027 Syllabus",
        blurb: "How the list differs from JEE Main's, how to compare the two official PDFs, and where the depth is.",
      },
      {
        slug: "jee-advanced-mock-test-strategy",
        label: "Mock Test Strategy",
        blurb: "How many two-paper days to sit, why both papers belong on one day, and the six-bucket review.",
      },
      {
        slug: "jee-advanced-preparation-strategy",
        label: "Preparation Strategy: Depth Over Speed",
        blurb: "Multi-concept problems, subject plans and the final push, built for the IIT paper rather than Main-style drills.",
      },
      {
        slug: "jee-main-qualifying-cutoff-for-jee-advanced",
        label: "JEE Main Cutoff for JEE Advanced",
        blurb: "The 2026 category-wise lines, the top 2,50,000 rule, and what to do when your score sits near it.",
      },
      {
        slug: "jee-main-vs-jee-advanced",
        label: "JEE Main vs JEE Advanced",
        blurb: "Pattern, difficulty, marking, eligibility and preparation — the two exams compared properly.",
      },
      {
        slug: "best-books-for-jee-main-and-advanced",
        label: "Best Books for JEE Main & Advanced",
        blurb: "The problem sets that match the Advanced paper, and the ones that only look like they do.",
      },
      {
        slug: "how-to-improve-physics-for-jee",
        label: "Improving Physics for JEE",
        blurb: "The error log and the problem types that move an Advanced Physics score.",
      },
      {
        slug: "how-to-improve-maths-for-jee",
        label: "Improving Maths for JEE",
        blurb: "Deliberate practice on problems that need two results joined, not speed drills on one.",
      },
      {
        slug: "how-to-crack-jee-without-coaching",
        label: "Cracking JEE Without Coaching",
        blurb: "Self-study that works for both exams: the mock loop, the booklist and the discipline.",
      },
      {
        slug: "josaa-counselling-process-explained",
        label: "JoSAA Counselling Explained",
        blurb: "Rounds, seat allotment, freeze and float, and the one choice list that covers IITs and NITs.",
      },
      {
        slug: "should-i-take-a-drop-year-for-jee",
        label: "Should I Take a Drop Year?",
        blurb: "The honest arithmetic of a repeat attempt at JEE Advanced, and who it works for.",
      },
    ],
    related: [
      { slug: "neet-ug", label: "NEET UG Mock Test" },
      { slug: "cat", label: "CAT Mock Test" },
    ],
  },

  "neet-ug": {
    slug: "neet-ug",
    examName: "NEET UG",
    examShort: "NEET",
    group: { slug: "medical", label: "Medical" },
    tagline: "Free NEET Mock Test 2026 — 180 Questions in 180 Minutes, Real NTA Conditions",
    metaTitle: "Free NEET UG Mock Test 2026 — Online Exam Simulator | MockSetu",
    metaDescription:
      "Free NEET UG mock test with real exam-day conditions. 180-question, 180-minute online simulator for Physics, Chemistry, Botany & Zoology. Instant scoring + deep analytics.",
    keywords:
      "NEET mock test, NEET UG mock test, free NEET mock test, NEET 2026 mock test, NEET online mock test, NEET exam simulator, NEET previous year papers, NEET PYQ mock test",
    hero: {
      badge: "NEET UG 2026 · 720 Marks · 180 Minutes",
      h1: "Free NEET UG Mock Test — Practice the Full 180-Question NTA Pattern",
      intro:
        "MockSetu's free NEET UG mock test simulator runs the complete 180-question, 180-minute paper exactly the way NTA conducts it on exam day — all 180 compulsory, one minute per question, no optional Section B to fall back on. Get Physics, Chemistry, Botany, and Zoology timed together, a CAT-style question palette to flag tough questions, instant +4/−1 scoring, and chapter-wise analytics so you know which topics actually need more rotation. Built for serious NEET aspirants targeting 650+.",
      stats: [
        { value: "180", label: "Questions" },
        { value: "180 min", label: "Duration" },
        { value: "720", label: "Max Marks" },
      ],
    },
    pattern: {
      heading: "NEET UG 2026 Exam Pattern",
      rows: [
        { label: "Conducting body", value: "National Testing Agency (NTA)" },
        { label: "Mode", value: "Offline (OMR-based, pen-and-paper)" },
        { label: "Sections", value: "Physics, Chemistry, Botany, Zoology" },
        { label: "Questions per section", value: "45, all compulsory (the optional Section B set was discontinued)" },
        { label: "Total questions", value: "180, all compulsory" },
        { label: "Marking scheme", value: "+4 correct, −1 incorrect, 0 unattempted" },
        { label: "Total marks", value: "720" },
        { label: "Duration", value: "180 minutes (3 hours)" },
        { label: "Languages", value: "13 languages including English, Hindi, Tamil, Telugu, Bengali" },
        { label: "Qualifying threshold", value: "50th percentile (General) for MBBS/BDS counselling" },
      ],
    },
    sections: [
      {
        heading: "Why NEET mock tests decide who clears 650+",
        body:
          "NEET is a marathon of stamina, accuracy, and negative-mark management — not just biology revision. The candidates who score 650+ aren't smarter; they've simply taken 30+ full-length mocks and learnt to spot the 20 questions per section that drain time without yielding marks. MockSetu's NEET simulator forces you to develop that instinct under timed conditions. Practice enough mocks and the real NEET feels like just one more attempt, not the exam your career depends on.",
      },
      {
        heading: "How to use MockSetu for your NEET preparation",
        body:
          "From November onwards, take one full-length NEET mock per week. From February, switch to two per week, and always in the 2 PM slot — the same time NEET is conducted. The single biggest mistake aspirants make is taking mocks when they 'feel ready'. You'll never feel ready. Take them anyway, every week, and let the score graph drive your revision priorities instead of your subjective feelings.",
        bullets: [
          "Always start with Biology (90 questions) — protect your highest-confidence section",
          "Split the 180-minute clock roughly 50 min Biology, 45 min Chemistry, 60 min Physics, 25 min review — Biology is recall and should run fast, Physics is where the calculation time goes",
          "After every mock, log your top 5 'silly mistake' question types — these decide your final 30 marks",
          "Don't skip Physics in revision — it's the section that separates 600 from 680",
          "Review NCERT lines linked to every wrong question, not your coaching notes",
        ],
      },
    ],
    syllabus: [
      {
        subject: "Physics",
        topics: [
          "Mechanics & Properties of Solids/Liquids",
          "Thermodynamics & Kinetic Theory",
          "Electrostatics, Current Electricity, Magnetism",
          "Electromagnetic Induction & Alternating Current",
          "Ray Optics & Wave Optics",
          "Modern Physics & Electronic Devices",
        ],
      },
      {
        subject: "Chemistry",
        topics: [
          "Physical: Chemical Bonding, Thermodynamics, Equilibrium, Electrochemistry, Solutions",
          "Organic: GOC, Hydrocarbons, Haloalkanes, Alcohols, Aldehydes/Ketones, Amines, Biomolecules, Polymers",
          "Inorganic: Periodic Table, Coordination Compounds, p/d/f-block elements, Metallurgy",
        ],
      },
      {
        subject: "Botany",
        topics: [
          "Diversity in Living World, Plant Kingdom",
          "Morphology & Anatomy of Flowering Plants",
          "Cell Biology, Cell Cycle, Biomolecules",
          "Plant Physiology (Photosynthesis, Respiration, Growth)",
          "Reproduction in Plants",
          "Genetics, Evolution, Ecology",
        ],
      },
      {
        subject: "Zoology",
        topics: [
          "Animal Kingdom & Structural Organisation",
          "Human Physiology (Digestion, Breathing, Circulation, Excretion, Locomotion, Neural, Endocrine)",
          "Human Reproduction & Reproductive Health",
          "Genetics & Heredity, Molecular Basis of Inheritance",
          "Biotechnology Principles & Applications",
          "Biology in Human Welfare",
        ],
      },
    ],
    whyMockSetu: [
      {
        title: "Real NEET timing pressure",
        desc: "180-minute live countdown, OMR-style flow, and 4-subject section switcher — built so practice transfers directly to exam day.",
      },
      {
        title: "+4 / −1 instant scoring",
        desc: "See your raw score and percentile the second you submit. No waiting for results, no manual marking.",
      },
      {
        title: "Chapter-wise weakness map",
        desc: "MockSetu pinpoints exactly which chapter you keep losing marks in — Plant Physiology vs. Human Reproduction vs. Modern Physics — so revision becomes targeted.",
      },
      {
        title: "Mobile-friendly free practice",
        desc: "Quick chapter quizzes work fully on mobile; full-length 180-minute mocks recommended on laptop or desktop.",
      },
    ],
    faqs: [
      {
        question: "Is MockSetu's NEET mock test free?",
        answer:
          "Yes. Every NEET UG mock test on MockSetu is 100% free with unlimited attempts. No paywall, no daily limits, no credit card.",
      },
      {
        question: "How many NEET mocks should I take before the exam?",
        answer:
          "Aim for at least 30 full-length NEET mock tests in the 6 months before the exam. The top 1% of NEET scorers typically attempt 40–50. Quality of review matters more than raw count past 50.",
      },
      {
        question: "Does MockSetu cover all 4 NEET subjects?",
        answer:
          "Yes — Physics, Chemistry, Botany, and Zoology are all fully covered on the current NEET pattern: 180 questions, 45 per section, every one of them compulsory. NTA removed the optional Section B set, so there is nothing left to discard.",
      },
      {
        question: "How is NEET marking different from JEE?",
        answer:
          "NEET uses +4 for every correct answer, −1 for every incorrect answer, and 0 for unattempted — same as JEE Main, which now applies the same −1 in Section B too. Both papers are fully compulsory. The difference is pace: NEET gives you 180 questions in 180 minutes, one minute each, against JEE's 75 in the same 180 minutes — so the same penalty bites far harder, because you never get the time to be sure.",
      },
      {
        question: "Can I take a NEET mock during my drop year?",
        answer:
          "Absolutely. MockSetu is widely used by NEET droppers — the unlimited free mocks help you build the volume that's hard to replicate with paid platforms.",
      },
      {
        question: "Does MockSetu have NEET previous year question papers (PYQs)?",
        answer:
          "Yes. NEET PYQs from the last 5 years are available as timed mocks, alongside full-length original mocks designed to match the latest NTA pattern.",
      },
    ],
    related: [
      { slug: "jee-main", label: "JEE Main Mock Test" },
      { slug: "gate", label: "GATE Mock Test" },
      { slug: "upsc-prelims", label: "UPSC Prelims Mock Test" },
    ],
  },

  cat: {
    slug: "cat",
    examName: "CAT",
    examShort: "CAT",
    cycle: "2027",
    // CAT 2026 (IIM Indore, 29 November 2026) is over; the dates below are its
    // result timeline plus the expected CAT 2027 calendar, from secondary
    // reports. Re-check iimcat.ac.in at each milestone and bump updatedAt.
    updatedAt: "2026-12-06",
    group: { slug: "management", label: "Management" },
    tagline: "Free CAT Mock Test 2027 — Sectional Timers, Real IIM Pattern, Deep Analytics",
    metaTitle: "Free CAT Mock Test 2027 — IIM-Pattern Online Simulator | MockSetu",
    metaDescription:
      "Free CAT mock test on the real IIM pattern: 68 questions, 204 marks, three 40-minute sections with auto-lock, on-screen calculator and percentile analytics. Unlimited attempts.",
    keywords:
      "CAT mock test, free CAT mock test, CAT 2027 mock test, CAT mock test 2027, CAT online mock test, CAT mock test series free, IIM mock test, CAT exam simulator, CAT VARC mock, CAT DILR mock, CAT QA mock, CAT sectional test, CAT 2026 result, CAT 2026 answer key, CAT 2026 score vs percentile, CAT 2027 exam date, CAT previous year papers, CAT sample paper, CAT practice test free",
    hero: {
      badge: "CAT 2027 · 3 Sections · 68 Questions · 2 Hours",
      h1: "Free CAT Mock Test — Practice the Official IIM Pattern with Sectional Timers",
      intro:
        "CAT 2026 is done: IIM Indore held it on 29 November 2026, the answer key is out and the result is expected by the first week of January 2027. Whether you are waiting for that scorecard or starting for CAT 2027, MockSetu's free CAT mock test mirrors the IIM computer-based pattern — three sections (VARC, DILR, QA) of 40 minutes each with sectional auto-lock, 68 questions for 204 marks, on-screen calculator and scratchpad, TITA scored without negatives, and percentile-based analytics that show where each point is lost: by section, by question type, by time per question.",
      stats: [
        { value: "68", label: "Questions" },
        { value: "120 min", label: "Duration" },
        { value: "204", label: "Max Marks" },
      ],
    },
    pattern: {
      heading: "CAT Exam Pattern (CAT 2026, expected to continue in 2027)",
      rows: [
        { label: "Conducting body", value: "Indian Institutes of Management, by rotation — IIM Indore conducted CAT 2026" },
        { label: "Mode", value: "Computer-Based Test (CBT), one day, three slots (8:30 AM, 12:30 PM, 4:30 PM)" },
        { label: "Sections", value: "VARC → DILR → QA, in that fixed order" },
        { label: "Section duration", value: "40 minutes each, sectional auto-lock — no switching, no choosing the order" },
        { label: "Total questions", value: "68 — VARC 24, DILR 22, QA 22" },
        { label: "Question types", value: "MCQ (4 options) and TITA (type in the answer, no options)" },
        { label: "Marking scheme", value: "+3 correct, −1 wrong MCQ, no negative for TITA, 0 unattempted" },
        { label: "Total marks", value: "204 (VARC 72, DILR 66, QA 66)" },
        { label: "Total duration", value: "2 hours (40 min × 3); 160 minutes for PwD candidates" },
        { label: "Output", value: "Scaled score and percentile, sectional and overall — no rank and no raw marks on the scorecard" },
        { label: "Registrations", value: "About 2.84 lakh for CAT 2026, as reported (2.95 lakh in 2025)" },
      ],
    },
    keyDates: {
      heading: "CAT 2026 Result Timeline and CAT 2027 Expected Dates",
      note:
        "CAT 2026 dates are from IIM Indore's notices as reported; the CAT 2027 dates are expectations from the cycle, and nothing for 2027 has been announced. Confirm every date on iimcat.ac.in.",
      rows: [
        { label: "CAT 2026 exam", value: "Sunday, 29 November 2026 — held in three slots by IIM Indore" },
        { label: "Provisional answer key and response sheets", value: "3 December 2026 — out, through the candidate login" },
        { label: "Objection window", value: "12:00 PM, 8 December to 11:55 PM, 10 December 2026 (reported fee ₹1,200 per question)" },
        { label: "Final answer key", value: "Not yet dated — expected before the result" },
        { label: "CAT 2026 result", value: "Expected by the first week of January 2027, possibly earlier (2025's came on 24 December)" },
        { label: "Scorecard validity", value: "Until 31 December 2027, as reported" },
        { label: "IIM shortlists, WAT and PI", value: "Shortlists from January 2027 on each IIM's portal; WAT and PI in February–March; offers April–May" },
        { label: "CAT 2027 notification", value: "Expected late July 2027" },
        { label: "CAT 2027 registration", value: "Expected August to mid-September 2027" },
        { label: "CAT 2027 exam", value: "Expected on a Sunday in late November 2027" },
      ],
    },
    sections: [
      {
        heading: "Why CAT mock tests are non-negotiable for IIM-level percentile",
        body:
          "CAT is fundamentally a percentile exam — your raw score doesn't matter, only your rank relative to the 2.8–3 lakh aspirants who register each year. That means the only way to genuinely prepare is to take mocks repeatedly and watch your percentile graph move. Every 99-plus percentile candidate has taken at least 25 full mocks; most have taken 40+. MockSetu's CAT simulator lets you take unlimited free full-length mocks with sectional locks, the official calculator and scratchpad, and a percentile estimate after every attempt.",
      },
      {
        heading: "How to use MockSetu for your CAT preparation",
        body:
          "For CAT 2027, start now with one sectional test a week while the concepts are being built, and a full-length mock a fortnight from June. July to September: one full mock per week, focus on building section accuracy, ignore percentile. October: switch to two mocks per week, start tracking percentile movement. November: three mocks per week in the slot you expect (8:30 AM, 12:30 PM or 4:30 PM). The week before CAT: take only 2 light mocks — rest matters more than reps. After every mock, the single most valuable hour you'll spend is reviewing the questions you skipped: were they actually un-solvable, or did you panic-skip them?",
        bullets: [
          "Always honour the 40-minute sectional lock — practising without it is worthless, because CAT never lets you return to a section",
          "Use the on-screen calculator only in DILR and QA, never in VARC",
          "Track your section-wise percentile trend, not raw score — the scorecard shows scaled scores, not marks",
          "Attempt every TITA question you can estimate — they carry no negative marking",
          "Guess on MCQs only when you have eliminated two options; at +3 / −1, blind guessing loses marks over a 68-question paper",
          "VARC is the most coachable section; if your VARC percentile is below 90, mock count is your fix",
        ],
      },
    ],
    syllabus: [
      {
        subject: "VARC (Verbal Ability & Reading Comprehension)",
        topics: [
          "Reading Comprehension (4 passages, ~16 questions)",
          "Para Jumbles (4–5 sentence reordering)",
          "Para Summary (one-line summary MCQs)",
          "Odd-One-Out / Para Completion",
          "Critical Reasoning (sparingly tested)",
        ],
      },
      {
        subject: "DILR (Data Interpretation & Logical Reasoning)",
        topics: [
          "DI: Tables, Bar/Pie charts, Caselets, Mixed graphs",
          "LR: Arrangements (linear, circular), Puzzles, Distribution, Tournaments, Set theory",
          "Games & Tournaments, Routes & Networks",
          "Selection criteria & Decision making",
        ],
      },
      {
        subject: "QA (Quantitative Aptitude)",
        topics: [
          "Arithmetic (Percentages, Profit-Loss, Ratios, Averages, TSD, Time & Work)",
          "Algebra (Equations, Functions, Logarithms, Inequalities)",
          "Number System (Divisibility, Remainders, HCF/LCM)",
          "Geometry & Mensuration (Triangles, Circles, 3D)",
          "Modern Math (P&C, Probability, Set theory)",
        ],
      },
    ],
    whyMockSetu: [
      {
        title: "Sectional auto-lock",
        desc: "When 40 minutes runs out on a section, it locks — no jumping back. Practice the constraint that defines CAT.",
      },
      {
        title: "On-screen calculator & scratchpad",
        desc: "Same calculator UI as the official IIM portal. Build the muscle memory before exam day.",
      },
      {
        title: "Percentile-based output",
        desc: "Every mock gives you a sectional + overall percentile estimate, not just a raw score. Track what actually matters.",
      },
      {
        title: "TITA questions supported",
        desc: "Both MCQ and TITA (type-in-the-answer) questions handled with the correct no-negative marking rule.",
      },
      {
        title: "100% free, unlimited attempts",
        desc: "No paid tier, no card, no daily limit. Every CAT mock on MockSetu is free forever.",
      },
    ],
    faqs: [
      {
        question: "Is MockSetu's CAT mock test free?",
        answer:
          "Yes — every CAT mock test on MockSetu is completely free with unlimited attempts. No subscription, no card.",
      },
      {
        question: "When is the CAT 2026 result?",
        answer:
          "The information bulletin says by the first week of January 2027, as reported, and coaching sites expect it between 23 and 30 December 2026; nothing specific has been announced. The CAT 2025 result came on 24 December 2025. The scorecard is downloaded through the candidate login on iimcat.ac.in, shows scaled scores and percentiles, and stays valid until 31 December 2027.",
      },
      {
        question: "Is the CAT 2026 answer key out?",
        answer:
          "Yes. IIM Indore released the provisional answer key and slot-wise response sheets on 3 December 2026, as reported. Objections can be filed from 12:00 PM on 8 December to 11:55 PM on 10 December 2026, for a reported fee of ₹1,200 per question. The final key is not yet dated.",
      },
      {
        question: "How many marks are needed for 99 percentile in CAT 2026?",
        answer:
          "Early coaching estimates, made before normalisation, cluster around 85–88 marks out of 204, with slot-wise estimates spanning roughly 79–95. Sectional 99th-percentile estimates sit around 38–42 in VARC, 26–32 in DILR and 28–38 in QA. These are estimates; the scorecard shows scaled scores, and the actual lines appear only with the result.",
      },
      {
        question: "Does a harder CAT slot lower my percentile?",
        answer:
          "No. Scores are scaled across the three slots before percentiles are computed, so a tougher slot means a lower raw mark earns the same percentile. Slot 3 of CAT 2026 was widely called the hardest; its candidates are not penalised for that.",
      },
      {
        question: "How many questions are there in CAT, and what is the marking?",
        answer:
          "68 questions for 204 marks in 120 minutes: VARC 24, DILR 22 and QA 22, each section 40 minutes with auto-lock. A correct answer earns +3, a wrong MCQ costs −1, and TITA questions carry no negative marking. This was the CAT 2025 and CAT 2026 structure and is expected to continue.",
      },
      {
        question: "When is CAT 2027?",
        answer:
          "Nothing has been announced. From the cycle pattern, expect the notification in late July 2027, registration from August to mid-September, and the exam on a Sunday in late November 2027, with the result in late December or early January. Watch iimcat.ac.in from July.",
      },
      {
        question: "Does MockSetu's CAT mock have sectional time-locks?",
        answer:
          "Yes. Each section has its own 40-minute timer that auto-locks at the end, exactly like the real IIM CAT. You cannot jump between sections.",
      },
      {
        question: "How many CAT mocks should I take?",
        answer:
          "99+ percentile candidates typically take 25–40 full-length CAT mock tests. The first 10 calibrate your baseline; the next 15 build percentile growth; the last 10 are about peaking on exam day.",
      },
      {
        question: "Does MockSetu show CAT percentile?",
        answer:
          "Yes. After each mock you get a sectional percentile estimate (VARC / DILR / QA) plus an overall percentile, benchmarked against other MockSetu users who took the same mock.",
      },
      {
        question: "Are TITA questions included in MockSetu CAT mocks?",
        answer:
          "Yes. Both MCQ and TITA (type-in-the-answer / non-MCQ) questions are included with the official scoring rule — TITA has no negative marking.",
      },
      {
        question: "Can MockSetu CAT mocks be taken on mobile?",
        answer:
          "Sectional mocks work on mobile, but we strongly recommend taking the full 2-hour CAT mock on a laptop with the on-screen calculator and scratchpad for realistic conditions.",
      },
    ],
    guides: [
      {
        slug: "cat-2026-answer-key-and-response-sheet",
        label: "CAT 2026 Answer Key & Response Sheet",
        blurb: "Download, score yourself at +3 / −1, and the 8–10 December objection window.",
      },
      {
        slug: "cat-2026-result-date-and-scorecard",
        label: "CAT 2026 Result Date & Scorecard",
        blurb: "What the bulletin says, what the scorecard shows, and the same-day checklist.",
      },
      {
        slug: "cat-2026-score-vs-percentile-and-expected-cutoff",
        label: "Score vs Percentile & Expected Cutoff",
        blurb: "Slot-wise early estimates, normalisation in plain words, and what 'cutoff' actually means.",
      },
      {
        slug: "iim-shortlist-and-wat-pi-after-cat-2026",
        label: "IIM Shortlists & WAT-PI",
        blurb: "The January-to-April timeline, composite scores, and how to use the weeks before the calls.",
      },
      {
        slug: "cat-percentile-for-iim-calls",
        label: "CAT Percentile for IIM Calls",
        blurb: "Sectional cutoffs, academic profile and old-versus-new IIM patterns.",
      },
      {
        slug: "mba-colleges-by-cat-2026-percentile-beyond-iims",
        label: "Colleges by Percentile, Beyond the IIMs",
        blurb: "Where to apply at 99, 95, 90, 85 and 80 — and which deadlines fall before the result.",
      },
      {
        slug: "cat-2027-exam-date-and-preparation-timeline",
        label: "CAT 2027: Dates & 12-Month Plan",
        blurb: "The expected 2027 calendar and a month-by-month plan from December.",
      },
      {
        slug: "cat-exam-pattern-and-syllabus",
        label: "CAT Exam Pattern & Syllabus",
        blurb: "68 questions, 204 marks, three locked sections — the structure in detail.",
      },
      {
        slug: "best-mock-test-strategy-for-cat",
        label: "CAT Mock Test Strategy",
        blurb: "How 99+ percentilers practise: count, cadence and the post-mock loop.",
      },
      {
        slug: "cat-varc-preparation-strategy",
        label: "VARC Preparation",
        blurb: "A daily reading system that moves the most coachable section.",
      },
      {
        slug: "cat-dilr-preparation-strategy",
        label: "DILR Preparation",
        blurb: "Winning the set-selection game in the section that decides calls.",
      },
      {
        slug: "cat-quant-preparation-strategy",
        label: "Quant Preparation",
        blurb: "The arithmetic-first strategy for a higher QA score.",
      },
      {
        slug: "cat-preparation-for-working-professionals",
        label: "CAT for Working Professionals",
        blurb: "A six-month system that fits a full-time job.",
      },
      {
        slug: "mba-entrance-exams-in-india",
        label: "MBA Entrance Exams Compared",
        blurb: "CAT, XAT, NMAT, CMAT and the rest — which to sit and why.",
      },
    ],
    related: [
      { slug: "jee-main", label: "JEE Main Mock Test" },
      { slug: "gate", label: "GATE Mock Test" },
      { slug: "upsc-prelims", label: "UPSC Prelims Mock Test" },
    ],
  },

  xat: {
    slug: "xat",
    examName: "XAT",
    examShort: "XAT",
    cycle: "2027",
    // Dates from the XAT 2027 schedule as reported on secondary sources;
    // the admit card date is marked tentative there. Confirm on xatonline.in
    // and bump updatedAt whenever a dated claim changes.
    updatedAt: "2026-12-06",
    group: { slug: "management", label: "Management" },
    tagline: "Free XAT Mock Test 2027 — One 170-Minute Clock, Decision Making, XLRI-Style Scoring",
    metaTitle: "Free XAT Mock Test 2027 — Decision Making & Full Paper | MockSetu",
    metaDescription:
      "Free XAT 2027 mock test on the real pattern: 95 questions, one 170-minute Part 1 clock, Decision Making, +1 / −0.25 scoring, then the 10-minute GK part. Exam on 3 January 2027.",
    keywords:
      "XAT mock test, free XAT mock test, XAT 2027 mock test, XAT mock test 2027, XAT online mock test, XAT mock test series free, XAT decision making mock test, XAT practice test, XLRI mock test, XAT exam simulator, XAT 2027, XAT 2027 exam date, XAT 2027 admit card, XAT sample paper, XAT previous year papers, XAT online test free",
    hero: {
      badge: "XAT 2027 · Sunday 3 January · 2:00–5:00 PM · 95 Questions",
      h1: "Free XAT Mock Test — Decision Making, One 170-Minute Clock, XLRI-Style Scoring",
      intro:
        "XAT 2027 is on Sunday, 3 January 2027, from 2:00 to 5:00 PM, conducted by XLRI Jamshedpur. A CAT mock is the wrong rehearsal for it: XAT runs its three scored sections — Verbal and Logical Ability, Decision Making, Quantitative Ability and Data Interpretation — on one 170-minute clock with free movement, scores +1 and −0.25, penalises questions left unattempted beyond a threshold, and then puts General Knowledge in a separate 10-minute part. MockSetu's free XAT mock test rehearses that paper on a real exam screen, with analytics by section and by time per question. No payment, no limits.",
      stats: [
        { value: "95", label: "Questions" },
        { value: "180 min", label: "Duration" },
        { value: "3 Jan", label: "Exam 2027" },
      ],
    },
    pattern: {
      heading: "XAT 2027 Exam Pattern",
      rows: [
        { label: "Conducting body", value: "XLRI Jamshedpur, on behalf of XAMI (Xavier Association of Management Institutes)" },
        { label: "Exam date and time", value: "Sunday, 3 January 2027, 2:00 PM to 5:00 PM — one session" },
        { label: "Mode", value: "Computer-Based Test (CBT)" },
        { label: "Structure", value: "Two parts: Part 1 (170 minutes) and Part 2 (10 minutes), 95 multiple-choice questions in all" },
        { label: "Part 1 sections", value: "Verbal and Logical Ability 26 · Decision Making 21 · Quantitative Ability and Data Interpretation 28 — one clock, free movement between sections" },
        { label: "Part 2", value: "General Knowledge, 20 questions in 10 minutes" },
        { label: "Marking (Part 1)", value: "+1 correct, −0.25 wrong, and −0.10 for each unattempted question beyond eight, as reported — confirm the threshold in the on-screen instructions" },
        { label: "Marking (GK)", value: "No negative marking, no unattempted penalty; not counted in the percentile, used by XLRI at the final selection stage" },
        { label: "Percentile basis", value: "Part 1 only — 75 questions, maximum 75 marks" },
        { label: "Essay", value: "Not part of the paper (removed from the test; writing may be assessed at the interview stage)" },
        { label: "Eligibility", value: "A recognised bachelor's degree of at least three years in any discipline; final-year students eligible; no age or attempt limit" },
      ],
    },
    keyDates: {
      heading: "XAT 2027 Important Dates",
      note:
        "From the XAT 2027 schedule as reported; the admit card date is marked tentative on the official schedule, and the result and selection dates are expectations from recent cycles. Confirm each one on xatonline.in.",
      rows: [
        { label: "Registration", value: "Closed on 6 December 2026 (fee ₹2,300 plus ₹200 per XLRI programme, as reported)" },
        { label: "Admit card", value: "20 December 2026 (tentative) — download through the xatonline.in login; no physical card is posted" },
        { label: "XAT 2027 exam", value: "Sunday, 3 January 2027, 2:00–5:00 PM" },
        { label: "Result", value: "Expected in the last week of January 2027 (the XAT 2026 result came on 16 January 2026)" },
        { label: "XLRI shortlist", value: "Expected late January or early February 2027" },
        { label: "GD and PI rounds", value: "February–March 2027, in recent cycles" },
        { label: "Final offers", value: "Around April 2027" },
        { label: "Scorecard validity", value: "One year from the result, as reported" },
      ],
    },
    sections: [
      {
        heading: "Why a CAT mock is the wrong rehearsal for XAT",
        body:
          "Most XAT candidates sat CAT five weeks earlier and arrive with CAT's habits: three locked sections of 40 minutes, +3 and −1, no penalty for leaving a question blank. XAT breaks every one of them. Part 1 is one 170-minute block in which you choose how long each section gets, and the candidates who treat it as three 57-minute sections lose the flexibility that is the whole point. Marks are +1 and −0.25, so a wrong answer costs a quarter of a right one rather than a third — but every question left unattempted beyond the threshold costs 0.10, so leaving half the paper blank is not free either. Decision Making, 21 of the 75 scored questions, exists in no other exam and is often XLRI's highest sectional bar. And the paper starts at 2 PM, after lunch, when a candidate who has only ever sat morning mocks is at their flattest. A mock that keeps CAT's rules rehearses the wrong exam.",
      },
      {
        heading: "How to use MockSetu for XAT preparation",
        body:
          "With four weeks from the CAT result window to 3 January, two full XAT mocks a week is the ceiling, and one well-reviewed mock beats two unreviewed ones. Sit every mock at 2:00 PM, on the meal and sleep pattern you plan for the exam day, and run the whole 180 minutes — Part 1 as one clock, then the 10-minute GK part — so the afternoon dip and the section-switching decisions are rehearsed, not met for the first time in the hall. Use the first two mocks to experiment with order (Decision Making first versus QADI first) and with how many minutes each section gets before you move on; fix the plan by the third mock. Score every mock by XAT's rules, including the unattempted penalty, and keep a two-column log: marks lost to the content and marks lost to the marking rules. The second column should be empty by the third mock.",
        bullets: [
          "Rehearse at 2:00 PM — the exam-day slot — so the post-lunch dip is already familiar",
          "Run Part 1 as one 170-minute clock and decide your section order and minutes in the first two mocks",
          "Treat Decision Making as a section to learn, not an aptitude: three caselets timed at 25 minutes, then one line per error on why the attractive option lost",
          "Count unattempted questions before submitting; beyond the threshold each blank costs 0.10, so attempt the ones you can eliminate down to two options",
          "Keep GK separate: 20 minutes a day of business and current-affairs reading, no negative marking on the day, so attempt all 20",
          "Review by section and by error type — a VALR mistake and a DM mistake need different fixes",
        ],
      },
    ],
    syllabus: [
      {
        subject: "Verbal and Logical Ability (VALR)",
        topics: [
          "Reading comprehension — abstract passages and poems have appeared in recent years",
          "Para-jumbles and para-completion",
          "Critical reasoning: assumptions, inferences, strengthen and weaken",
          "Vocabulary in context, fill-in-the-blanks, grammar, analogies",
        ],
      },
      {
        subject: "Decision Making (DM)",
        topics: [
          "Business and managerial situations with 3–5 questions per caselet",
          "Ethical dilemmas: the stakeholder, the objective and the constraint",
          "Data-and-condition based decisions and sequencing",
          "Choosing the option that meets the stated objective, not merely the ethical or convenient one",
        ],
      },
      {
        subject: "Quantitative Ability and Data Interpretation (QADI)",
        topics: [
          "Arithmetic: percentages, ratios, averages, time-speed-distance, time and work",
          "Algebra, functions and graphs, number system",
          "Geometry and mensuration, probability and permutations-combinations",
          "Data interpretation sets: tables, charts, caselets",
        ],
      },
      {
        subject: "General Knowledge (GK)",
        topics: [
          "Static GK: geography, history, science, Indian constitution and polity basics",
          "Current affairs: business and economy, awards, sports, international affairs",
          "Not counted in the percentile — used by XLRI at the final selection stage",
        ],
      },
    ],
    whyMockSetu: [
      {
        title: "One 170-minute clock, three sections",
        desc: "Part 1 runs as a single timed block with free movement between VALR, DM and QADI — the structure a CAT mock cannot rehearse.",
      },
      {
        title: "Scored the XLRI way",
        desc: "+1 for a correct answer and −0.25 for a wrong one on every Part 1 question, so your mock score means what the real one will.",
      },
      {
        title: "GK as a separate part",
        desc: "Twenty questions in their own 10-minute window with no negative marking, after Part 1 closes — exactly as the paper runs.",
      },
      {
        title: "Decision Making caselets",
        desc: "Case-based sets with several questions each, so the section that exists only in XAT gets rehearsed as a section.",
      },
      {
        title: "Analytics by section and by time",
        desc: "Accuracy, time per question and marks lost to negatives, section by section — the inputs for your section-order decision.",
      },
      {
        title: "100% free, unlimited attempts",
        desc: "No paid tier, no card, no daily limit. Every XAT and CAT mock on MockSetu is free forever.",
      },
    ],
    faqs: [
      {
        question: "Is the MockSetu XAT mock test really free?",
        answer:
          "Yes. Every XAT mock test on MockSetu is 100% free with unlimited attempts, as is every CAT mock. There is no paid tier, no card required, and no daily limit.",
      },
      {
        question: "When is XAT 2027?",
        answer:
          "Sunday, 3 January 2027, from 2:00 PM to 5:00 PM, in one session, conducted by XLRI Jamshedpur. Registration closed on 6 December 2026. The admit card is scheduled for 20 December 2026, marked tentative, and is downloaded through the login on xatonline.in — no physical card is posted.",
      },
      {
        question: "What is the XAT 2027 exam pattern?",
        answer:
          "95 multiple-choice questions in 180 minutes, in two parts. Part 1, 170 minutes: Verbal and Logical Ability (26), Decision Making (21) and Quantitative Ability and Data Interpretation (28) on one clock with free movement. Part 2, 10 minutes: General Knowledge (20). There is no essay in the paper. This is the XAT 2026 structure, which no change has been announced for in 2027, as reported.",
      },
      {
        question: "What is the negative marking in XAT?",
        answer:
          "In Part 1, −0.25 for a wrong answer and −0.10 for each unattempted question beyond eight, as reported; confirm the threshold in the instructions on the admit card and on screen. GK carries no negative marking and no unattempted penalty, and it is not counted in the percentile.",
      },
      {
        question: "Is the XAT percentile calculated on all 95 questions?",
        answer:
          "No. The percentile is computed on Part 1 only — 75 questions for a maximum of 75 marks. The GK score is reported separately and used by XLRI at the final selection stage, not for the shortlist percentile.",
      },
      {
        question: "What percentile is needed for XLRI?",
        answer:
          "Approximate recent-cycle figures: about 95–96 percentile for XLRI Business Management (about 91–92 for women) and about 93–94 for Human Resource Management, with sectional cutoffs on top — Decision Making is often the highest bar. Official cutoffs appear with the shortlists after the result; do not plan against a single number.",
      },
      {
        question: "Do the IIMs accept XAT?",
        answer:
          "No. XAT is accepted by XLRI, XIM University Bhubaneswar, IMT Ghaziabad, TAPMI, MICA, IMI, GIM, Great Lakes, FORE, BIMTECH, LIBA and over 150 other institutes, as reported, but not by the IIMs. Many institutes accept both CAT and XAT and consider the better score.",
      },
      {
        question: "How many XAT mocks should I take before 3 January?",
        answer:
          "Two a week from the second week of December, tapering to one in the final week — about six to eight in all, each sat at 2:00 PM and reviewed the same evening. Use the first two to fix your section order and time split; the rest are for execution.",
      },
      {
        question: "Does MockSetu's XAT mock apply the unattempted-question penalty?",
        answer:
          "The simulator scores +1 and −0.25 on every Part 1 question and reports your unattempted count; apply the −0.10 per question beyond the threshold from that count when you score yourself, which takes a minute and keeps you honest about blanks. The analytics show accuracy and time per question so you can see where the blanks came from.",
      },
      {
        question: "How is XAT different from CAT?",
        answer:
          "No sectional locks (one 170-minute clock for three sections), a Decision Making section CAT does not have, a GK part, a penalty for unattempted questions beyond the threshold, +1 / −0.25 scoring instead of +3 / −1, 95 questions in 180 minutes instead of 68 in 120, and an afternoon paper instead of CAT's slots. The content overlaps; the exam does not.",
      },
    ],
    guides: [
      {
        slug: "xat-2027-exam-date-admit-card-and-exam-day-guide",
        label: "XAT 2027 Admit Card & Exam Day",
        blurb: "The 20 December admit card, the 2 PM paper, what to carry and the first five minutes at the terminal.",
      },
      {
        slug: "xat-2027-exam-pattern-and-marking-scheme",
        label: "Exam Pattern & Marking Scheme",
        blurb: "95 questions, 180 minutes, the skip penalty and GK — with a worked scoring example.",
      },
      {
        slug: "xat-2027-final-four-weeks-plan",
        label: "Final Four Weeks Plan",
        blurb: "Week by week from 6 December to 3 January, with daily hour budgets.",
      },
      {
        slug: "xat-decision-making-practice-guide",
        label: "Decision Making Guide",
        blurb: "How the section is scored, how to read a caselet, and a 21-question attempt plan.",
      },
      {
        slug: "xat-mock-test-strategy",
        label: "XAT Mock Test Strategy",
        blurb: "Why a CAT mock is the wrong rehearsal, and how to use the 170-minute clock.",
      },
      {
        slug: "xat-preparation-strategy",
        label: "XAT Preparation Strategy",
        blurb: "Closing the gap between CAT preparation and what XAT actually tests.",
      },
      {
        slug: "xat-2027-result-score-vs-percentile-and-xlri-cutoff",
        label: "Result, Score vs Percentile & XLRI Cutoffs",
        blurb: "The expected result date, how the percentile is computed, and the XLRI lines.",
      },
      {
        slug: "colleges-accepting-xat-2027-score-and-cutoffs",
        label: "Colleges Accepting XAT",
        blurb: "XLRI, XIMB, IMT, TAPMI and the percentile each expects, band by band.",
      },
      {
        slug: "mba-entrance-exams-in-india",
        label: "MBA Entrance Exams Compared",
        blurb: "CAT, XAT, NMAT, CMAT and the rest — which to sit and why.",
      },
      {
        slug: "negative-marking-strategy",
        label: "Negative Marking Strategy",
        blurb: "When a guess is worth it, under any marking scheme.",
      },
    ],
    related: [
      { slug: "cat", label: "CAT Mock Test" },
      { slug: "upsc-prelims", label: "UPSC Prelims Mock Test" },
    ],
  },

  gate: {
    slug: "gate",
    examName: "GATE",
    examShort: "GATE",
    group: { slug: "engineering", label: "Engineering" },
    tagline: "Free GATE Mock Test 2026 — All 30 Papers, IIT-Pattern Simulator",
    metaTitle: "Free GATE Mock Test 2026 — Online Exam Simulator (CS, ME, EE, ECE) | MockSetu",
    metaDescription:
      "Free GATE mock test for all 30 papers including CS, ME, EE, ECE, CE, IN. Real IIT-pattern simulator with virtual calculator, MCQ + MSQ + NAT scoring, instant analytics.",
    keywords:
      "GATE mock test, free GATE mock test, GATE 2026 mock test, GATE online mock test, GATE CS mock test, GATE ME mock test, GATE EE mock test, GATE ECE mock test, GATE exam simulator",
    hero: {
      badge: "GATE 2026 · 65 Questions · 3 Hours",
      h1: "Free GATE Mock Test — IIT-Pattern Simulator for All 30 Papers",
      intro:
        "MockSetu offers free GATE mock tests across all 30 papers including Computer Science (CS), Mechanical (ME), Electrical (EE), Electronics & Communication (ECE), Civil (CE), and Instrumentation (IN). Each mock follows the official IIT pattern — 65 questions, 100 marks, 3 hours, with MCQ + MSQ + NAT question types, a virtual calculator, and instant subject-wise analytics. Built for students targeting IIT M.Tech, IIT MS Research, PSU recruitment, and central university PhDs.",
      stats: [
        { value: "65", label: "Questions" },
        { value: "3 hrs", label: "Duration" },
        { value: "100", label: "Max Marks" },
      ],
    },
    pattern: {
      heading: "GATE 2026 Exam Pattern",
      rows: [
        { label: "Conducting body", value: "IIT (rotational across IITs and IISc)" },
        { label: "Mode", value: "Computer-Based Test (CBT)" },
        { label: "Papers", value: "30 specialisations (CS, ME, EE, ECE, CE, IN, MA, PH, CH, etc.)" },
        { label: "Total questions", value: "65 (10 General Aptitude + 55 core subject)" },
        { label: "Question types", value: "MCQ (1 or 2 marks) + MSQ (multiple-select) + NAT (numerical answer)" },
        { label: "Marking scheme", value: "+1 or +2 correct; −1/3 or −2/3 for wrong MCQ; 0 for wrong MSQ/NAT" },
        { label: "Total marks", value: "100" },
        { label: "Duration", value: "3 hours" },
        { label: "Allowed tool", value: "Virtual calculator (on-screen)" },
      ],
    },
    sections: [
      {
        heading: "Why GATE mock tests separate IIT M.Tech selects from the rest",
        body:
          "GATE is the only Indian PG entrance where a 5-mark swing changes your entire admission outcome — IIT Delhi M.Tech CSE cuts off around 750+ score, while many NITs select at 500+. That razor-thin gap is closed almost entirely through mock-test discipline. Top GATE rankers report taking 20+ full-length mocks plus 40+ topic-wise mini-tests in the final 4 months. MockSetu's free GATE simulator gives you the full-length 3-hour environment plus per-subject sectional tests, so you can target weak chapters without spending money on test series.",
      },
      {
        heading: "How to use MockSetu for your GATE preparation",
        body:
          "From August: one full-length mock per fortnight, plus 2–3 subject-wise sectional tests per week. From November: weekly full-length mock plus 4 sectional tests. From January (one month before GATE): full-length mock every 5 days, all in the morning shift (9:30 AM) to align with the actual GATE slot. The biggest GATE-specific advice: master the virtual calculator. Candidates lose 5–8 marks every mock just because they reach for a physical calculator (not allowed). Get fluent on the on-screen one early.",
        bullets: [
          "Start every mock with the General Aptitude section — easy 15 marks, builds momentum",
          "Use the virtual calculator on every single calculation, no shortcuts",
          "Mark NAT questions for review and revisit — they have zero negative marking",
          "Track your accuracy on 2-mark questions specifically — they decide your rank",
          "Don't skip MSQ practice — most students lose 6+ marks by guessing them like MCQs",
        ],
      },
    ],
    syllabus: [
      {
        subject: "General Aptitude (common to all 30 papers)",
        topics: [
          "Verbal Aptitude (grammar, vocabulary, reading)",
          "Quantitative Aptitude (numerical computation, estimation)",
          "Analytical Aptitude (logic, deduction, analogy)",
          "Spatial Aptitude (visualisation, pattern recognition)",
        ],
      },
      {
        subject: "Core Subjects (varies by paper — examples)",
        topics: [
          "CS: Engineering Mathematics, DSA, Algorithms, TOC, Compilers, OS, DBMS, Networks, COA",
          "ME: Engineering Mechanics, Strength of Materials, Thermodynamics, Fluid Mechanics, Manufacturing",
          "EE: Circuits, Signals, Electrical Machines, Power Systems, Control Systems, Power Electronics",
          "ECE: Networks, Signals, Analog/Digital Electronics, Communications, Electromagnetics, Control Systems",
          "CE: Structural Engg, Geotech, Transportation, Environmental, Water Resources, Surveying",
        ],
      },
    ],
    whyMockSetu: [
      {
        title: "All 30 GATE papers supported",
        desc: "From CS to Mining to Statistics — every GATE paper has dedicated mocks built to the latest IIT syllabus.",
      },
      {
        title: "Virtual calculator built-in",
        desc: "Practice every computation on the on-screen calculator, same as the real GATE portal. Develop fluency, not panic.",
      },
      {
        title: "MCQ + MSQ + NAT all handled",
        desc: "Correct marking for each question type, including no-negative-marking on NAT and the −1/3 / −2/3 split on MCQ.",
      },
      {
        title: "Subject-wise sectional tests",
        desc: "Target specific weak chapters with timed 15-minute sectional drills, in addition to full-length 3-hour mocks.",
      },
    ],
    faqs: [
      {
        question: "Is MockSetu's GATE mock test free?",
        answer:
          "Yes — every GATE mock on MockSetu is fully free with unlimited attempts. No subscription required for any of the 30 papers.",
      },
      {
        question: "Which GATE papers does MockSetu support?",
        answer:
          "MockSetu supports all 30 GATE papers including CS, ME, EE, ECE, CE, IN, MA, PH, CH, BT, MN, AG, AR, BM, CY, ES, EY, GG, GE, MT, NM, PE, PI, ST, TF, XE, XH, XL, DA, and the latest GE (Geomatics Engineering).",
      },
      {
        question: "Does MockSetu have a virtual calculator like the real GATE?",
        answer:
          "Yes. MockSetu includes the same on-screen virtual calculator that GATE provides during the actual exam. No external calculators are allowed in GATE, so practising with the virtual one is critical.",
      },
      {
        question: "How is GATE marking different from JEE / NEET?",
        answer:
          "GATE has three question types with different marking: MCQ has −1/3 negative for 1-mark and −2/3 for 2-mark questions, while MSQ (multiple-select) and NAT (numerical answer) have ZERO negative marking. This makes GATE strategy fundamentally different from JEE/NEET.",
      },
      {
        question: "How many GATE mocks should I take?",
        answer:
          "Top GATE rankers (AIR < 100) typically take 15–25 full-length mocks plus 40+ subject-wise sectional tests in the 4–6 months before GATE.",
      },
      {
        question: "Can MockSetu help with PSU recruitment exams through GATE?",
        answer:
          "Yes — many PSUs (ONGC, IOCL, BHEL, NTPC, GAIL) recruit through GATE scores. Practising on MockSetu's GATE mocks directly prepares you for both M.Tech admissions and PSU shortlisting cutoffs.",
      },
    ],
    related: [
      { slug: "jee-main", label: "JEE Main Mock Test" },
      { slug: "neet-ug", label: "NEET UG Mock Test" },
      { slug: "upsc-prelims", label: "UPSC Prelims Mock Test" },
    ],
  },

  "upsc-prelims": {
    slug: "upsc-prelims",
    examName: "UPSC Prelims",
    examShort: "UPSC",
    group: { slug: "civil-services", label: "Civil Services" },
    tagline: "Free UPSC Prelims Mock Test 2026 — GS Paper I + CSAT Simulator",
    metaTitle: "Free UPSC Prelims Mock Test 2026 — GS + CSAT Simulator | MockSetu",
    metaDescription:
      "Free UPSC Prelims mock test simulator covering GS Paper I + CSAT Paper II. 100 + 80 questions, 2 hours each, real UPSC OMR pattern, instant scoring and category-wise analytics.",
    keywords:
      "UPSC prelims mock test, free UPSC mock test, UPSC 2026 mock test, UPSC online mock test, UPSC CSE prelims, UPSC GS mock test, CSAT mock test, IAS prelims mock test, UPSC exam simulator",
    hero: {
      badge: "UPSC CSE Prelims 2026 · GS + CSAT · 200 + 200 Marks",
      h1: "Free UPSC Prelims Mock Test — GS Paper I and CSAT Paper II Simulator",
      intro:
        "Crack UPSC Prelims with MockSetu's free 2-paper mock test simulator. Take GS Paper I (100 questions, 200 marks, 2 hours) and CSAT Paper II (80 questions, 200 marks, 2 hours) under real OMR-based conditions. Get category-wise analytics across Polity, History, Geography, Economy, Environment, and Current Affairs — so revision becomes precise instead of overwhelming. Built for serious civil services aspirants targeting IAS, IPS, IFS, and IRS.",
      stats: [
        { value: "100 + 80", label: "Questions" },
        { value: "4 hrs", label: "Total Duration" },
        { value: "200 + 200", label: "Max Marks" },
      ],
    },
    pattern: {
      heading: "UPSC CSE Prelims 2026 Exam Pattern",
      rows: [
        { label: "Conducting body", value: "Union Public Service Commission (UPSC)" },
        { label: "Mode", value: "Offline (OMR-based)" },
        { label: "Papers", value: "Paper I: General Studies; Paper II: CSAT (qualifying)" },
        { label: "Paper I — Questions", value: "100 (General Studies)" },
        { label: "Paper II — Questions", value: "80 (CSAT — Aptitude & Comprehension)" },
        { label: "Marking", value: "Paper I: +2 / −0.66; Paper II: +2.5 / −0.83" },
        { label: "Duration", value: "2 hours per paper (4 hours total)" },
        { label: "CSAT qualifying mark", value: "33% (66 / 200) — qualifying only, not added to rank" },
        { label: "Cutoff (Paper I — General)", value: "~85–95 marks (varies year on year)" },
        { label: "Languages", value: "English & Hindi" },
      ],
    },
    sections: [
      {
        heading: "Why UPSC Prelims mocks decide who makes it to Mains",
        body:
          "UPSC Prelims eliminates ~95% of aspirants in a single morning. The line between selected and rejected is often just 4–6 questions — out of 100 — and those 4–6 questions are almost never answered correctly by reading more NCERT; they're answered correctly by candidates who've taken 50+ mock tests and learned to make calibrated guesses on the 30 'half-knowledge' questions every paper has. MockSetu's UPSC simulator forces you to develop that elimination-and-guess instinct under real OMR-style timing, which is the most undertrained skill in UPSC preparation.",
      },
      {
        heading: "How to use MockSetu for your UPSC preparation",
        body:
          "From September: one full-length GS + CSAT every two weeks. From January: weekly full-length mock. From April (one month before Prelims): two mocks per week, both in the 9:30 AM slot to match the real exam shift. Always attempt Paper I first, then take a 30-minute break, then Paper II — never separate them by days during the final two months. After every mock, the most valuable hour is reviewing only the questions you got wrong AND the questions you got right by guess. Both are unstable. Both will fail you in May.",
        bullets: [
          "Attempt 85–95 questions in GS Paper I — anything less leaves marks on the table",
          "Treat CSAT as binary: clear 66/200 with margin, then forget it. Don't over-prepare CSAT.",
          "Current Affairs accounts for 25–30 of your 100 GS questions — daily revision is non-negotiable",
          "Master elimination on confusing 'two of the above' / 'which of the following' formats",
          "Track your accuracy by GS subject (Polity / Econ / Env / History / Geo / CA) to drive revision priorities",
        ],
      },
    ],
    syllabus: [
      {
        subject: "Paper I — General Studies",
        topics: [
          "Current Affairs (last 12–18 months)",
          "Indian History (Ancient, Medieval, Modern, Freedom Struggle)",
          "Indian & World Geography (Physical, Social, Economic)",
          "Indian Polity & Governance (Constitution, Panchayati Raj, Rights, Policy)",
          "Economic & Social Development (Sustainability, Demographics, Inclusion, Poverty)",
          "Environment, Ecology, Biodiversity, Climate Change",
          "General Science (Basics, Tech, Health)",
        ],
      },
      {
        subject: "Paper II — CSAT (Civil Services Aptitude Test)",
        topics: [
          "Comprehension & Critical Reasoning",
          "Logical Reasoning & Analytical Ability",
          "Decision Making & Problem Solving",
          "General Mental Ability",
          "Basic Numeracy (Class X level — numbers, ratios, percentages)",
          "Data Interpretation (charts, graphs, tables)",
        ],
      },
    ],
    whyMockSetu: [
      {
        title: "Real OMR-style flow",
        desc: "Question-by-question MCQ flow with mark-for-review and elimination practice — exactly how UPSC OMR sheets are filled.",
      },
      {
        title: "Both papers simulated",
        desc: "Take GS Paper I and CSAT Paper II as a single session with realistic timing — the way UPSC actually conducts Prelims.",
      },
      {
        title: "Category-wise analytics",
        desc: "See your accuracy split across Polity, History, Geography, Economy, Environment, Current Affairs — drive revision precisely.",
      },
      {
        title: "Cutoff predictor",
        desc: "Every mock estimates your likely cutoff position based on the score distribution of other UPSC aspirants on the platform.",
      },
    ],
    faqs: [
      {
        question: "Is MockSetu's UPSC Prelims mock test free?",
        answer:
          "Yes. Every UPSC CSE Prelims mock test on MockSetu is 100% free with unlimited attempts. Both GS Paper I and CSAT Paper II are fully available.",
      },
      {
        question: "Does MockSetu cover both UPSC Prelims papers?",
        answer:
          "Yes. MockSetu offers full-length GS Paper I (100 questions, 200 marks, 2 hours) and CSAT Paper II (80 questions, 200 marks, 2 hours) — both with the official UPSC marking scheme (+2 / −0.66 for GS, +2.5 / −0.83 for CSAT).",
      },
      {
        question: "How many UPSC mocks should I take before Prelims?",
        answer:
          "Most UPSC selects report taking 30–50 full-length GS mocks plus 10–15 CSAT mocks in the 6 months before Prelims. The quality of post-mock review matters more than mock count beyond 50.",
      },
      {
        question: "Does MockSetu cover Current Affairs for UPSC?",
        answer:
          "Yes — every mock test includes a fresh set of Current Affairs questions from the last 12–18 months, in line with what UPSC actually asks.",
      },
      {
        question: "Is the MockSetu CSAT mock helpful even if I'm strong in CSAT?",
        answer:
          "Yes — CSAT cutoff is 33% (66/200), but it must be cleared. Even strong candidates should take 5–8 CSAT mocks to ensure they don't get blindsided on exam day. CSAT failures cost candidates the entire attempt.",
      },
      {
        question: "Can MockSetu help with state PCS exams too?",
        answer:
          "Yes — many state PCS exams (UPPSC, BPSC, MPPSC, RPSC) follow patterns very similar to UPSC Prelims. The same mocks transfer well, with minor adjustments for state-specific syllabus.",
      },
    ],
    related: [
      { slug: "jee-main", label: "JEE Main Mock Test" },
      { slug: "neet-ug", label: "NEET UG Mock Test" },
      { slug: "cat", label: "CAT Mock Test" },
    ],
  },
};

export const EXAM_SLUGS = Object.keys(EXAM_LANDING_PAGES);

/**
 * The other landing pages in an exam group, in EXAM_LANDING_PAGES order: GATE
 * for JEE Main, and the other way round. `exceptSlug` leaves out the page
 * asking. Empty when the group has no other page, and landingCrossLinks does
 * not branch on that: it puts these first and the page's hand-picked
 * `related` list after them either way, so with no siblings `related` leads.
 */
export const landingPagesInGroup = (groupSlug: string, exceptSlug?: string): ExamLanding[] =>
  Object.values(EXAM_LANDING_PAGES).filter(
    (exam) => exam.group.slug === groupSlug && exam.slug !== exceptSlug
  );

/** One card in a landing page's cross-link grid. */
export type ExamCrossLink = { slug: string; label: string };

/**
 * What a landing page cross-links to, in order: the other pages of its group
 * first (a JEE Main aspirant's next page is GATE, not CAT), then its
 * hand-picked `related` pages that are not already listed. The hand-picked
 * links stay because they are inbound links for the other pages: with
 * siblings replacing them outright, NEET UG, CAT and UPSC Prelims each lost
 * static inbound links from the pages that used to name them. The page (and
 * its prerendered twin) adds the one card out to the whole group in the
 * library after these.
 */
export const landingCrossLinks = (exam: ExamLanding): ExamCrossLink[] => {
  const cards: ExamCrossLink[] = landingPagesInGroup(exam.group.slug, exam.slug).map((sibling) => ({
    slug: sibling.slug,
    label: `${sibling.examName} Mock Test`,
  }));
  for (const r of exam.related) {
    if (r.slug !== exam.slug && !cards.some((c) => c.slug === r.slug)) cards.push({ slug: r.slug, label: r.label });
  }
  return cards;
};
