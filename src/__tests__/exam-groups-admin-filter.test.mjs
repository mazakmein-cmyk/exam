/**
 * THE ADMIN EXAMS LIST FILTERS BY EXAM GROUP
 *
 * Run with: node src/__tests__/exam-groups-admin-filter.test.mjs
 *
 * 20261202000000_exam_groups.sql files every exam category under an exam
 * group. The console's Exams tab gains an "Exam group" dropdown before the
 * category one, and Settings gains the Exam groups panel beside Exam
 * categories. An exam's group is derived, never stored: its category's group,
 * and "Others" for a category Settings does not know or for no category.
 *
 * Pinned:
 *
 *   OPTIONS    the page's real helpers, compiled with the page's own import of
 *              lib/examGroups: one option per group that files an exam, in
 *              admin order with Others last, empty groups hidden, counted over
 *              the in-scope exams only; unknown and missing categories count
 *              under Others; choosing a group narrows the category options
 *              and leaves their counts alone.
 *   WIRING     the group counts skip the group and category filters; the list,
 *              the status counts and the category options all apply the group;
 *              the dropdown is disabled, and says which SQL it needs, until
 *              both migrations are in; Clear filters, the overview jump and
 *              sign-out reset it; on a 320px phone the triggers leave "All
 *              categories" room to read in full.
 *   SETTINGS   both panels get exactly the props contract, wired to the page's
 *              state; ExamGroupsPanel sits between Exam categories and Paper
 *              years.
 *   MOUNTED    the page itself in jsdom against an in-memory backend, with the
 *              two Settings panels stubbed by their props contract: options and
 *              counts, the narrowing and its fallbacks, a database without
 *              either migration, edits made in Settings reaching the Exams tab
 *              without a refetch, one settings read per visit and one more per
 *              Refresh (a choice that still holds survives it, an emptied one
 *              falls back), sign-out forgetting the last session's lists, the
 *              panels getting the page's own state rather than a copy per
 *              render, and empty-state advice naming only filters that work.
 *
 * Sections 1 and 4 skip (and the run still exits 0) when esbuild or jsdom
 * cannot be loaded. Harness for section 4: admin-topics-panel.test.mjs.
 */

import { readFileSync, rmSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath, pathToFileURL } from "url";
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
    console.log(`     → ${e?.message ?? e}`);
    failed++;
    failures.push({ name, error: e?.message ?? String(e) });
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message || "Assertion failed");
}

const eq = (actual, expected, message) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${message || "mismatch"}: expected ${b}, got ${a}`);
};

// CRLF on a Windows checkout; every pattern below is written for LF.
const read = (path) => readFileSync(resolve(ROOT, path), "utf-8").replace(/\r\n/g, "\n");
const ADMIN = read("src/pages/AdminDashboard.tsx");
const GROUPS_MIGRATION = "20261202000000_exam_groups.sql";
const CATEGORY_MIGRATION = "20261130000000_admin_exams_category.sql";

/** AdminDashboard.tsx from `from` up to (not including) the next `to`. */
function between(from, to) {
  const start = ADMIN.indexOf(from);
  assert(start !== -1, `"${from}" is not in AdminDashboard.tsx`);
  const end = ADMIN.indexOf(to, start + from.length);
  assert(end !== -1, `"${to}" does not follow "${from}" in AdminDashboard.tsx`);
  return ADMIN.slice(start, end);
}

let esbuild = null;
try {
  esbuild = require("esbuild");
} catch (e) {
  console.log(`  ⏭  ${e?.message?.split("\n")[0] ?? e} — sections 1 and 4 skipped (they need esbuild)`);
}

// ─── Fixtures ───────────────────────────────────────────────────────────────
// Groups out of admin order on purpose: the options must come back sorted.
const G = (id, name, sort_order, is_system = false) =>
  ({ id, name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), sort_order, is_system });
const GROUPS = [
  G("g-ssc", "SSC", 3),
  G("g-others", "Others", 100, true),
  G("g-eng", "Engineering", 1),
  G("g-bank", "Banking & Insurance", 2),
  G("g-med", "Medical", 4), // files NEET, which no exam carries
  G("g-law", "Law", 5), // files nothing at all
];
const CATEGORIES = [
  { id: "c-jee", name: "JEE Main", group_id: "g-eng" },
  { id: "c-adv", name: "JEE Advanced", group_id: "g-eng" },
  { id: "c-sbi", name: "SBI PO", group_id: "g-bank" },
  { id: "c-cgl", name: "SSC CGL", group_id: "g-ssc" },
  { id: "c-mts", name: "SSC MTS", group_id: "g-ssc" },
  { id: "c-neet", name: "NEET", group_id: "g-med" },
  { id: "c-oth", name: "Others", group_id: null }, // NULL reads as Others
  { id: "c-upsc", name: "UPSC", group_id: "g-gone" }, // a group the list no longer has
];
const RULES = [{ id: "r-jee", keyword: "jee", group_id: "g-eng" }];
const EXAMS = [
  { id: "e1", name: "JEE Mock 1", exam_category: "JEE Main", is_published: true },
  { id: "e2", name: "JEE Mock 2", exam_category: "  jee   MAIN ", is_published: false },
  { id: "e3", name: "Advanced Paper", exam_category: "JEE Advanced", is_published: true },
  { id: "e4", name: "SBI Prelims", exam_category: "SBI PO", is_published: true },
  { id: "e5", name: "CGL Tier 1", exam_category: "SSC CGL", is_published: false },
  { id: "e6", name: "MTS Set", exam_category: "SSC-MTS", is_published: true },
  { id: "e7", name: "Old Exam", exam_category: "Retired Category", is_published: false },
  { id: "e8", name: "Loose Paper", exam_category: null, is_published: true },
  { id: "e9", name: "Civil Services", exam_category: "UPSC", is_published: true },
].map((exam, i) => ({
  user_id: `u${i}`,
  username: `creator${i}`,
  created_at: new Date(Date.UTC(2026, 10, 1 + i)).toISOString(),
  ...exam,
}));

console.log("\nTHE ADMIN EXAMS LIST FILTERS BY EXAM GROUP\n");
console.log("1. options (the page's own helpers)");

let h = null;
if (esbuild) {
  await test("the filter helpers compile with the page's own import of lib/examGroups", async () => {
    const slice = between("// ─── Exam filters", "// ─── Presentational pieces");
    const imported = /^import\s*\{[^}]*\}\s*from\s*"@\/lib\/examGroups";$/m.exec(ADMIN);
    assert(imported, "AdminDashboard.tsx does not import from @/lib/examGroups");
    const { outputFiles } = esbuild.buildSync({
      stdin: {
        contents: [
          imported[0],
          'import * as __examGroups from "@/lib/examGroups";',
          slice,
          "export { ALL_CATEGORIES, NO_CATEGORY, ALL_GROUPS, examCategoryValue, matchesExamCategory, matchesExamStatus, buildExamCategoryOptions, examGroupValue, matchesExamGroup, buildExamGroupOptions, __examGroups };",
        ].join("\n"),
        loader: "ts",
        resolveDir: ROOT,
        sourcefile: "AdminDashboard.exam-filters.ts",
      },
      bundle: true,
      format: "esm",
      platform: "node",
      write: false,
      alias: { "@": resolve(ROOT, "src") },
      logLevel: "silent",
    });
    h = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`);
  });
}

if (h) {
  const index = h.__examGroups.buildCategoryGroupIndex(CATEGORIES, GROUPS);
  const groupOf = (exam) => h.examGroupValue(exam, index, GROUPS);
  const exam = (id) => EXAMS.find((e) => e.id === id);
  const show = (options) => options.map((o) => `${o.label} ${o.count}`);
  const inGroup = (id, idx = index, groups = GROUPS) => (e) => h.matchesExamGroup(e, id, idx, groups);

  await test("one option per group that files an exam: admin order, Others last, empty groups hidden", () => {
    eq(show(h.buildExamGroupOptions(EXAMS, EXAMS, index, GROUPS)), ["Engineering 3", "Banking & Insurance 1", "SSC 2", "Others 3"], "group options");
  });

  await test("an option's value is its group's id, never the All groups sentinel", () => {
    const values = h.buildExamGroupOptions(EXAMS, EXAMS, index, GROUPS).map((o) => o.value);
    eq(values, ["g-eng", "g-bank", "g-ssc", "g-others"], "values");
    assert(!values.includes(h.ALL_GROUPS), "a group posed as All groups");
  });

  await test("counts come from the in-scope exams; a group out of scope stays listed at zero", () => {
    const inScope = EXAMS.filter((e) => e.id === "e1" || e.id === "e8");
    const options = h.buildExamGroupOptions(EXAMS, inScope, index, GROUPS);
    eq(show(options), ["Engineering 1", "Banking & Insurance 0", "SSC 0", "Others 1"], "in-scope counts");
    assert(options.reduce((n, o) => n + o.count, 0) === inScope.length, "the counts do not add up to the in-scope total, so All groups would be wrong");
  });

  await test("an unknown category, a missing one and one whose group is gone all count under Others", () => {
    for (const id of ["e7", "e8", "e9"]) {
      assert(groupOf(exam(id)) === "g-others", `${id} (${JSON.stringify(exam(id).exam_category)}) is not under Others`);
    }
    assert(groupOf({}) === "g-others", "a row without the exam_category key is not under Others");
  });

  await test("spacing, case and punctuation keep an exam in its category's group", () => {
    assert(groupOf(exam("e2")) === "g-eng", "'  jee   MAIN ' left Engineering");
    assert(groupOf(exam("e6")) === "g-ssc", "'SSC-MTS' left SSC");
  });

  await test("matchesExamGroup: All groups matches everything, a group only its own exams", () => {
    assert(EXAMS.every(inGroup(h.ALL_GROUPS)), "All groups hid an exam");
    eq(EXAMS.filter(inGroup("g-eng")).map((e) => e.id), ["e1", "e2", "e3"], "Engineering");
    eq(EXAMS.filter(inGroup("g-others")).map((e) => e.id), ["e7", "e8", "e9"], "Others");
    eq(EXAMS.filter(inGroup("g-med")).map((e) => e.id), [], "Medical");
  });

  await test("choosing a group narrows the category options to its own, counts unchanged", () => {
    const all = h.buildExamCategoryOptions(EXAMS, EXAMS, CATEGORIES);
    const countOf = (label) => all.find((o) => o.label === label)?.count;
    for (const [id, labels] of [
      ["g-eng", ["JEE Advanced", "JEE Main"]],
      ["g-ssc", ["SSC CGL", "SSC-MTS"]],
      ["g-others", ["Retired Category", "UPSC", "No category"]],
    ]) {
      const narrowed = h.buildExamCategoryOptions(EXAMS, EXAMS, CATEGORIES, inGroup(id));
      eq(narrowed.map((o) => o.label), labels, `${id}'s categories`);
      for (const o of narrowed) {
        assert(o.count === countOf(o.label), `${o.label} counts ${o.count} inside ${id} and ${countOf(o.label)} outside`);
      }
    }
  });

  await test("narrowed counts follow the in-scope exams and add up to the group's share of them", () => {
    const published = EXAMS.filter((e) => h.matchesExamStatus(e, "published"));
    const narrowed = h.buildExamCategoryOptions(EXAMS, published, CATEGORIES, inGroup("g-eng"));
    eq(show(narrowed), ["JEE Advanced 1", "JEE Main 1"], "published Engineering categories");
    const share = published.filter((e) => groupOf(e) === "g-eng").length;
    assert(narrowed.reduce((n, o) => n + o.count, 0) === share, "All categories would disagree with the list");
  });

  await test("with no group chosen the category options are what they always were", () => {
    eq(h.buildExamCategoryOptions(EXAMS, EXAMS, CATEGORIES, inGroup(h.ALL_GROUPS)), h.buildExamCategoryOptions(EXAMS, EXAMS, CATEGORIES), "All groups changed the options");
    eq(
      h.buildExamCategoryOptions(EXAMS, EXAMS, CATEGORIES).map((o) => o.label),
      ["JEE Advanced", "JEE Main", "Retired Category", "SBI PO", "SSC CGL", "SSC-MTS", "UPSC", "No category"],
      "unnarrowed labels"
    );
  });

  await test("a half-applied database with no Others row still files every exam somewhere", () => {
    const noOthers = GROUPS.filter((g) => g.id !== "g-others");
    const idx = h.__examGroups.buildCategoryGroupIndex(CATEGORIES, noOthers);
    const options = h.buildExamGroupOptions(EXAMS, EXAMS, idx, noOthers);
    eq(show(options), ["Engineering 3", "Banking & Insurance 1", "SSC 2", "Others 3"], "options without an Others row");
    const standIn = options.at(-1).value;
    assert(standIn !== h.ALL_GROUPS && !noOthers.some((g) => g.id === standIn), "the stand-in Others is a real group or the sentinel");
    eq(EXAMS.filter(inGroup(standIn, idx, noOthers)).map((e) => e.id), ["e7", "e8", "e9"], "the stand-in Others");
  });
}

console.log("\n2. wiring");

await test("an exam's group comes from Settings' own categories and groups", () => {
  assert(
    /const examGroupIndex = useMemo\(\(\) => buildCategoryGroupIndex\(categories, groups\), \[categories, groups\]\)/.test(ADMIN),
    "examGroupIndex is not built from the categories and groups state"
  );
});

await test("the group narrows the scope, so the list, the status counts and the category counts all apply it", () => {
  const scope = between("const examsInScope = useMemo", "const examStatusCounts = useMemo");
  assert(/examsMatchingSearch\.filter\(e => matchesExamGroup\(e, examGroup, examGroupIndex, groups\)\)/.test(scope), "examsInScope does not apply the group to the search results");
  assert(/\[examsMatchingSearch, examGroup, examGroupIndex, groups\]/.test(scope), "examsInScope does not recompute when the group, or Settings, changes");
  assert(/return examsInScope\s*\.filter/.test(between("const filteredExams = useMemo", "const toggleExamSort")), "the list does not draw from the group's scope");
  assert(/examsInScope\.filter\(e => matchesExamCategory/.test(between("const examStatusCounts = useMemo", "const examCategoriesKnown")), "status counts ignore the group");
});

await test("group counts take search + status and skip the group and category filters", () => {
  const block = between("const examGroupOptions = useMemo", "useEffect(");
  assert(
    /buildExamGroupOptions\(exams, examsMatchingSearch\.filter\(e => matchesExamStatus\(e, filter\)\), examGroupIndex, groups\)/.test(block),
    "group counts are not taken over search + status"
  );
  assert(!/examsInScope|matchesExamCategory/.test(block), "group counts are narrowed by the group or the category, so every option would show the active one's count");
});

await test("choosing a group narrows the category options, and a category left outside falls back", () => {
  const block = between("const examCategoryOptions = useMemo", "const filteredExams = useMemo");
  assert(/categories, e => matchesExamGroup\(e, examGroup, examGroupIndex, groups\)\)/.test(block), "the category options are not narrowed to the chosen group");
  assert(/\[examCategoriesKnown, exams, examsInScope, filter, categories, examGroup, examGroupIndex, groups\]/.test(block), "the category options do not recompute when the group changes");
  assert(
    /if \(examCategory !== ALL_CATEGORIES && !examCategoryOptions\.some\(o => o\.value === examCategory\)\) \{\s*setExamCategory\(ALL_CATEGORIES\);/.test(block),
    "a category left outside the new group is not reset to All categories"
  );
});

await test("a group that disappears falls back to All groups", () => {
  assert(
    /if \(examGroup !== ALL_GROUPS && !examGroupOptions\.some\(o => o\.value === examGroup\)\) \{\s*setExamGroup\(ALL_GROUPS\);/.test(ADMIN),
    "a deleted or emptied group stays selected over an empty list"
  );
});

await test("until both migrations are in, the dropdown is disabled and says which SQL it needs", () => {
  assert(/import \{[^}]*\bEXAM_GROUPS_MIGRATION\b[^}]*\} from "@\/lib\/examGroups";/.test(ADMIN), "the migration name is not the one lib/examGroups exports");
  assert(/const examGroupsUsable = groupsKnown && examCategoriesKnown;/.test(ADMIN), "the group filter does not wait for groupsKnown and exam_category");
  assert(/examGroupsUsable\s*\? buildExamGroupOptions/.test(ADMIN), "group options are built before the groups are known");
  assert(/<Select value=\{examGroup\} onValueChange=\{setExamGroup\} disabled=\{!examGroupsUsable\}>/.test(ADMIN), "the group dropdown is usable before the migration");
  assert(/groupsKnown === false && EXAM_GROUPS_MIGRATION/.test(ADMIN), "the hint does not name the groups migration — or names it on a load that merely failed");
  assert(ADMIN.includes("const [groupsKnown, setGroupsKnown] = useState<boolean | null>(null);"), "groupsKnown claims an answer before any load has given one");
  assert(/title=\{examGroupFilterNeeds \? `Group filter needs \$\{examGroupFilterNeeds\}` : undefined\}/.test(ADMIN), "the disabled dropdown does not say what it needs");
});

/** A filter trigger's classes, written cn("<base>", <state> !== <all> && "<active>"). */
function triggerClasses(state, all) {
  const tail = `", ${state} !== ${all} && "`;
  const mid = ADMIN.indexOf(tail);
  assert(mid !== -1, `the ${state} trigger is not classed cn("…", ${state} !== ${all} && "…")`);
  const head = 'className={cn("';
  const start = ADMIN.lastIndexOf(head, mid);
  assert(start !== -1 && !ADMIN.slice(start, mid).includes("\n"), `the ${state} trigger's className is not one cn() call`);
  const from = mid + tail.length;
  const to = ADMIN.indexOf('"', from);
  assert(ADMIN.startsWith('")}', to), `the ${state} trigger's className does not end with its active classes`);
  return { base: ADMIN.slice(start + head.length, mid), active: ADMIN.slice(from, to) };
}

await test("the group dropdown comes before the category one, sized and highlighted the same way", () => {
  const group = ADMIN.indexOf('aria-label="Filter by exam group"');
  const category = ADMIN.indexOf('aria-label="Filter by category"');
  assert(group !== -1 && category !== -1 && group < category, "the group dropdown does not come first");
  const wrapperClass = (select) => {
    const at = ADMIN.indexOf(select);
    assert(at !== -1, `${select} is not in the page`);
    const attr = ADMIN.lastIndexOf('className="', at) + 'className="'.length;
    return ADMIN.slice(attr, ADMIN.indexOf('"', attr));
  };
  const g = wrapperClass("<Select value={examGroup}");
  const c = wrapperClass("<Select value={examCategory}");
  assert(g === c, `the group dropdown is sized "${g}", the category one "${c}"`);
  eq(triggerClasses("examGroup", "ALL_GROUPS"), triggerClasses("examCategory", "ALL_CATEGORIES"), "the group trigger is not classed like the category one");
  eq(triggerClasses("examGroup", "ALL_GROUPS").active, "border-primary/40 text-primary", "an active group does not highlight its trigger the way a category does");
});

await test('on a 320px phone the triggers leave "All categories" room to read in full', () => {
  // Measured in headless Chrome, Inter at 14px: "All categories" is 90.3px.
  // At 320px each of the two phone columns is 127px. Padded 12px a side the
  // label gets 85px, wraps at its space, and line-clamp shows "All…"; padded
  // 8px it gets 93px. From 340px a column fits it at 12px again.
  assert(ADMIN.includes('<div className="grid grid-cols-2 gap-2 sm:flex">'), "the phone filter row is no longer two columns: measure again");
  const padding = (classes) => classes.split(/\s+/).filter((c) => /^(min-\[\d+px\]:)?px-/.test(c));
  eq(padding(triggerClasses("examCategory", "ALL_CATEGORIES").base), ["px-2", "min-[340px]:px-3"], "the category trigger's padding");
  const sort = /<SelectTrigger className="([^"]*)" aria-label="Sort exams">/.exec(ADMIN)?.[1];
  assert(sort !== undefined, "the exams Sort trigger is not where it was");
  eq(padding(sort), ["px-2", "min-[340px]:px-3"], "the Sort trigger under them does not line up with them");
});

await test("a new group starts from page one", () => {
  assert(/setExamPage\(0\);\s*\}, \[examGroup\]\)/.test(ADMIN), "changing the group keeps a page index that may no longer exist");
});

await test("Clear filters, the empty state and the overview jump all know the group", () => {
  assert(/setExamCategory\(ALL_CATEGORIES\); setExamGroup\(ALL_GROUPS\);/.test(ADMIN), "Clear filters leaves the group set");
  assert(/examGroup !== ALL_GROUPS \|\| examCategory !== ALL_CATEGORIES \?/.test(ADMIN), "the empty state does not count the group as an active filter");
  assert(/setExamGroup\(ALL_GROUPS\)/.test(between("const showExams", "const changeUserPage")), "jumping from an overview figure keeps a stale group");
});

await test("one load reads categories, groups and rules and keeps the toast; sign-out forgets them", () => {
  assert(/import \{ loadExamGroupSettings \} from "@\/lib\/adminExamGroups";/.test(ADMIN), "loadExamGroupSettings is not imported");
  const fetcher = between("const fetchExamGroupSettings = async", "const loadPaperYearMax");
  for (const set of ["setCategories(settings.categories)", "setGroups(settings.groups)", "setRules(settings.rules)", "setGroupsKnown(settings.groupsKnown)"]) {
    assert(fetcher.includes(set), `the load does not ${set}`);
  }
  assert(fetcher.includes('toast.error("Failed to load categories")'), "a failed load no longer says so");
  assert(/fetchExamGroupSettings\(\)/.test(between("const loadDashboard", "const handleRefresh")), "the dashboard load (and Refresh) skip the groups");
  assert(!/from\('exam_categories'\)/.test(ADMIN), "the page still reads exam_categories itself, beside loadExamGroupSettings");
  const logout = between("const handleLogout", 'toast.success("Logged out")');
  for (const reset of ["setCategories([])", "setGroups([])", "setRules([])", "setGroupsKnown(null)"]) {
    assert(logout.includes(reset), `sign-out does not ${reset}`);
  }
});

console.log("\n3. settings");

// The props contract both panels were written to, as the page must pass it.
const CONTRACT = {
  categories: "categories",
  onCategoriesChange: "setCategories",
  groups: "groups",
  onGroupsChange: "setGroups",
  rules: "rules",
  onRulesChange: "setRules",
  loading: "loadingData",
  exams: "exams",
  examCategoriesKnown: "examCategoriesKnown",
  groupsKnown: "groupsKnown",
};
const SETTINGS = between('<TabsContent value="settings"', "</TabsContent>");

/** The props of the <Name ... /> element in the Settings tab, as { prop: expression }. */
function propsOf(name) {
  const element = new RegExp(`<${name}\\s([^>]*?)/>`).exec(SETTINGS);
  assert(element, `<${name} /> is not rendered in the Settings tab`);
  return Object.fromEntries([...element[1].matchAll(/(\w+)=\{([^}]*)\}/g)].map((m) => [m[1], m[2].trim()]));
}

await test("ExamGroupsPanel is its module's default export and is the grid's right column", () => {
  assert(ADMIN.includes('import ExamGroupsPanel from "@/components/admin/ExamGroupsPanel";'), "ExamGroupsPanel is not imported as the module's default export");
  const categories = SETTINGS.indexOf("<ExamCategoriesPanel");
  const groups = SETTINGS.indexOf("<ExamGroupsPanel");
  // The panel's heading, not the grid comment above the panels that names it.
  const years = SETTINGS.indexOf(">Paper years<", categories);
  assert(categories !== -1 && groups !== -1 && years !== -1, "a Settings panel is missing");
  // Left column: Categories stacked over Paper years (one wrapper div); right
  // column: the taller Groups panel, so no cell sits empty beside it.
  assert(categories < years && years < groups, "the order is not Exam categories, Paper years (left column), then Exam groups (right column)");
  assert(/lg:grid-cols-2/.test(SETTINGS.slice(0, categories)), "the panels left the two-column grid");
  assert(/<div className="space-y-4">\s*<ExamCategoriesPanel/.test(SETTINGS), "Categories and Paper years are not stacked in one left-column wrapper");
});

for (const name of ["ExamCategoriesPanel", "ExamGroupsPanel"]) {
  await test(`${name} gets exactly the props contract, wired to the page's state`, () => {
    eq(Object.entries(propsOf(name)).sort(), Object.entries(CONTRACT).sort(), `${name}'s props`);
  });
}

await test("the Settings header mentions the groups", () => {
  const header = /<SectionHeader title="Settings" description="([^"]*)"/.exec(ADMIN)?.[1] ?? "";
  assert(/group/i.test(header), `the Settings description does not mention groups: "${header}"`);
});

console.log("\n4. the page, mounted");

let JSDOM = null;
if (esbuild) {
  try {
    ({ JSDOM } = require("jsdom"));
  } catch (e) {
    console.log(`  ⏭  ${e?.message?.split("\n")[0] ?? e} — skipping (this section needs jsdom)`);
  }
}
if (esbuild && JSDOM) await mountedSuite();

console.log("\n" + "-".repeat(60));
console.log(`  ${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  - ${f.name}\n    ${f.error}`);
  console.log("-".repeat(60));
  process.exit(1);
}
console.log("-".repeat(60) + "\n");
// jsdom and React leave handles open; the verdict is in.
process.exit(0);

async function mountedSuite() {
  // ─── DOM globals (before React DOM is evaluated) ──────────────────────────
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/admin#exams", pretendToBeVisual: true });
  const { window } = dom;
  for (const key of Object.getOwnPropertyNames(window)) {
    if (key in globalThis) continue;
    try {
      globalThis[key] = window[key];
    } catch {}
  }
  const FORCE = [
    "Event", "CustomEvent", "EventTarget", "UIEvent", "FocusEvent", "KeyboardEvent",
    "MouseEvent", "PointerEvent", "InputEvent", "CompositionEvent", "ClipboardEvent",
    "DragEvent", "WheelEvent", "AnimationEvent", "TransitionEvent", "MutationObserver",
    "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "Blob", "File",
    "FileReader", "FormData", "Node", "Element", "HTMLElement", "Text", "Document",
    "DocumentFragment", "Range", "Selection",
  ];
  const forced = { window, document: window.document, navigator: window.navigator, localStorage: window.localStorage };
  for (const k of FORCE) if (window[k] !== undefined) forced[k] = window[k];
  for (const [k, v] of Object.entries(forced)) {
    Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  }
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  window.ResizeObserver ??= globalThis.ResizeObserver;
  window.HTMLElement.prototype.scrollIntoView ??= function () {};
  window.HTMLElement.prototype.hasPointerCapture ??= function () { return false; };
  window.HTMLElement.prototype.releasePointerCapture ??= function () {};
  // use-mobile reads it; jsdom has none.
  window.matchMedia ??= (query) => ({
    matches: false, media: query, onchange: null,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
    dispatchEvent: () => false,
  });
  // showExams scrolls to the top; jsdom only logs "not implemented".
  window.scrollTo = () => {};

  // ─── The fake backend ─────────────────────────────────────────────────────
  // The admin RPCs and the three table reads of loadExamGroupSettings. Every
  // request is a thenable builder that records its chained calls, so a read
  // can answer by what it selected (and a paged RPC by its range).
  const backend = {
    reset() {
      this.migrated = true; // 20261202000000_exam_groups.sql is pasted
      this.settingsDown = false; // true: the settings reads fail outright, not as a missing migration
      this.examsHaveCategory = true; // 20261130000000_admin_exams_category.sql is pasted
      this.reads = [];
      this.groups = GROUPS.map((g) => ({ ...g }));
      this.categories = CATEGORIES.map((c) => ({ ...c }));
      this.rules = RULES.map((r) => ({ ...r }));
      this.exams = EXAMS.map((e) => ({ ...e }));
    },
    answer(q) {
      this.reads.push(q);
      const select = q.calls.find(([method]) => method === "select")?.[1]?.[0] ?? "";
      const range = q.calls.find(([method]) => method === "range")?.[1];
      const page = (rows) => (range ? rows.slice(range[0], range[1] + 1) : rows);
      const missing = (relation) => ({ data: null, error: { code: "42P01", message: `relation "public.${relation}" does not exist` } });
      if (q.rpc === "admin_get_all_exams") {
        const rows = this.examsHaveCategory ? this.exams : this.exams.map(({ exam_category, ...rest }) => rest);
        return { data: page(rows), error: null };
      }
      if (q.rpc === "admin_get_all_users") return { data: page([]), error: null };
      if (q.rpc === "get_admin_stats") return { data: { total_students: 0, total_creators: 0 }, error: null };
      if (q.rpc === "admin_get_exam_completion_stats") return { data: {}, error: null };
      // The Overview's Latest attempts and time curves (20261210010000, 20261210020000).
      if (q.rpc === "admin_get_recent_attempts") return { data: [], error: null };
      if (q.rpc === "admin_get_attempt_time_trend") return { data: [], error: null };
      if (q.rpc) return { data: null, error: { message: `unexpected rpc ${q.rpc}` } };
      if (this.settingsDown && ["exam_categories", "exam_groups", "exam_group_rules"].includes(q.table)) {
        return { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } };
      }
      if (q.table === "exam_categories") {
        const grouped = select.includes("group_id");
        if (grouped && !this.migrated) return { data: null, error: { code: "42703", message: "column exam_categories.group_id does not exist" } };
        return { data: this.categories.map((c) => (grouped ? { ...c } : { id: c.id, name: c.name })), error: null };
      }
      if (q.table === "exam_groups") return this.migrated ? { data: this.groups.map((g) => ({ ...g })), error: null } : missing("exam_groups");
      if (q.table === "exam_group_rules") return this.migrated ? { data: this.rules.map((r) => ({ ...r })), error: null } : missing("exam_group_rules");
      return { data: null, error: { message: `no table ${q.table} in this test` } };
    },
    query(q) {
      q.calls = [];
      const api = new Proxy({}, {
        get: (_, prop) => {
          if (prop === "then") return (resolve, reject) => Promise.resolve().then(() => this.answer(q)).then(resolve, reject);
          if (typeof prop !== "string") return undefined;
          return (...args) => {
            q.calls.push([prop, args]);
            return api;
          };
        },
      });
      return api;
    },
  };
  backend.reset();
  globalThis.__groupsAdminBackend = backend;
  const panels = (globalThis.__groupsAdminPanels = {});
  const toasts = (globalThis.__groupsAdminToasts = []);

  // ─── Bundle ───────────────────────────────────────────────────────────────
  // The two Settings panels, by their props contract: each renders a marker
  // and hands its props to the test, which plays the panels' edits through
  // them. Their own behaviour is their own suite's business.
  const panelStub = (key) => `
    import { createElement } from "react";
    export default function Panel(props) {
      globalThis.__groupsAdminPanels[${JSON.stringify(key)}] = props;
      return createElement("section", { "data-panel": ${JSON.stringify(key)} });
    }`;
  const STUBS = {
    "@/integrations/supabase/client": `
      const backend = () => globalThis.__groupsAdminBackend;
      export const supabase = {
        auth: {
          getSession: async () => ({ data: { session: { user: { email: "admin@example.com" } } }, error: null }),
          signOut: async () => ({ error: null }),
          signInWithPassword: async () => ({ data: {}, error: null }),
          onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
        },
        rpc: (name, args) => backend().query({ rpc: name, args }),
        from: (table) => backend().query({ table }),
        functions: { invoke: async () => ({ data: null, error: { message: "no edge functions in this test" } }) },
      };`,
    // The digest gate is not under test: the console opens.
    "@/lib/adminRoute": "export const isAdminEmail = async () => true;",
    "@/components/SEO": "export default function SEO() { return null; }",
    "@/components/ui/sonner": "export const Toaster = () => null;",
    sonner: `
      const push = (kind) => (message) => { globalThis.__groupsAdminToasts.push([kind, String(message)]); };
      export const toast = Object.assign(push("message"), {
        success: push("success"), error: push("error"), info: push("info"), warning: push("warning"), message: push("message"), dismiss() {},
      });
      export const Toaster = () => null;`,
    "@/components/admin/ExamCategoriesPanel": panelStub("categories"),
    "@/components/admin/ExamGroupsPanel": panelStub("groups"),
    "@/components/admin/topics/AdminTopicsPanel": "export default function AdminTopicsPanel() { return null; }",
  };
  const OUT = resolve(ROOT, ".exam-groups-admin-filter-test-bundle.mjs");
  process.on("exit", () => {
    try {
      rmSync(OUT, { force: true });
    } catch {}
  });
  try {
    await esbuild.build({
      stdin: {
        contents: `
          import * as React from "react";
          import { createRoot } from "react-dom/client";
          import AdminDashboard from "@/pages/AdminDashboard";
          export { React, createRoot, AdminDashboard };`,
        resolveDir: ROOT,
        loader: "tsx",
      },
      bundle: true,
      format: "esm",
      platform: "node",
      jsx: "automatic",
      outfile: OUT,
      alias: { "@": resolve(ROOT, "src") },
      define: { "process.env.NODE_ENV": '"development"' },
      logLevel: "silent",
      plugins: [
        {
          name: "in-memory-stubs",
          setup(b) {
            b.onResolve({ filter: /^(@\/|sonner$)/ }, (args) => (STUBS[args.path] ? { path: args.path, namespace: "stub" } : undefined));
            b.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({ contents: STUBS[args.path], loader: "tsx", resolveDir: ROOT }));
            // renderMath imports KaTeX's stylesheet.
            b.onResolve({ filter: /[.]css$/ }, (args) => ({ path: args.path, namespace: "no-css" }));
            b.onLoad({ filter: /.*/, namespace: "no-css" }, () => ({ contents: "", loader: "js" }));
          },
        },
      ],
    });
  } catch (e) {
    await test("the admin page bundles for jsdom", () => {
      throw new Error((e?.errors ?? []).map((x) => `${x.location?.file ?? ""}:${x.location?.line ?? ""} ${x.text}`).join("; ") || e?.message || String(e));
    });
    return;
  }
  const { React, createRoot, AdminDashboard } = await import(pathToFileURL(OUT).href);

  // ─── Runner + DOM helpers ─────────────────────────────────────────────────
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const mounted = [];
  function mount(section = "exams") {
    window.history.replaceState(null, "", `/admin#${section}`);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(React.createElement(AdminDashboard));
    mounted.push({ root, container });
  }
  async function step(name, fn) {
    backend.reset();
    toasts.length = 0;
    for (const key of Object.keys(panels)) delete panels[key];
    let timer;
    try {
      await test(name, () => Promise.race([
        fn(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("step still running after 20 s")), 20000);
        }),
      ]));
    } finally {
      clearTimeout(timer);
      while (mounted.length) {
        const m = mounted.pop();
        try {
          m.root.unmount();
        } catch {}
        m.container.remove();
      }
      await sleep(30);
      document.body.innerHTML = "";
      document.body.removeAttribute("style");
    }
  }
  async function waitFor(pred, label, timeout = 5000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      let v;
      try {
        v = pred();
      } catch {}
      if (v) return v;
      await sleep(10);
    }
    throw new Error(`timed out waiting for: ${label}`);
  }
  const text = (el) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
  const keydown = (target, init) => target.dispatchEvent(new window.KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  function type(el, value) {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(el, value);
    el.dispatchEvent(new window.Event("input", { bubbles: true }));
  }
  const GROUP = "Filter by exam group";
  const CATEGORY = "Filter by category";
  const trigger = (label) => document.querySelector(`button[aria-label="${label}"]`);
  const searchBox = () => document.querySelector('input[aria-label="Search by title or creator"]');
  /** The exams the table lists, by name (the phone list repeats them). */
  const listed = () => [...document.querySelectorAll("table tbody tr td:first-child p[title]")].map((p) => p.getAttribute("title")).sort();
  const loaded = () => waitFor(() => listed().length === EXAMS.length, `all ${EXAMS.length} exams listed`);
  /** "Label count" for a control whose count sits in a tabular-nums span. */
  const labelOf = (el) => {
    const count = el.querySelector(".tabular-nums")?.textContent ?? "";
    const all = text(el);
    return all.slice(0, all.length - count.length).trim();
  };
  const withCount = (el) => `${labelOf(el)} ${el.querySelector(".tabular-nums")?.textContent ?? ""}`.trim();
  const optionEls = () => [...document.querySelectorAll('[role="option"]')];
  const statusButtons = () => [...document.querySelectorAll('[role="group"][aria-label="Publish status"] button')];
  const statusCounts = () => statusButtons().map(withCount);
  const button = (label) => [...document.querySelectorAll("button")].find((b) => text(b) === label);
  const readsOf = (table) => backend.reads.filter((q) => q.table === table).length;
  /** The empty state's advice line. */
  const advice = () => [...document.querySelectorAll("p")].map(text).find((t) => t.startsWith("Try a different"));
  /** Press Refresh, then wait until it has re-read the groups and finished. */
  async function refresh() {
    const before = readsOf("exam_groups");
    const b = document.querySelector('button[aria-label="Refresh data"]');
    assert(b && !b.disabled, "the Refresh button is not ready");
    b.click();
    await waitFor(() => readsOf("exam_groups") === before + 1 && !b.disabled, "Refresh to re-read the groups and finish");
  }
  async function open(label) {
    const el = await waitFor(() => {
      const t = trigger(label);
      return t && !t.disabled ? t : null;
    }, `the "${label}" dropdown, enabled`);
    keydown(el, { key: "Enter" });
    await waitFor(() => optionEls().length > 0, `the "${label}" options`);
  }
  async function optionsOf(label) {
    await open(label);
    const seen = optionEls().map(withCount);
    keydown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => optionEls().length === 0, `the "${label}" dropdown to close`);
    return seen;
  }
  async function choose(label, wanted) {
    await open(label);
    const option = optionEls().find((o) => labelOf(o) === wanted);
    assert(option, `"${wanted}" is not among ${JSON.stringify(optionEls().map(withCount))}`);
    option.click();
    await waitFor(() => optionEls().length === 0, `the "${label}" dropdown to close`);
    await waitFor(() => text(trigger(label)) === wanted, `"${label}" to read "${wanted}"`);
  }
  function openTab(label) {
    const tab = [...document.querySelectorAll('[role="tab"]')].find((t) => text(t) === label);
    assert(tab, `no "${label}" tab`);
    tab.dispatchEvent(new window.MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
  }

  await step("the dropdown lists every group that files an exam, counted, in admin order", async () => {
    mount();
    await loaded();
    const t = trigger(GROUP);
    assert(t && !t.disabled, "the group dropdown is disabled on a migrated database");
    eq(text(t), "All groups", "trigger");
    assert(!t.parentElement.getAttribute("title"), `a usable dropdown claims it needs SQL: ${t.parentElement.getAttribute("title")}`);
    eq(await optionsOf(GROUP), ["All groups 9", "Engineering 3", "Banking & Insurance 1", "SSC 2", "Others 3"], "group options");
    eq(toasts, [], "toasts");
    eq(["exam_categories", "exam_groups", "exam_group_rules"].map(readsOf), [1, 1, 1], "settings reads for one visit");
  });

  await step("a group narrows the list, the status counts and the category options", async () => {
    mount();
    await loaded();
    await choose(GROUP, "Engineering");
    await waitFor(() => listed().length === 3, "Engineering's three exams");
    eq(listed(), ["Advanced Paper", "JEE Mock 1", "JEE Mock 2"], "listed");
    assert(trigger(GROUP).className.includes("text-primary"), "an active group does not highlight its trigger");
    eq(statusCounts(), ["All 3", "Published 2", "Drafts 1"], "status counts");
    eq(await optionsOf(CATEGORY), ["All categories 3", "JEE Advanced 1", "JEE Main 2"], "category options");
    eq(await optionsOf(GROUP), ["All groups 9", "Engineering 3", "Banking & Insurance 1", "SSC 2", "Others 3"], "the chosen group narrowed its own counts");
  });

  await step("a category outside the new group falls back to All categories; one inside stays", async () => {
    mount();
    await loaded();
    await choose(GROUP, "Engineering");
    await choose(CATEGORY, "JEE Main");
    await waitFor(() => listed().length === 2, "JEE Main's two exams");
    await choose(GROUP, "SSC");
    await waitFor(() => text(trigger(CATEGORY)) === "All categories", "the category to fall back to All categories");
    await waitFor(() => listed().length === 2, "SSC's two exams");
    eq(listed(), ["CGL Tier 1", "MTS Set"], "SSC's exams");
    await choose(CATEGORY, "SSC CGL");
    await choose(GROUP, "All groups");
    eq(text(trigger(CATEGORY)), "SSC CGL", "widening to All groups reset a category it still holds");
    eq(listed(), ["CGL Tier 1"], "listed");
  });

  await step("group counts follow search and status, never the group or the category", async () => {
    mount();
    await loaded();
    statusButtons().find((b) => labelOf(b) === "Published").click();
    await choose(CATEGORY, "JEE Main");
    eq(await optionsOf(GROUP), ["All groups 6", "Engineering 2", "Banking & Insurance 1", "SSC 1", "Others 2"], "published, whatever the category");
    type(searchBox(), "mock");
    await waitFor(() => listed().length === 1, "the one published JEE Main mock");
    eq(await optionsOf(GROUP), ["All groups 1", "Engineering 1", "Banking & Insurance 0", "SSC 0", "Others 0"], "a search keeps every group listed, at zero");
  });

  await step("Clear filters resets the group", async () => {
    mount();
    await loaded();
    await choose(GROUP, "Engineering");
    type(searchBox(), "sbi");
    await waitFor(() => document.body.textContent.includes("No exams match these filters"), "the empty state");
    eq(advice(), "Try a different search, group, category or status.", "the empty state's advice");
    (await waitFor(() => button("Clear filters"), "Clear filters")).click();
    await loaded();
    eq(text(trigger(GROUP)), "All groups", "the group survived Clear filters");
  });

  await step("the overview jump resets the group", async () => {
    // The Overview's charts measure 0×0 in jsdom and say so; that is not this suite's business.
    const warn = console.warn;
    console.warn = (...args) => {
      if (!String(args[0]).startsWith("The width(0) and height(0) of chart")) warn(...args);
    };
    try {
      mount();
      await loaded();
      await choose(GROUP, "SSC");
      openTab("Overview");
      (await waitFor(() => button("Manage"), "the library's Manage link")).click();
      await loaded();
      eq(text(trigger(GROUP)), "All groups", "the jump kept a stale group");
    } finally {
      console.warn = warn;
    }
  });

  await step("a database without the migration: the dropdown is disabled and names the SQL; categories work as before", async () => {
    backend.migrated = false;
    mount();
    await loaded();
    const t = trigger(GROUP);
    assert(t.disabled, "the group dropdown is usable without the migration");
    eq(t.parentElement.getAttribute("title"), `Group filter needs ${GROUPS_MIGRATION}`, "the hint");
    eq(text(t), "All groups", "trigger");
    await choose(CATEGORY, "JEE Main");
    eq(listed(), ["JEE Mock 1", "JEE Mock 2"], "the category filter on the flat list");
    eq([readsOf("exam_groups"), readsOf("exam_group_rules")], [1, 1], "settings loads for one visit");
    type(searchBox(), "sbi");
    await waitFor(() => advice(), "the empty state");
    eq(advice(), "Try a different search, category or status.", "advice naming the disabled group dropdown");
    eq(toasts, [], "a database without the migration raised a toast");
  });

  await step("exam rows without exam_category: the dropdown stays disabled rather than filing every exam under Others", async () => {
    backend.examsHaveCategory = false;
    mount();
    await loaded();
    const t = trigger(GROUP);
    assert(t.disabled, "the group dropdown guesses without exam_category");
    eq(t.parentElement.getAttribute("title"), `Group filter needs ${CATEGORY_MIGRATION}`, "the hint");
  });

  await step("Settings: both panels get the whole contract, wired to the page's state", async () => {
    mount("settings");
    await waitFor(() => panels.categories?.groupsKnown && panels.groups?.groupsKnown && panels.groups.loading === false, "both panels, loaded");
    for (const key of ["categories", "groups"]) {
      const p = panels[key];
      eq(Object.keys(p).sort(), Object.keys(CONTRACT).sort(), `the ${key} panel's props`);
      for (const f of ["onCategoriesChange", "onGroupsChange", "onRulesChange"]) assert(typeof p[f] === "function", `${key}.${f} is not a function`);
      eq(p.groups.map((g) => g.name), ["Engineering", "Banking & Insurance", "SSC", "Medical", "Law", "Others"], `${key}.groups: admin order, empty groups included`);
      eq(p.categories.map((c) => [c.name, c.group_id]), CATEGORIES.map((c) => [c.name, c.group_id]), `${key}.categories`);
      eq(p.rules, RULES, `${key}.rules`);
      eq([p.exams.length, p.examCategoriesKnown, p.groupsKnown], [EXAMS.length, true, true], `${key}'s exams and flags`);
    }
    for (const f of ["onCategoriesChange", "onGroupsChange", "onRulesChange"]) {
      assert(panels.categories[f] === panels.groups[f], `the two panels' ${f} write to different state`);
    }
    const order = [...document.querySelectorAll("[data-panel]")].map((el) => el.getAttribute("data-panel"));
    eq(order, ["categories", "groups"], "panel order");
    const years = [...document.querySelectorAll("h2")].find((el) => text(el) === "Paper years");
    assert(years, "the Paper years panel is gone");
    // The left column stacks Categories over Paper years; the taller Groups panel
    // is the right column, so in DOM order it comes after both.
    assert(document.querySelector('[data-panel="categories"]').compareDocumentPosition(years) & window.Node.DOCUMENT_POSITION_FOLLOWING, "Paper years is not below the categories panel");
    assert(years.compareDocumentPosition(document.querySelector('[data-panel="groups"]')) & window.Node.DOCUMENT_POSITION_FOLLOWING, "the groups panel is not the right column (it must follow Paper years in the DOM)");
  });

  await step("Settings without the migration: the panels hear groupsKnown = false and get the flat list", async () => {
    backend.migrated = false;
    mount("settings");
    await waitFor(() => panels.groups && panels.groups.loading === false && panels.groups.categories.length > 0, "the panels, loaded");
    for (const key of ["categories", "groups"]) {
      const p = panels[key];
      eq([p.groupsKnown, p.groups, p.rules], [false, [], []], `${key}: groups before the migration`);
      eq(p.categories.map((c) => c.name), CATEGORIES.map((c) => c.name), `${key}: the flat category list`);
    }
  });

  await step("a category moved in Settings re-files its exams in the Exams tab, with no refetch", async () => {
    mount("settings");
    await waitFor(() => panels.categories?.groupsKnown && panels.categories.loading === false, "the categories panel, loaded");
    const reads = backend.reads.length;
    const { categories, onCategoriesChange } = panels.categories;
    onCategoriesChange(categories.map((c) => (c.name === "SBI PO" ? { ...c, group_id: "g-ssc" } : c)));
    openTab("Exams");
    await loaded();
    eq(await optionsOf(GROUP), ["All groups 9", "Engineering 3", "SSC 3", "Others 3"], "after SBI PO moved to SSC");
    eq(backend.reads.length, reads, "the move refetched");
  });

  await step("a group deleted in Settings leaves the dropdown, and a filter on it falls back to All groups", async () => {
    mount();
    await loaded();
    await choose(GROUP, "Engineering");
    await waitFor(() => listed().length === 3, "Engineering's exams");
    openTab("Settings");
    await waitFor(() => panels.groups, "the groups panel");
    const { groups, onGroupsChange, categories, onCategoriesChange } = panels.groups;
    // What deleteExamGroup reports: the group is gone and its categories are in Others.
    onCategoriesChange(categories.map((c) => (c.group_id === "g-eng" ? { ...c, group_id: "g-others" } : c)));
    onGroupsChange(groups.filter((g) => g.id !== "g-eng"));
    openTab("Exams");
    await loaded();
    eq(text(trigger(GROUP)), "All groups", "the deleted group stayed selected");
    eq(await optionsOf(GROUP), ["All groups 9", "Banking & Insurance 1", "SSC 2", "Others 6"], "after the delete");
  });

  await step("Refresh re-reads the groups: a choice that still holds survives it, one it empties falls back", async () => {
    mount();
    await loaded();
    await choose(GROUP, "Engineering");
    await choose(CATEGORY, "JEE Main");
    await waitFor(() => listed().length === 2, "JEE Main's two exams");
    await refresh();
    eq([text(trigger(GROUP)), text(trigger(CATEGORY))], ["Engineering", "JEE Main"], "the choice after a refresh");
    eq(listed(), ["JEE Mock 1", "JEE Mock 2"], "listed after a refresh");
    // Meanwhile every Engineering exam was re-filed under SBI PO.
    backend.exams = backend.exams.map((e) => (["e1", "e2", "e3"].includes(e.id) ? { ...e, exam_category: "SBI PO" } : e));
    await refresh();
    await waitFor(() => text(trigger(GROUP)) === "All groups" && text(trigger(CATEGORY)) === "All categories", "both filters to fall back");
    await loaded();
    eq(await optionsOf(GROUP), ["All groups 9", "Banking & Insurance 4", "SSC 2", "Others 3"], "group options after the refresh");
  });

  await step("sign-out forgets the groups: a failed load at the next sign-in shows none of the last session's", async () => {
    mount();
    await loaded();
    await choose(GROUP, "Engineering");
    (await waitFor(() => document.querySelector('button[aria-label="Sign out"]'), "Sign out")).click();
    await waitFor(() => document.getElementById("admin-id"), "the sign-in form");
    backend.settingsDown = true;
    // The page logs the failed load; that is the point of this step, not noise to show.
    const error = console.error;
    console.error = (...args) => {
      if (!String(args[0]).startsWith("Error fetching categories")) error(...args);
    };
    try {
      (await waitFor(() => button("Sign in"), "Sign in")).click();
      await loaded();
    } finally {
      console.error = error;
    }
    const t = trigger(GROUP);
    assert(t.disabled, "the group dropdown offers the last session's groups");
    eq(text(t), "All groups", "the last session's group is still chosen");
    assert(toasts.some(([kind, message]) => kind === "error" && message === "Failed to load categories"), `the failed load went unsaid: ${JSON.stringify(toasts)}`);
    openTab("Settings");
    await waitFor(() => panels.categories && panels.groups, "both panels");
    for (const key of ["categories", "groups"]) {
      const p = panels[key];
      eq([p.categories, p.groups, p.rules, p.groupsKnown], [[], [], [], null], `${key}: what the last session left — or a claim about the migration the failed load cannot make`);
    }
    eq(t.parentElement.getAttribute("title"), null, "the disabled dropdown blames a migration for a load that merely failed");
  });

  await step("the panels get the page's own state, not a fresh copy per render", async () => {
    mount("settings");
    await waitFor(() => panels.categories?.groupsKnown && panels.groups?.groupsKnown && panels.groups.loading === false, "both panels, loaded");
    const first = { categories: panels.categories, groups: panels.groups };
    // Typing a year re-renders the page, and both panels with it.
    type(document.getElementById("paper-year-max"), "2031");
    await waitFor(() => panels.categories !== first.categories && panels.groups !== first.groups, "both panels to render again");
    for (const key of ["categories", "groups"]) {
      for (const prop of ["categories", "groups", "rules", "exams", "onCategoriesChange", "onGroupsChange", "onRulesChange"]) {
        assert(panels[key][prop] === first[key][prop], `${key}.${prop} is a new value on every render`);
      }
    }
  });
}
