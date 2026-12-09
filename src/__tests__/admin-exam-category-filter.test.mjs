/**
 * THE ADMIN EXAMS LIST FILTERS BY CATEGORY
 *
 * Run with: node src/__tests__/admin-exam-category-filter.test.mjs
 *
 * admin_get_all_exams returned no exam_category, and the console cannot read
 * the column itself — RLS hides other creators' drafts from a direct select.
 * 20261130000000 appends the column; the console adds a category dropdown
 * beside the search.
 *
 * Pinned:
 *
 *   SQL        the newest definition returns exam_category and still returns a
 *              table (so fetchAllRows keeps paging it). All three Exams-tab
 *              RPCs (list, publish toggle, preview) admit exactly the admin
 *              accounts the rest of the console admits, and the two copied
 *              forward change nothing but that gate.
 *   GROUPING   the real helpers, compiled from the page: spacing and case are
 *              one category, blanks are "No category", no category name can
 *              collide with the sentinels.
 *   OPTIONS    every category any exam carries is an option, counted over the
 *              in-scope exams only; Settings' spelling labels it.
 *   WIRING     each control's counts skip only its own filter; an unpasted
 *              migration disables the dropdown instead of filing every exam
 *              under "No category"; Clear filters and the overview jump reset it.
 */

import { readFileSync, readdirSync } from "fs";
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

// CRLF on a Windows checkout; every pattern below is written for LF.
const read = (path) => readFileSync(resolve(ROOT, path), "utf-8").replace(/\r\n/g, "\n");
const ADMIN = read("src/pages/AdminDashboard.tsx");
const MIGRATIONS = resolve(ROOT, "supabase/migrations");
const MIGRATION_FILE = "20261130000000_admin_exams_category.sql";

/** Every migration that (re)defines a function, oldest first. */
function definitions(name) {
  const pattern = new RegExp(`create\\s+or\\s+replace\\s+function\\s+(public\\.)?${name}\\s*\\(`, "i");
  return readdirSync(MIGRATIONS)
    .filter(f => f.endsWith(".sql"))
    .sort()
    .flatMap(file => {
      const sql = read(`supabase/migrations/${file}`);
      const match = pattern.exec(sql);
      if (!match) return [];
      const end = sql.indexOf("$$;", match.index);
      return [{ file, sql, body: sql.slice(match.index, end) }];
    });
}

const gateOf = (body) => (/if\s+auth\.jwt\(\)\s*->>\s*'email'\s+not\s+in\s*\(([^)]*)\)/i.exec(body)?.[1] ?? "")
  .split(",").map(s => s.trim().toLowerCase()).sort().join(",");

console.log("\nTHE ADMIN EXAMS LIST FILTERS BY CATEGORY\n");
console.log("1. sql");

const latest = definitions("admin_get_all_exams").at(-1);

await test("the newest admin_get_all_exams is this migration's", () => {
  assert(latest?.file === MIGRATION_FILE, `newest definition is ${latest?.file} — a later rewrite must carry exam_category forward`);
});

await test("it returns exam_category and is still a table", () => {
  assert(/returns\s+table\s*\([^)]*\bexam_category\s+text/is.test(latest.body), "exam_category is not in RETURNS TABLE");
  assert(/\be\.exam_category\b/.test(latest.body), "the SELECT does not read e.exam_category");
});

await test("the return type changed, so the old function is dropped first", () => {
  const drop = latest.sql.search(/drop\s+function\s+if\s+exists\s+public\.admin_get_all_exams\(\)/i);
  const create = latest.sql.search(/create\s+or\s+replace\s+function\s+public\.admin_get_all_exams\(/i);
  assert(drop !== -1 && drop < create, "CREATE OR REPLACE cannot change a RETURNS TABLE shape without a DROP before it");
});

// Asked for on 2026-11-30: admin@mocksetu.in signs in to the console, so the
// Exams tab must work for it too. The reference gate is the newest admin RPC's
// (admin_get_all_users), so the tab cannot drift from the rest of the console.
const EXAMS_TAB_RPCS = ["admin_get_all_exams", "admin_update_exam_status", "admin_get_exam_preview"];
const consoleGate = gateOf(definitions("admin_get_all_users").at(-1).body);

await test("the console's reference gate admits both admin accounts", () => {
  assert(
    consoleGate === "'abarnwal3008@mocksetu.in','admin@mocksetu.in'",
    `admin_get_all_users' gate is (${consoleGate}) — if the admin list changed on purpose, update this test and the Exams tab together`
  );
});

for (const fn of EXAMS_TAB_RPCS) {
  await test(`${fn}: newest definition is this migration's, with the console's gate`, () => {
    const def = definitions(fn).at(-1);
    assert(def?.file === MIGRATION_FILE, `newest ${fn} is ${def?.file} — this migration's gate change is not the one the database runs`);
    const gate = gateOf(def.body);
    assert(gate === consoleGate, `${fn} admits (${gate}), the rest of the console (${consoleGate}) — one admin would get "Access Denied" on this tab`);
    assert(/security\s+definer/i.test(def.body), `${fn} without SECURITY DEFINER runs under RLS and misses other creators' exams`);
  });
}

await test("the copied-forward bodies are unchanged apart from the gate", () => {
  const strip = (body) => body
    .replace(/--[^\n]*/g, "")
    .replace(/if\s+auth\.jwt\(\)\s*->>\s*'email'\s+not\s+in\s*\([^)]*\)/i, "")
    .replace(/public\./g, "")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .trim();
  for (const fn of ["admin_update_exam_status", "admin_get_exam_preview"]) {
    const defs = definitions(fn);
    const [before, after] = [defs.at(-2), defs.at(-1)];
    assert(before, `no earlier ${fn} to compare against`);
    assert(strip(before.body) === strip(after.body), `${fn} changed beyond its gate (${before.file} → ${after.file})`);
  }
});

await test("the console names the same migration it needs", () => {
  assert(ADMIN.includes(`const EXAM_CATEGORY_MIGRATION = "${MIGRATION_FILE}"`), "EXAM_CATEGORY_MIGRATION does not name the migration file");
});

console.log("\n2. grouping and options (the page's own helpers)");

let transformSync;
try {
  ({ transformSync } = require("esbuild"));
} catch (e) {
  console.log(`  ⏭  ${e?.message?.split("\n")[0] ?? e} — skipping (needs esbuild)`);
}

if (transformSync) {
  const start = ADMIN.indexOf("// ─── Exam filters");
  const end = ADMIN.indexOf("// ─── Presentational pieces");
  assert(start !== -1 && end > start, "could not find the exam filter helpers in AdminDashboard.tsx");
  const js = transformSync(
    ADMIN.slice(start, end) +
      "\nreturn { ALL_CATEGORIES, NO_CATEGORY, examCategoryValue, matchesExamCategory, matchesExamStatus, buildExamCategoryOptions };",
    { loader: "ts" }
  ).code;
  const h = new Function(js)();

  await test("spacing and case are one category", () => {
    const a = h.examCategoryValue({ exam_category: "JEE Main" });
    assert(a === h.examCategoryValue({ exam_category: "  jee   MAIN " }), "case or spacing split one category in two");
    assert(a !== h.examCategoryValue({ exam_category: "JEE Advanced" }), "two categories collapsed into one");
  });

  await test("missing, empty and blank are all 'No category'", () => {
    for (const exam_category of [null, undefined, "", "   "]) {
      assert(h.examCategoryValue({ exam_category }) === h.NO_CATEGORY, `${JSON.stringify(exam_category)} is not "No category"`);
    }
  });

  await test("a category literally named 'all' or 'none' cannot pose as a sentinel", () => {
    assert(h.examCategoryValue({ exam_category: "all" }) !== h.ALL_CATEGORIES, "'all' collides with All categories");
    assert(h.examCategoryValue({ exam_category: "none" }) !== h.NO_CATEGORY, "'none' collides with No category");
  });

  await test("matchers: All matches everything; status splits published from drafts", () => {
    const pub = { is_published: true, exam_category: "SSC" };
    const draft = { is_published: false, exam_category: null };
    assert(h.matchesExamCategory(pub, h.ALL_CATEGORIES) && h.matchesExamCategory(draft, h.ALL_CATEGORIES), "All categories hid an exam");
    assert(h.matchesExamCategory(draft, h.NO_CATEGORY) && !h.matchesExamCategory(pub, h.NO_CATEGORY), "No category matched wrongly");
    assert(h.matchesExamStatus(pub, "published") && !h.matchesExamStatus(draft, "published"), "published filter wrong");
    assert(h.matchesExamStatus(draft, "unpublished") && !h.matchesExamStatus(pub, "unpublished"), "drafts filter wrong");
    assert(h.matchesExamStatus({}, "unpublished"), "a missing is_published is a draft, as everywhere else on the page");
  });

  const exams = [
    { id: 1, exam_category: "SSC CGL" },
    { id: 2, exam_category: "ssc  cgl" },
    { id: 3, exam_category: "JEE Main" },
    { id: 4, exam_category: null },
    { id: 5, exam_category: "Banking" },
    { id: 6, exam_category: "Retired Category" },
  ];

  await test("one option per category any exam carries, alphabetical, No category last", () => {
    const options = h.buildExamCategoryOptions(exams, exams, []);
    const labels = options.map(o => o.label);
    assert(
      JSON.stringify(labels) === JSON.stringify(["Banking", "JEE Main", "Retired Category", "SSC CGL", "No category"]),
      `got ${JSON.stringify(labels)}`
    );
    assert(options.find(o => o.label === "SSC CGL").count === 2, "the two spellings of SSC CGL were not counted together");
  });

  await test("counts come from the in-scope exams; out-of-scope categories stay listed at zero", () => {
    const inScope = exams.filter(e => e.id === 3 || e.id === 4);
    const options = h.buildExamCategoryOptions(exams, inScope, []);
    assert(options.length === 5, "an option vanished because nothing in scope carries it");
    const count = (label) => options.find(o => o.label === label).count;
    assert(count("JEE Main") === 1 && count("No category") === 1 && count("SSC CGL") === 0 && count("Banking") === 0, JSON.stringify(options));
    assert(options.reduce((n, o) => n + o.count, 0) === inScope.length, "counts do not add up to the in-scope total — the All count would be wrong");
  });

  await test("Settings' spelling labels a category; one removed from Settings keeps its exams' spelling", () => {
    const options = h.buildExamCategoryOptions(exams, exams, [{ name: "SSC CGL (Tier 1)" }, { name: "jee main" }]);
    const labels = options.map(o => o.label);
    assert(labels.includes("jee main"), `Settings' spelling did not win: ${JSON.stringify(labels)}`);
    assert(labels.includes("Retired Category"), "a category no longer in Settings lost its option");
  });

  await test("no exams without a category means no 'No category' option", () => {
    const options = h.buildExamCategoryOptions([{ exam_category: "SSC" }], [{ exam_category: "SSC" }], []);
    assert(!options.some(o => o.value === h.NO_CATEGORY), "an empty No category option is noise");
  });
}

console.log("\n3. wiring");

await test("status counts apply the category filter, not the status one", () => {
  const block = ADMIN.slice(ADMIN.indexOf("const examStatusCounts = useMemo"), ADMIN.indexOf("const examCategoriesKnown"));
  assert(/matchesExamCategory\(e, examCategory\)/.test(block), "status counts ignore the chosen category");
  assert(!/matchesExamStatus/.test(block), "status counts are filtered by status — every pill would show the active one's count");
});

await test("category counts apply the status filter, not the category one", () => {
  const block = ADMIN.slice(ADMIN.indexOf("const examCategoryOptions = useMemo"), ADMIN.indexOf("const filteredExams = useMemo"));
  assert(/buildExamCategoryOptions\(exams, examsInScope\.filter\(e => matchesExamStatus\(e, filter\)\)/.test(block), "category counts are not taken over search + status");
});

await test("the list applies both filters", () => {
  const block = ADMIN.slice(ADMIN.indexOf("const filteredExams = useMemo"), ADMIN.indexOf("const toggleExamSort"));
  assert(/matchesExamStatus\(e, filter\) && matchesExamCategory\(e, examCategory\)/.test(block), "filteredExams misses a filter");
  // completionStats may follow: the completed / avg. time sorts read it.
  assert(/\[examsInScope, filter, examCategory, examSortField, examSortOrder(, completionStats)?\]/.test(block), "filteredExams does not recompute when the category changes");
});

await test("until the migration is pasted, the dropdown is disabled rather than guessing", () => {
  assert(/const examCategoriesKnown = useMemo\(\(\) => exams\.some\(e => 'exam_category' in e\)/.test(ADMIN), "a missing key must mean unknown, not 'No category'");
  assert(/disabled=\{!examCategoriesKnown\}/.test(ADMIN), "the dropdown is usable before the column exists");
  assert(/examCategoriesKnown\s*\n?\s*\? buildExamCategoryOptions/.test(ADMIN), "options are built from rows that have no category key");
});

await test("a new category starts from page one", () => {
  assert(/setExamPage\(0\);\s*\}, \[examSearch, filter, examCategory, examSortField, examSortOrder\]\)/.test(ADMIN), "changing category keeps a page index that may no longer exist");
});

await test("Clear filters and the overview jump both reset the category", () => {
  assert(/setFilter\('all'\); setExamCategory\(ALL_CATEGORIES\);/.test(ADMIN), "Clear filters leaves the category set");
  assert(/examCategory !== ALL_CATEGORIES \?/.test(ADMIN), "the empty state does not count the category as an active filter");
  const jump = ADMIN.slice(ADMIN.indexOf("const showExams"), ADMIN.indexOf("const changeUserPage"));
  assert(/setExamCategory\(ALL_CATEGORIES\)/.test(jump), "jumping from an overview figure keeps a stale category, so the list disagrees with the figure");
});

console.log("\n" + "-".repeat(60));
console.log(`  ${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  - ${f.name}\n    ${f.error}`);
  console.log("-".repeat(60));
  process.exit(1);
}
console.log("-".repeat(60) + "\n");
