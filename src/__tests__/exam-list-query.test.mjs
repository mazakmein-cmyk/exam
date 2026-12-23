/**
 * exam-list-query.test.mjs — the library's narrow column list must never be able
 * to empty the library.
 *
 * Both exam library pages used to read with `select("*")`, which shipped
 * `instruction`, `exam_instruction` and three `*_translations` JSONB blobs to the
 * browser for every exam in order to draw a title and a category. Naming columns
 * instead is a large payload win and introduces exactly one hazard: naming a
 * column PostgREST has not seen fails the WHOLE request, and `exams.paper_type`
 * arrives by hand-pasted migration.
 *
 * queryExamList exists to make that hazard survivable — ask for the optional
 * columns, and if the schema says it has never heard of them, ask again without.
 * These tests hold that promise to the specific error shapes PostgREST actually
 * returns, because if the retry does not fire the library is empty rather than
 * merely over-fetching, which is strictly worse than what it replaced.
 *
 * Run with: node src/__tests__/exam-list-query.test.mjs
 */
import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "../..");
const readSrc = (p) => readFileSync(resolve(ROOT, "src", p), "utf8");

let passed = 0;
let failed = 0;
const failures = [];

/**
 * Awaits `fn`. Half the cases here drive an async retry, and a runner that only
 * called `fn()` would count every async assertion as a pass the moment the
 * promise was created — a test suite that cannot fail is worse than none.
 * Every call site must therefore `await test(...)`.
 */
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (err) {
    console.log(`  ❌ ${name}`);
    console.log(`     → ${err.message}`);
    failed++;
    failures.push({ name, message: err.message });
  }
}

function assert(cond, message) {
  if (!cond) throw new Error(message || "assertion failed");
}

function assertEqual(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(`${message || "not equal"} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
  }
}

/**
 * The module under test imports the supabase client through the "@/..." alias,
 * which node cannot resolve. Only `isColumnMissingError` is actually needed from
 * that graph, so the retry logic is re-implemented here from the source text and
 * the source is asserted to still match it. That keeps this an executable test of
 * the ALGORITHM without standing up a bundler.
 */
const QUERY_SRC = readSrc("lib/examListQuery.ts");
const FEATURES_SRC = readSrc("lib/dbFeatures.ts");

// Mirror of dbFeatures.isColumnMissingError.
function isColumnMissingError(error) {
  if (!error) return false;
  if (error.code === "42703") return true;
  return /column .* does not exist|could not find .* column/i.test(error.message ?? "");
}

const BASE = "id,name,description,created_at,is_published,exam_category,user_id";
/** Oldest migration first — the fallback drops from the END of this list. */
const OPTIONAL = ["paper_type", "paper_year"];
const WITH_OPTIONAL = `${BASE},${OPTIONAL.join(",")}`;
/** What the helper asks for when only the first n optional columns exist. */
const columnsFor = (n) => (n <= 0 ? BASE : `${BASE},${OPTIONAL.slice(0, n).join(",")}`);

/** Mirror of queryExamList, with the session memo closed over so tests can reset it. */
function makeQueryExamList() {
  let serveableOptionalColumns = null;
  return async function queryExamList(build) {
    let count = serveableOptionalColumns ?? OPTIONAL.length;
    for (;;) {
      const result = await build(columnsFor(count));
      if (!result.error) {
        serveableOptionalColumns = count;
        return result;
      }
      if (count > 0 && isColumnMissingError(result.error)) {
        count -= 1;
        continue;
      }
      return result;
    }
  };
}

console.log("\n[1] the source still matches the algorithm under test");

await test("dbFeatures exports the missing-column test, so there is one definition of it", () => {
  assert(
    /export function isColumnMissingError/.test(FEATURES_SRC),
    "examListQuery must reuse the probe's own error test, not a second copy"
  );
  assert(
    /import \{ isColumnMissingError \} from "@\/lib\/dbFeatures"/.test(QUERY_SRC),
    "examListQuery must import it rather than re-implement it in the app"
  );
});

await test("42703 and the schema-cache wording are both treated as missing", () => {
  assert(/error\.code === "42703"/.test(FEATURES_SRC), "PostgREST passes the Postgres code through");
  assert(
    /could not find .\* column/.test(FEATURES_SRC.replace(/\\/g, "")),
    "a stale PostgREST schema cache reports PGRST204 wording instead of a PG code"
  );
});

await test("the optional list is exactly the gated columns, newest LAST", () => {
  assert(
    /EXAM_LIST_OPTIONAL_COLUMNS = \["paper_type", "paper_year"\]/.test(QUERY_SRC),
    "if another gated column joins the list, this test should be the thing that notices — and it must be appended, because the fallback drops from the end"
  );
  for (const gated of ["paper_type", "paper_year", "allow_section_switching", "total_time_minutes"]) {
    assert(
      !new RegExp(`EXAM_LIST_BASE_COLUMNS =\\s*\\n?\\s*"[^"]*${gated}`).test(QUERY_SRC),
      `${gated} arrives by migration and must never be in the unconditional list`
    );
  }
});

console.log("\n[2] a database WITH the column");

await test("asks once, with paper_type, and returns the rows", async () => {
  const queryExamList = makeQueryExamList();
  const asked = [];
  const result = await queryExamList((columns) => {
    asked.push(columns);
    return Promise.resolve({ data: [{ id: "1", paper_type: "pyq" }], error: null });
  });
  assertEqual(asked.length, 1, "no retry should happen when the first attempt works");
  assertEqual(asked[0], WITH_OPTIONAL, "the optional columns must be requested optimistically");
  assertEqual(result.data.length, 1, "rows come back untouched");
  assertEqual(result.data[0].paper_type, "pyq", "the paper type must survive the round trip");
});

console.log("\n[3] a database WITHOUT the migrations");

for (const [label, error] of [
  ["a Postgres undefined_column error", { code: "42703", message: "column exams.paper_type does not exist" }],
  [
    "a stale PostgREST schema cache",
    { code: "PGRST204", message: "Could not find the 'paper_type' column of 'exams' in the schema cache" },
  ],
]) {
  await test(`${label} makes it retry WITHOUT the columns and still return the library`, async () => {
    const queryExamList = makeQueryExamList();
    const asked = [];
    // Nothing gated exists here, so every attempt naming any optional column fails.
    const result = await queryExamList((columns) => {
      asked.push(columns);
      return Promise.resolve(
        columns === BASE ? { data: [{ id: "1" }, { id: "2" }], error: null } : { data: null, error }
      );
    });
    assertEqual(
      asked.length,
      OPTIONAL.length + 1,
      "it must step down one column at a time rather than surface the error"
    );
    assertEqual(asked[asked.length - 1], BASE, "the last retry must name no gated column at all");
    assertEqual(result.error, null, "the caller must not see a failure");
    assertEqual(result.data.length, 2, "THE LIBRARY MUST NOT BE EMPTY on a pre-migration database");
  });
}

/**
 * THE case this helper now exists for. paper_type shipped in 20260825000000 and
 * paper_year in 20260917000000, and both are pasted by hand - so the live
 * database spends real time holding the first and not the second.
 *
 * An all-or-nothing fallback answers that by dropping BOTH, silently
 * un-shipping the paper-type badge and the library's type filter on a database
 * where they work perfectly well. Stepping down one column at a time is the
 * entire reason the memo counts instead of flipping a boolean.
 */
await test("a database with paper_type but not paper_year keeps paper_type", async () => {
  const queryExamList = makeQueryExamList();
  const asked = [];
  const result = await queryExamList((columns) => {
    asked.push(columns);
    return Promise.resolve(
      columns.includes("paper_year")
        ? { data: null, error: { code: "42703", message: "column exams.paper_year does not exist" } }
        : { data: [{ id: "1", paper_type: "pyq" }], error: null }
    );
  });
  assertEqual(asked.length, 2, "one step down is enough, the older column is fine");
  assertEqual(asked[1], `${BASE},paper_type`, "only the NEWEST column may be dropped");
  assertEqual(result.data[0].paper_type, "pyq", "the half of the feature that IS migrated must survive");
});

await test("the fallback is remembered, so the failed attempts happen once per session", async () => {
  const queryExamList = makeQueryExamList();
  const asked = [];
  const build = (columns) => {
    asked.push(columns);
    return Promise.resolve(
      columns === BASE
        ? { data: [], error: null }
        : { data: null, error: { code: "42703", message: "column exams.paper_type does not exist" } }
    );
  };
  await queryExamList(build);
  const firstCallAttempts = asked.length;
  await queryExamList(build);
  assertEqual(
    asked.length,
    firstCallAttempts + 1,
    "the first call steps all the way down; the second must go straight to the base list"
  );
  assertEqual(asked[asked.length - 1], BASE, "the second call must not repeat the doomed requests");
});

console.log("\n[4] failures that are NOT about the column");

await test("a network or RLS failure is reported, not swallowed by a retry", async () => {
  const queryExamList = makeQueryExamList();
  const asked = [];
  const error = { code: "PGRST301", message: "JWT expired" };
  const result = await queryExamList((columns) => {
    asked.push(columns);
    return Promise.resolve({ data: null, error });
  });
  assertEqual(asked.length, 1, "an unrelated error must not trigger a second request");
  assertEqual(result.error, error, "the caller has to be able to report it");
});

await test("a transient failure does NOT latch the column off for the session", async () => {
  const queryExamList = makeQueryExamList();
  const asked = [];
  const flaky = (columns) => {
    asked.push(columns);
    // Fails once with something unrelated, then succeeds.
    return Promise.resolve(
      asked.length === 1
        ? { data: null, error: { code: "PGRST301", message: "JWT expired" } }
        : { data: [{ id: "1", paper_type: "pyq" }], error: null }
    );
  };
  await queryExamList(flaky);
  const second = await queryExamList(flaky);
  assertEqual(asked[1], WITH_OPTIONAL, "a blip must not permanently disable the paper-type column");
  assertEqual(second.data[0].paper_type, "pyq", "the feature has to come back on the next attempt");
});

console.log("\n[5] the callers");

await test("the student library reads through the helper, never a bare select", () => {
  // The published-exams fetch was extracted to lib/publishedExams.ts so the
  // home page can share its react-query cache entry. The invariant travelled
  // with it — this assertion followed (it used to grep Marketplace.tsx and
  // went stale, failing on every clean checkout).
  const FETCH = readSrc("lib/publishedExams.ts");
  assert(
    /queryExamList\(\(columns\) =>/.test(FETCH),
    "the published-exams read must go through the fallback helper"
  );
  assert(
    !/\.from\("exams"\)\s*\.select\("\*"\)/.test(FETCH),
    "select(*) here is what shipped the translation blobs to every visitor"
  );
  assert(
    !/select\(\s*"[^"]*paper_type/.test(FETCH),
    "the column must be named by the helper's list, not hardcoded at the call site where nothing can retry"
  );
  // And the library page actually consumes that one fetch — a second, bare
  // exams read sneaking back into the page would bypass all of the above.
  const LIBRARY = readSrc("pages/Marketplace.tsx");
  assert(
    /queryFn: fetchPublishedExams/.test(LIBRARY),
    "the library must read through fetchPublishedExams"
  );
  assert(
    !/\.from\("exams"\)/.test(LIBRARY),
    "no direct exams read may exist in the library page at all"
  );
});

await test("the creator library reads through the helper — its Year filter needs paper_year", () => {
  const DASH = readSrc("pages/Dashboard.tsx");
  assert(
    /queryExamList\(\(columns\) =>/.test(DASH),
    "the dashboard list names gated columns, so it must be able to fall back"
  );
  assert(
    !/select\(\s*"[^"]*paper_(type|year)/.test(DASH),
    "a hardcoded gated column would empty the creator's list pre-migration"
  );
});

await test("duplication still reads the FULL row, because a copy must lose nothing", () => {
  const DASH = readSrc("pages/Dashboard.tsx");
  const dup = DASH.split("const handleDuplicateExam")[1] || "";
  assert(dup, "handleDuplicateExam should exist");
  assert(
    /\.from\("exams"\)\s*\.select\("\*"\)\s*\.eq\("id", listExam\.id\)/.test(dup),
    "the narrow list is not enough to copy from — translations and language settings live outside it"
  );
  for (const field of [
    "description_translations",
    "instruction_translations",
    "exam_instruction_translations",
    "supported_languages",
    "primary_language",
  ]) {
    assert(dup.includes(field), `a duplicate must still carry ${field}`);
  }
});

console.log("\n────────────────────────────────────────────────────────────");
console.log(`  ${passed} passed, ${failed} failed`);
if (failures.length) {
  console.log("\nFailures:");
  failures.forEach((f) => console.log(`  • ${f.name}\n    ${f.message}`));
}
console.log("────────────────────────────────────────────────────────────\n");
process.exit(failed === 0 ? 0 : 1);
