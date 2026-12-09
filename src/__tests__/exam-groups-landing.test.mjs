/**
 * THE LANDING PAGES KNOW THEIR EXAM GROUP
 *
 * Run with: node src/__tests__/exam-groups-landing.test.mjs
 *
 * The five /mock-test/* pages and /ssc-mts now link one level up the exam
 * hierarchy: the breadcrumb, the library CTA and the cross-links all point at
 * /marketplace?group=<slug>. Such a link is only as good as the slug in it.
 * The library finds a group BY SLUG, so a slug that drifts from the database
 * opens an unfiltered library, with no error anywhere to say so.
 *
 * Pinned:
 *
 *   DATA       every landing page names a group; its slug is exactly
 *              slugifyGroup(label), the JavaScript mirror of the SQL
 *              exam_group_slug; its label is a group the migration seeds; the
 *              seed's own rules file that exam under the same group (so
 *              "Browse Engineering Mocks" really holds JEE Main papers); and
 *              the link round-trips through the library's own URL parser.
 *   SIBLINGS   landingPagesInGroup lists the rest of a group, in page order,
 *              never the page asking.
 *   PRERENDER  the data module still compiles the way scripts/prerender.mjs
 *              compiles it (the options are read out of the script, not
 *              assumed), and the script still reads EXAM_LANDING_PAGES, hands
 *              each page landingCrossLinks(exam) (its group siblings, then its
 *              `related` pages), and writes the very
 *              buildExamLandingJsonLd(exam) the page mounts.
 *   PAGES      ExamLandingPage.tsx and SscMtsLanding.tsx link to
 *              /marketplace?group= through one slug constant each and keep
 *              their old links; the exam pages pass the shared JSON-LD through
 *              untouched, and SSC MTS's own BreadcrumbList gains the group.
 *   AGREEMENT  rendered, the React page and prerender's static twin of it show
 *              the same breadcrumb, CTAs, cross-link heading and cards in the
 *              same order, every heading the twin carries comes in the page's
 *              order, and the page's BreadcrumbList names the same levels
 *              with the same links. The twin is what a crawler reads; nothing
 *              else in the suite would notice it drifting from the page.
 *   UNKNOWN    a slug that names no landing page — Object.prototype's own
 *              names included — renders the redirect, not a crash.
 *
 * Sections 1–3 and 5 compile the real modules with esbuild and are skipped
 * (still exit 0) when esbuild cannot be loaded; section 4 is plain source text.
 */

import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "../..");
const require = createRequire(resolve(ROOT, "package.json"));

let passed = 0;
let failed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}`);
    console.log(`     → ${e.message}`);
    failed++;
    failures.push({ name, error: e.message });
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message || "Assertion failed");
}

function assertEqual(actual, expected, message) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${message || "Mismatch"}: expected ${b}, got ${a}`);
}

// CRLF on a Windows checkout; every pattern below is written for LF.
const read = (path) => readFileSync(resolve(ROOT, path), "utf-8").replace(/\r\n/g, "\n");

const DATA_FILE = "src/data/examLandingPages.ts";
const GROUPS_FILE = "src/lib/examGroups.ts";
const STRUCTURED_FILE = "src/lib/seo/structuredData.ts";
const MIGRATION = read("supabase/migrations/20261202000000_exam_groups.sql");
const EXAM_PAGE = read("src/pages/ExamLandingPage.tsx");
const SSC_PAGE = read("src/pages/SscMtsLanding.tsx");
const PRERENDER = read("scripts/prerender.mjs");

/** The text between `start` and the next `end` in the migration, or "". */
const seedBlock = (start, end) => {
  const from = MIGRATION.indexOf(start);
  const to = from === -1 ? -1 : MIGRATION.indexOf(end, from);
  return to === -1 ? "" : MIGRATION.slice(from, to);
};

/** ('Engineering', 10), … — the ordinary groups the migration seeds. */
const SEEDED_GROUPS = [
  ...seedBlock("FOR v_group IN", "AS g(name, sort_order)").matchAll(/\('([^']+)',\s*(\d+)\)/g),
].map((m) => ({ name: m[1], sort_order: Number(m[2]) }));
const SEEDED_NAMES = SEEDED_GROUPS.map((g) => g.name);

/** ('jee', 'Engineering'), … — the keyword rules it seeds, group named not id'd. */
const SEEDED_RULES = [
  ...seedBlock("FOR v_rule IN", "AS r(keyword, group_name)").matchAll(/\('([^']+)',\s*'([^']+)'\)/g),
].map((m, i) => ({ id: `seed-${i}`, keyword: m[1], group_id: m[2] }));

/** SscMtsLanding's EXAM_GROUP, read from source (the page cannot be imported in Node). */
const sscGroupMatch = /const EXAM_GROUP = \{ slug: "([^"]+)", label: "([^"]+)" \} as const;/.exec(SSC_PAGE);
const SSC_GROUP = sscGroupMatch ? { slug: sscGroupMatch[1], label: sscGroupMatch[2] } : null;
/** …and its EXAM_CATEGORY: the real category its papers carry, so the very name the trigger files. */
const SSC_CATEGORY = /const EXAM_CATEGORY = "([^"]+)";/.exec(SSC_PAGE)?.[1] ?? null;

console.log("\nTHE LANDING PAGES KNOW THEIR EXAM GROUP\n");

let esbuild = null;
try {
  esbuild = require("esbuild");
} catch (e) {
  console.log(`  ⏭  ${e?.message?.split("\n")[0] ?? e} — skipping sections 1–3 (needs esbuild)`);
}

/**
 * Compile a module with the options scripts/prerender.mjs's importTsModule
 * uses (bundle, esm, node, the "@" alias) and import the result, so loading
 * here is the proof that the prerender build can still load it.
 */
async function importLikePrerender(relPath) {
  const result = await esbuild.build({
    entryPoints: [resolve(ROOT, relPath)],
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    target: "node18",
    logLevel: "silent",
    alias: { "@": resolve(ROOT, "src") },
  });
  const code = result.outputFiles[0].text;
  return import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
}

let data = null;
let groups = null;

if (esbuild) {
  console.log("1. the modules, compiled the way prerender compiles them");

  await test("examLandingPages.ts and examGroups.ts load through prerender's esbuild options", async () => {
    data = await importLikePrerender(DATA_FILE);
    groups = await importLikePrerender(GROUPS_FILE);
    assert(data.EXAM_LANDING_PAGES && typeof data.EXAM_LANDING_PAGES === "object", "EXAM_LANDING_PAGES is not exported");
    assert(typeof data.landingPagesInGroup === "function", "landingPagesInGroup is not exported");
    assert(typeof groups.slugifyGroup === "function", "slugifyGroup is not exported");
  });
}

if (data && groups) {
  const pages = Object.values(data.EXAM_LANDING_PAGES);
  // The group list the library would hold once the migration is pasted.
  const seededGroupRows = SEEDED_GROUPS.map((g, i) => ({
    id: `g${i}`,
    name: g.name,
    slug: groups.slugifyGroup(g.name),
    sort_order: g.sort_order,
    is_system: false,
  }));

  console.log("\n2. each page's group is a real one");

  await test("the migration's seed parses into groups and rules", () => {
    assert(SEEDED_GROUPS.length >= 10, `parsed ${SEEDED_GROUPS.length} seeded groups — did the VALUES list change shape?`);
    assert(SEEDED_NAMES.includes("Engineering") && SEEDED_NAMES.includes("SSC"), `seeded groups: ${SEEDED_NAMES.join(", ")}`);
    assert(!SEEDED_NAMES.includes(groups.OTHERS_GROUP_NAME), "Others is the system group, ensured apart from this list");
    assert(SEEDED_RULES.length > 50, `parsed ${SEEDED_RULES.length} seeded rules`);
  });

  await test("every landing page names a group", () => {
    for (const exam of pages) {
      assert(exam.group && typeof exam.group === "object", `${exam.slug} has no group`);
      assert(typeof exam.group.slug === "string" && exam.group.slug !== "", `${exam.slug}: group.slug is empty`);
      assert(typeof exam.group.label === "string" && exam.group.label.trim() !== "", `${exam.slug}: group.label is empty`);
    }
  });

  await test("each slug is exactly the slug the database derives from the label", () => {
    for (const exam of pages) {
      const derived = groups.slugifyGroup(exam.group.label);
      assert(
        exam.group.slug === derived,
        `${exam.slug}: slug "${exam.group.slug}", but exam_group_slug("${exam.group.label}") is "${derived}" — the library would not find the group`
      );
    }
  });

  await test("each label is a group the migration seeds, spelled as seeded", () => {
    for (const exam of pages) {
      assert(
        SEEDED_NAMES.includes(exam.group.label),
        `${exam.slug}: "${exam.group.label}" is not a seeded group (${SEEDED_NAMES.join(", ")})`
      );
    }
  });

  await test("no landing page sits under Others", () => {
    for (const exam of pages) {
      assert(!groups.isOthersGroup({ name: exam.group.label, is_system: false }), `${exam.slug} is filed under Others`);
    }
  });

  await test("the seven pages are filed where the plan put them", () => {
    const expected = {
      "jee-main": { slug: "engineering", label: "Engineering" },
      "jee-advanced": { slug: "engineering", label: "Engineering" },
      gate: { slug: "engineering", label: "Engineering" },
      "neet-ug": { slug: "medical", label: "Medical" },
      cat: { slug: "management", label: "Management" },
      xat: { slug: "management", label: "Management" },
      "upsc-prelims": { slug: "civil-services", label: "Civil Services" },
    };
    for (const [slug, group] of Object.entries(expected)) {
      assertEqual(data.EXAM_LANDING_PAGES[slug]?.group, group, slug);
    }
  });

  await test("SSC MTS's EXAM_GROUP is a seeded group, slugged the way the database slugs it", () => {
    assert(SSC_GROUP, 'SscMtsLanding.tsx has no `const EXAM_GROUP = { slug: "…", label: "…" } as const;`');
    assertEqual(SSC_GROUP, { slug: "ssc", label: "SSC" }, "EXAM_GROUP");
    assertEqual(SSC_GROUP.slug, groups.slugifyGroup(SSC_GROUP.label), "EXAM_GROUP.slug");
    assert(SEEDED_NAMES.includes(SSC_GROUP.label), `"${SSC_GROUP.label}" is not a seeded group`);
  });

  await test("the seed's own rules file each exam under its page's group", () => {
    // "Browse Engineering Mocks" holds JEE Main papers only if a category named
    // like the exam lands in Engineering, so run the names through the matcher
    // the trigger mirrors: both of each page's names, and SSC MTS's real
    // EXAM_CATEGORY. Every longest match must agree, not just the one
    // matchGroupRule picks: SQL and JavaScript both break a tie on the
    // keyword's bytes today, and a filing that holds only because of the
    // tie-break would move the day either side's ordering changed.
    const norm = groups.normalizeRuleKeyword;
    const named = pages.flatMap((e) => [
      { name: e.examName, group: e.group.label },
      { name: e.examShort, group: e.group.label },
    ]);
    if (SSC_GROUP) {
      assert(SSC_CATEGORY, 'SscMtsLanding.tsx has no `const EXAM_CATEGORY = "…";`');
      named.push({ name: SSC_CATEGORY, group: SSC_GROUP.label });
    }
    for (const { name, group } of named) {
      const best = groups.matchGroupRule(name, SEEDED_RULES);
      assert(best, `no seeded rule matches "${name}" — its category would be auto-filed under Others`);
      assert(best.group_id === group, `"${name}" is filed under ${best.group_id} by "${best.keyword}", but its page says ${group}`);
      const hay = ` ${groups.groupNorm(name)} `;
      const hits = SEEDED_RULES.filter((r) => hay.includes(` ${norm(r.keyword)} `));
      const longest = Math.max(...hits.map((r) => norm(r.keyword).length));
      const tied = hits.filter((r) => norm(r.keyword).length === longest);
      assert(tied.every((r) => r.group_id === group), `"${name}" ties across groups: ${JSON.stringify(tied)}`);
    }
  });

  await test("each page's ?group= link round-trips through the library's parser onto its group", () => {
    assertEqual(groups.GROUP_PARAM, "group", "the pages write ?group=, so GROUP_PARAM must still be 'group'");
    const linked = [...pages.map((e) => e.group)];
    if (SSC_GROUP) linked.push(SSC_GROUP);
    for (const { slug, label } of linked) {
      const parsed = groups.parseGroupParam(new URLSearchParams(`group=${encodeURIComponent(slug)}`));
      assertEqual(groups.canonicalizeGroupSlugs(parsed, seededGroupRows), [slug], `${label}: canonical slugs`);
      assertEqual(groups.findGroupBySlug(slug, seededGroupRows)?.name, label, `${slug} resolves to`);
    }
  });

  console.log("\n3. siblings");

  const slugsOf = (list) => list.map((e) => e.slug);

  await test("landingPagesInGroup('engineering', 'jee-main') is JEE Advanced then GATE", () => {
    assertEqual(slugsOf(data.landingPagesInGroup("engineering", "jee-main")), ["jee-advanced", "gate"]);
  });

  await test("and from GATE it is JEE Main then JEE Advanced", () => {
    assertEqual(slugsOf(data.landingPagesInGroup("engineering", "gate")), ["jee-main", "jee-advanced"]);
  });

  await test("without exceptSlug it is the whole group, in page order", () => {
    assertEqual(slugsOf(data.landingPagesInGroup("engineering")), ["jee-main", "jee-advanced", "gate"]);
  });

  await test("Management is CAT then XAT, in page order", () => {
    assertEqual(slugsOf(data.landingPagesInGroup("management", "cat")), ["xat"]);
    assertEqual(slugsOf(data.landingPagesInGroup("management", "xat")), ["cat"]);
    assertEqual(slugsOf(data.landingPagesInGroup("management")), ["cat", "xat"]);
  });

  await test("a group with one landing page has no siblings, so its cards are its `related` list", () => {
    for (const slug of ["neet-ug", "upsc-prelims"]) {
      const exam = data.EXAM_LANDING_PAGES[slug];
      assertEqual(slugsOf(data.landingPagesInGroup(exam.group.slug, exam.slug)), [], slug);
      assert(exam.related.length > 0, `${slug} would have no cross-links at all`);
    }
  });

  await test("a page never lists itself or another group's page; an unknown group lists nothing", () => {
    for (const exam of pages) {
      const siblings = data.landingPagesInGroup(exam.group.slug, exam.slug);
      assert(!siblings.some((e) => e.slug === exam.slug), `${exam.slug} lists itself`);
      assert(siblings.every((e) => e.group.slug === exam.group.slug), `${exam.slug} lists a page from another group`);
    }
    assertEqual(data.landingPagesInGroup("law"), [], "law");
  });

  await test("every `related` link names a real landing page", () => {
    for (const exam of pages) {
      for (const r of exam.related) {
        assert(data.EXAM_LANDING_PAGES[r.slug], `${exam.slug} links to /mock-test/${r.slug}, which does not exist`);
      }
    }
  });
}

console.log("\n4. the pages (source text)");

/** Indices of `needles` in `haystack`; throws unless all present and in order. */
function assertInOrder(haystack, needles, what) {
  const at = needles.map((n) => haystack.indexOf(n));
  const missing = needles.filter((_, i) => at[i] === -1);
  assert(missing.length === 0, `${what} is missing ${JSON.stringify(missing)}`);
  assert(at.every((v, i) => i === 0 || v > at[i - 1]), `${what} is out of order: ${JSON.stringify(needles)}`);
}

await test("prerender still reads EXAM_LANDING_PAGES from the data module", () => {
  assert(
    /const \{[^}]*\bEXAM_LANDING_PAGES\b[^}]*\} = await importTsModule\(\s*path\.join\(ROOT, "src", "data", "examLandingPages\.ts"\)/.test(PRERENDER),
    "scripts/prerender.mjs no longer imports EXAM_LANDING_PAGES from src/data/examLandingPages.ts"
  );
});

await test("prerender hands each landing page its cross-links, the way the React page computes them", () => {
  // renderExamLandingBody defaults `crossLinks` to [], so a call that dropped
  // the argument would still build: every static page would quietly show only
  // the "All <group> exams" card while the mounted page shows GATE, NEET UG
  // and CAT above it.
  assert(
    /const \{[^}]*\blandingCrossLinks\b[^}]*\} = await importTsModule\(\s*path\.join\(ROOT, "src", "data", "examLandingPages\.ts"\)/.test(PRERENDER),
    "scripts/prerender.mjs no longer imports landingCrossLinks from the data module"
  );
  assert(
    PRERENDER.includes("body: renderExamLandingBody(exam, landingCrossLinks(exam)),"),
    "the landing route no longer passes landingCrossLinks(exam) to renderExamLandingBody"
  );
});

await test("prerender writes the JSON-LD the page mounts into each landing's static head", () => {
  // The page hands <SEO> buildExamLandingJsonLd(exam) (pinned below), and the
  // static head is only its twin while prerender writes that same call: any
  // other source puts a BreadcrumbList in front of crawlers that the mounted
  // page then swaps for a different one.
  const start = PRERENDER.indexOf("for (const exam of Object.values(EXAM_LANDING_PAGES))");
  const route = start === -1 ? "" : PRERENDER.slice(start, PRERENDER.indexOf("});", start));
  assert(route.includes("path: `/mock-test/${exam.slug}`,"), "the landing route loop is gone or changed shape");
  assert(
    route.includes("jsonLd: seo.buildExamLandingJsonLd(exam),"),
    "the landing route no longer writes seo.buildExamLandingJsonLd(exam) into the static head"
  );
  assert(
    /const seo = await importTsModule\(\s*path\.join\(ROOT, "src", "lib", "seo", "structuredData\.ts"\)/.test(PRERENDER),
    "`seo` is no longer src/lib/seo/structuredData.ts, the module the page imports"
  );
});

await test("this file compiles modules with exactly the esbuild options prerender's importTsModule uses", () => {
  // importLikePrerender above is a copy of those options; this keeps it one.
  const fn = PRERENDER.slice(PRERENDER.indexOf("async function importTsModule("));
  const opts = /esbuild\.build\(\{([\s\S]*?)\n\s*\}\);/.exec(fn)?.[1];
  assert(PRERENDER.includes("async function importTsModule(") && opts, "importTsModule no longer calls esbuild.build({ … })");
  assertEqual(
    [...opts.matchAll(/^\s*([A-Za-z]+):/gm)].map((m) => m[1]),
    ["entryPoints", "bundle", "write", "format", "platform", "target", "logLevel", "alias"],
    "importTsModule's esbuild options (mirror any change in importLikePrerender)"
  );
  for (const option of ["bundle: true", 'format: "esm"', 'platform: "node"', 'target: "node18"', 'alias: { "@": path.join(ROOT, "src") }']) {
    assert(opts.includes(option), `importTsModule no longer passes ${option} (mirror the change in importLikePrerender)`);
  }
});

await test("ExamLandingPage links to /marketplace?group= through one helper, never a hand-typed slug", () => {
  assert(EXAM_PAGE.includes("/marketplace?group="), "no /marketplace?group= link at all");
  assert(
    EXAM_PAGE.includes("const groupLibraryLink = (slug: string) => `/marketplace?group=${encodeURIComponent(slug)}`;"),
    "groupLibraryLink is gone or changed shape"
  );
  assertEqual((EXAM_PAGE.match(/\/marketplace\?group=\$\{/g) || []).length, 1, "?group= URL builders");
  assert(!/[?&]group=[a-z]/.test(EXAM_PAGE), "a ?group= slug is hard-coded instead of read from the page's data");
  assert(EXAM_PAGE.includes("const groupLink = groupLibraryLink(exam.group.slug);"), "the group link is not built from the data's slug");
});

await test("ExamLandingPage breadcrumb: Home / Mock Tests / <group> / <exam>", () => {
  const start = EXAM_PAGE.indexOf('aria-label="Breadcrumb"');
  const nav = EXAM_PAGE.slice(start, EXAM_PAGE.indexOf("</nav>", start));
  assertInOrder(nav, ['to="/"', 'to="/marketplace"', "to={groupLink}", "{exam.examName}"], "the breadcrumb");
  assert(nav.includes("to={groupLink} className=\"hover:text-white/80 transition-colors\">{exam.group.label}</Link>"), "the group level does not show the group's label");
  assert(/flex-wrap/.test(nav), "four levels on a centred row must be allowed to wrap on a narrow phone");
  assertEqual((nav.match(/<span aria-hidden="true">\/<\/span>/g) || []).length, 3, "separators hidden from screen readers");
  assert(!nav.includes("<span>/</span>"), "a separator a screen reader would read out as \"slash\"");
});

await test("ExamLandingPage hero: sign-up first, then Browse <group> Mocks into the group's library", () => {
  const ctas = EXAM_PAGE.slice(EXAM_PAGE.indexOf("{/* CTAs */}"), EXAM_PAGE.indexOf("{/* Stats */}"));
  assertInOrder(ctas, ['to="/student-auth"', "to={groupLink}", "Browse {exam.group.label} Mocks"], "the hero CTA row");
  assert(!EXAM_PAGE.includes("Browse All Mocks"), "the old unfiltered CTA label is still there");
});

await test("ExamLandingPage cross-links: the group's other pages first, then `related`, the whole group last", () => {
  assert(EXAM_PAGE.includes("const crossLinks = landingCrossLinks(exam);"), "the cards are not landingCrossLinks(exam) — the one rule the twin shares");
  const start = EXAM_PAGE.indexOf("── Related exams cross-link");
  const section = EXAM_PAGE.slice(start, EXAM_PAGE.indexOf("── Final CTA ──", start));
  assert(start !== -1 && section.length > 0, "the cross-link section is gone");
  assert(section.includes("More Free Mock Tests"), "the heading changed: the grid mixes the group's pages with hand-picked ones, so it stays generic");
  assertInOrder(section, ["crossLinks.map(", "to={groupLink}", "All {exam.group.label} exams"], "the cross-link grid");
});

await test("landingCrossLinks: siblings first, then every `related` page not already listed — no inbound link is lost", () => {
  for (const exam of Object.values(data.EXAM_LANDING_PAGES)) {
    const cards = data.landingCrossLinks(exam);
    const siblings = data.landingPagesInGroup(exam.group.slug, exam.slug).map((s) => s.slug);
    assertEqual(cards.slice(0, siblings.length).map((c) => c.slug), siblings, `${exam.slug}: siblings lead`);
    for (const r of exam.related) assert(cards.some((c) => c.slug === r.slug), `${exam.slug}: lost its link to ${r.slug}`);
    assert(!cards.some((c) => c.slug === exam.slug), `${exam.slug} links to itself`);
    assertEqual(new Set(cards.map((c) => c.slug)).size, cards.length, `${exam.slug}: a page listed twice`);
  }
  // The concrete case the rule exists for: JEE Main leads with JEE Advanced
  // and GATE (its group) and still names NEET UG and CAT, which used to be
  // dropped.
  assertEqual(data.landingCrossLinks(data.EXAM_LANDING_PAGES["jee-main"]).map((c) => c.slug), ["jee-advanced", "gate", "neet-ug", "cat"], "jee-main");
});

await test("ExamLandingPage passes the shared JSON-LD through untouched", () => {
  // buildExamLandingJsonLd is also what prerender writes into the static HTML;
  // a page-side edit would make the two copies disagree.
  assert(EXAM_PAGE.includes("jsonLd={buildExamLandingJsonLd(exam)}"), "the page no longer passes buildExamLandingJsonLd(exam) straight through");
});

await test("SscMtsLanding links to /marketplace?group= through GROUP_LINK, never a hand-typed slug", () => {
  assert(SSC_PAGE.includes("/marketplace?group="), "no /marketplace?group= link at all");
  assert(
    SSC_PAGE.includes("const GROUP_LINK = `/marketplace?group=${encodeURIComponent(EXAM_GROUP.slug)}`;"),
    "GROUP_LINK is not built from EXAM_GROUP.slug"
  );
  assertEqual((SSC_PAGE.match(/\/marketplace\?group=\$\{/g) || []).length, 1, "?group= URL builders");
  assert(!/[?&]group=[a-z]/.test(SSC_PAGE), "a ?group= slug is hard-coded instead of read from EXAM_GROUP");
  assertInOrder(SSC_PAGE, ['const EXAM_CATEGORY = "SSC MTS";', "const EXAM_GROUP = {", "const GROUP_LINK ="], "the EDIT ME FIRST constants");
});

await test("SscMtsLanding breadcrumb: Home / Mock Tests / SSC / SSC MTS", () => {
  const start = SSC_PAGE.indexOf('<nav aria-label="Breadcrumb"');
  const nav = SSC_PAGE.slice(start, SSC_PAGE.indexOf("</nav>", start));
  assertInOrder(nav, ['to="/"', 'to="/marketplace"', "to={GROUP_LINK}", ">SSC MTS</span>"], "the breadcrumb");
  assert(nav.includes("{EXAM_GROUP.label}</Link>"), "the group level does not show the group's label");
  // About 237px of crumbs against the 216px a 320px phone leaves the
  // container: without wrap the row fits by folding words inside the crumbs.
  assert(/\bflex-wrap\b/.test(nav.slice(0, nav.indexOf(">"))), "four levels must be allowed to wrap on a 320px phone");
  assertEqual((nav.match(/<span aria-hidden="true">\/<\/span>/g) || []).length, 3, "separators hidden from screen readers");
});

await test("SscMtsLanding BreadcrumbList JSON-LD carries the group as level 3 of 4", () => {
  const start = SSC_PAGE.indexOf('"@type": "BreadcrumbList"');
  const crumbs = SSC_PAGE.slice(start, SSC_PAGE.indexOf("],", start));
  assert(start !== -1, "the BreadcrumbList is gone");
  assertEqual([...crumbs.matchAll(/position: (\d+)/g)].map((m) => Number(m[1])), [1, 2, 3, 4], "BreadcrumbList positions");
  assert(
    crumbs.includes('position: 3, name: EXAM_GROUP.label, item: `https://mocksetu.in${GROUP_LINK}`'),
    "level 3 is not the group, linked to its library"
  );
  assertInOrder(crumbs, ["position: 3,", "position: 4,", 'item: "https://mocksetu.in/ssc-mts"'], "the last two levels");
});

await test("SscMtsLanding: 'More SSC exams →' sits under the final CTA's button", () => {
  const start = SSC_PAGE.indexOf("══ Final CTA ══");
  const finalCta = SSC_PAGE.slice(start, SSC_PAGE.indexOf("<EducatorStrip", start));
  assertInOrder(finalCta, ["<TakeExamButton", "to={GROUP_LINK}", "More {EXAM_GROUP.label} exams →"], "the final CTA");
});

await test("SscMtsLanding keeps its old links: the ?category= library behind every exam CTA", () => {
  assert(
    SSC_PAGE.includes("const MARKETPLACE_LINK = `/marketplace?category=${encodeURIComponent(EXAM_CATEGORY)}`;"),
    "the ?category= link changed; old links must keep working"
  );
  const button = SSC_PAGE.slice(SSC_PAGE.indexOf("const TakeExamButton"), SSC_PAGE.indexOf("const SscMtsLanding"));
  assert(button.includes("to={MARKETPLACE_LINK}"), "the page's main CTA no longer opens SSC MTS papers");
  assert(SSC_PAGE.includes("or browse every SSC MTS mock →"), "the gold CTA's category link is gone");
});

console.log("\n5. the React page, prerender's twin and the JSON-LD agree (rendered)");

/**
 * ExamLandingPage bundled for Node and rendered to a string inside a router at
 * /mock-test/<slug>. Navbar is stubbed out because it reaches for Supabase;
 * Footer and EducatorStrip because nothing checked here is theirs; SEO to print
 * the JSON-LD it is handed, so what is checked is exactly what the page passes.
 * One bundle holds React, the router and the page, so there is one copy of React.
 */
async function importExamLandingPage() {
  const stubs = {
    "@/components/Navbar": "export default () => null;",
    "@/components/Footer": "export default () => null;",
    "@/components/creators/EducatorStrip": "export default () => null;",
    "@/components/SEO": `import React from "react";
      export default ({ jsonLd }) => React.createElement("script", {
        type: "application/ld+json",
        dangerouslySetInnerHTML: { __html: JSON.stringify(jsonLd ?? null).replace(/</g, "\\\\u003c") },
      });`,
  };
  const result = await esbuild.build({
    stdin: {
      contents: `
        import React from "react";
        import { renderToStaticMarkup } from "react-dom/server.browser";
        import { MemoryRouter, Routes, Route } from "react-router-dom";
        import ExamLandingPage from "@/pages/ExamLandingPage";
        export const render = (slug) => renderToStaticMarkup(
          React.createElement(MemoryRouter, { initialEntries: ["/mock-test/" + slug] },
            React.createElement(Routes, null,
              React.createElement(Route, { path: "/mock-test/:examSlug", element: React.createElement(ExamLandingPage) }))));
      `,
      resolveDir: ROOT,
      loader: "js",
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    target: "node18",
    logLevel: "silent",
    jsx: "automatic",
    alias: { "@": resolve(ROOT, "src") },
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "landing-page-stubs",
        setup(build) {
          build.onResolve({ filter: /^@\/components\/(Navbar|Footer|SEO|creators\/EducatorStrip)$/ }, (args) => ({
            path: args.path,
            namespace: "landing-stub",
          }));
          build.onLoad({ filter: /.*/, namespace: "landing-stub" }, (args) => ({
            contents: stubs[args.path],
            loader: "js",
            resolveDir: ROOT,
          }));
        },
      },
    ],
  });
  const code = result.outputFiles[0].text;
  return import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
}

/**
 * The static twin, lifted out of scripts/prerender.mjs: renderExamLandingBody
 * and the top-level constants it reads. The script itself cannot be imported
 * (loading it runs the build), and a copy kept here would prove nothing.
 */
function loadPrerenderTwin() {
  const lift = (re, what) => {
    const m = re.exec(PRERENDER);
    if (!m) throw new Error(`scripts/prerender.mjs has no top-level ${what} any more`);
    return m[0];
  };
  const src = [
    lift(/^const escapeHtml =[\s\S]*?;\n/m, "escapeHtml"),
    lift(/^const escapeAttr =[\s\S]*?;\n/m, "escapeAttr"),
    lift(/^const H2_CLS =[\s\S]*?;\n/m, "H2_CLS"),
    lift(/^const NAV_SPACER =[\s\S]*?;\n/m, "NAV_SPACER"),
    lift(/^const renderExamLandingBody = [\s\S]*?\n\};\n/m, "renderExamLandingBody"),
    "export { renderExamLandingBody };",
  ].join("\n");
  return import(`data:text/javascript;base64,${Buffer.from(src).toString("base64")}`);
}

function must(value, what) {
  if (!value) throw new Error(`no ${what} in the rendered page`);
  return value;
}

/** The parts of a landing page the group touches, as "href label" strings in DOM order. */
function landingSummary(JSDOM, html) {
  const doc = new JSDOM(html).window.document;
  const text = (el) => el.textContent.replace(/\s+/g, " ").trim();
  const link = (a) => `${a.getAttribute("href")} ${text(must(a.querySelector("span") ?? a, "card label"))}`;
  const nav = must(doc.querySelector('nav[aria-label="Breadcrumb"]'), "breadcrumb");
  const isSeparator = (el) => el.tagName !== "A" && text(el) === "/";
  const crossHeading = must([...doc.querySelectorAll("h2")].find((h) => /^More /.test(text(h))), 'h2 "More …"');
  const grid = must(crossHeading.parentElement.querySelector("div.grid"), "cross-link grid");
  return {
    crumbs: [...nav.children]
      .filter((el) => !isSeparator(el))
      .map((el) => (el.tagName === "A" ? `${el.getAttribute("href")} ${text(el)}` : `(here) ${text(el)}`)),
    separatorsHidden: [...nav.children].filter(isSeparator).map((el) => el.getAttribute("aria-hidden") === "true"),
    ctas: [...must(nav.closest("section"), "hero").querySelectorAll("a")]
      .filter((a) => !nav.contains(a))
      .map((a) => `${a.getAttribute("href")} ${text(a)}`),
    crossHeading: text(crossHeading),
    crossCards: [...grid.querySelectorAll("a")].map(link),
    crossCols: grid.className.split(/\s+/).filter((c) => /^sm:grid-cols-/.test(c)),
  };
}

let JSDOM = null;
if (data && groups) {
  try {
    ({ JSDOM } = require("jsdom"));
  } catch (e) {
    console.log(`  ⏭  ${e?.message?.split("\n")[0] ?? e} — skipping section 5 (needs jsdom)`);
  }
} else {
  console.log(`  ⏭  skipped (${esbuild ? "section 1 could not load the modules" : "needs esbuild"})`);
}

if (JSDOM) {
  let page = null;
  let twin = null;
  let seo = null;

  await test("ExamLandingPage renders in Node, and the twin loads from prerender's own source", async () => {
    page = await importExamLandingPage();
    twin = await loadPrerenderTwin();
    seo = await importLikePrerender(STRUCTURED_FILE);
    assert(typeof page.render === "function", "the page bundle did not load");
    assert(typeof twin.renderExamLandingBody === "function", "renderExamLandingBody did not load");
    assert(typeof seo.buildExamLandingJsonLd === "function", "buildExamLandingJsonLd is not exported");
  });

  if (page && twin && seo) {
    for (const exam of Object.values(data.EXAM_LANDING_PAGES)) {
      await test(`${exam.slug}: one breadcrumb, CTA row and cross-link grid in all three copies`, () => {
        const html = page.render(exam.slug);
        const mounted = landingSummary(JSDOM, html);
        const crossLinks = data.landingCrossLinks(exam);
        const crawled = landingSummary(JSDOM, twin.renderExamLandingBody(exam, crossLinks));
        assertEqual(crawled, mounted, "prerender's static twin vs the mounted page");

        // Agreement alone would pass two copies that drifted the same way, so
        // the mounted page is also held to what the data says it shows.
        const groupHref = `/marketplace?group=${encodeURIComponent(exam.group.slug)}`;
        const label = exam.group.label;
        assertEqual(
          mounted.crumbs,
          ["/ Home", "/marketplace Mock Tests", `${groupHref} ${label}`, `(here) ${exam.examName}`],
          "breadcrumb"
        );
        assertEqual(mounted.separatorsHidden, [true, true, true], "breadcrumb separators hidden from screen readers");
        assertEqual(
          mounted.ctas,
          [`/student-auth Start Free ${exam.examShort} Mock`, `${groupHref} Browse ${label} Mocks`],
          "hero CTAs"
        );
        assertEqual(mounted.crossHeading, "More Free Mock Tests", "cross-link heading");
        assertEqual(
          mounted.crossCards,
          [...crossLinks.map((c) => `/mock-test/${c.slug} ${c.label}`), `${groupHref} All ${label} exams`],
          "cross-link cards: siblings, then hand-picked, the whole group last"
        );

        // The JSON-LD the page hands SEO is the one prerender writes, and its
        // BreadcrumbList walks the same levels to the same addresses.
        const tag = must(new JSDOM(html).window.document.querySelector('script[type="application/ld+json"]'), "JSON-LD");
        const jsonLd = JSON.parse(tag.textContent);
        assertEqual(jsonLd, seo.buildExamLandingJsonLd(exam), "the page's JSON-LD vs buildExamLandingJsonLd(exam)");
        const breadcrumbList = jsonLd.find((node) => node["@type"] === "BreadcrumbList");
        assert(breadcrumbList, "no BreadcrumbList");
        const levels = breadcrumbList.itemListElement;
        assertEqual(levels.map((l) => l.position), [1, 2, 3, 4], "BreadcrumbList positions");
        assertEqual(
          levels.map((l) => l.item),
          [`${seo.SITE_URL}/`, `${seo.SITE_URL}/marketplace`, `${seo.SITE_URL}${groupHref}`, `${seo.SITE_URL}/mock-test/${exam.slug}`],
          "BreadcrumbList links"
        );
        assertEqual(
          levels.slice(0, 3).map((l) => l.name),
          mounted.crumbs.slice(0, 3).map((c) => c.slice(c.indexOf(" ") + 1)),
          "BreadcrumbList names vs the visible breadcrumb"
        );
      });
    }

    /** A rendered page's h2s, in document order. */
    const headings = (html) =>
      [...new JSDOM(html).window.document.querySelectorAll("h2")].map((h) => h.textContent.replace(/\s+/g, " ").trim());

    for (const exam of Object.values(data.EXAM_LANDING_PAGES)) {
      await test(`${exam.slug}: every heading the twin carries, in the page's order`, () => {
        // The twin is a subset (no "Why Use MockSetu", no closing CTA), and
        // that is allowed. What it does carry must come in the page's order:
        // React replaces the static body wholesale on mount, so a reordered
        // twin is a page that rearranges itself under the reader, and a crawler
        // that runs no JavaScript reads a different page from the rendered one.
        const onPage = headings(page.render(exam.slug));
        const inTwin = headings(twin.renderExamLandingBody(exam, data.landingCrossLinks(exam)));
        assertEqual(inTwin.filter((h) => !onPage.includes(h)), [], "headings only the twin has");
        assertEqual(inTwin, onPage.filter((h) => inTwin.includes(h)), "the twin's headings vs the page's order");
      });
    }

    await test("a slug that names no landing page redirects, Object.prototype's names included", () => {
      // <Navigate> renders nothing, so a redirect is "" here and a crash is a
      // throw. A bare EXAM_LANDING_PAGES[slug] found toString and the rest on
      // the prototype, and the page threw on exam.group.
      for (const slug of ["no-such-exam", "toString", "constructor", "__proto__", "hasOwnProperty", "valueOf"]) {
        let html;
        try {
          html = page.render(slug);
        } catch (e) {
          throw new Error(`/mock-test/${slug} threw ${e?.constructor?.name ?? "an error"}: ${e?.message ?? e}`);
        }
        assertEqual(html, "", `/mock-test/${slug} should render only the redirect`);
      }
    });
  }
}

console.log(`\n${"─".repeat(60)}\n  ${passed} passed, ${failed} failed${esbuild ? "" : " (sections 1–3 and 5 skipped: no esbuild)"}`);
if (failures.length > 0) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  • ${f.name}\n    ${f.error}`);
}
console.log("─".repeat(60) + "\n");
process.exit(failed > 0 ? 1 : 0);
