/**
 * EXAM GROUPS — THE SQL IS EXECUTED HERE, NOT READ
 *
 * Run with: node src/__tests__/exam-groups-db.test.mjs
 *
 * Boots a real Postgres (PGlite, WebAssembly) with Supabase's roles and default
 * privileges (helpers/pgliteHarness.mjs), applies the real
 *
 *     supabase/migrations/20260727000000_exam_categories.sql   once — the table,
 *         its 17 starting categories and the one-argument admin_add_exam_category
 *         production has today
 *     supabase/migrations/20261202000000_exam_groups.sql       twice
 *
 * and then USES what the second file installs.
 *
 * WHAT IT PINS
 *   [1] both pastes apply and report themselves; the second changes nothing
 *   [2] the starting groups and rules, exactly as the file writes them
 *   [3] the trigger files every insert by the rules, else under Others
 *   [4] admin_add_exam_category: with a group, without one, idempotent
 *   [5] rules: add (normalised, creates its group, moves only the unfiled), repoint, delete
 *   [6] groups: add, rename, move a category, reorder, delete (and its Undo payload)
 *   [7] refile
 *   [8] who may call what — every function, both directions — and who may write the tables
 *   [9] the closing self-check catches what it claims to; a re-paste repairs what it owns
 *  [10] what a re-paste must not undo, and what admin_add_exam_group returns
 *       (reported here as known defects first; the migration has them now)
 *  [11] "Others" is one row, found one way, and put back when it is gone —
 *       deleted by hand, renamed by hand, re-made in the console; and
 *       exam_group_ensure when another caller makes the same group first
 *
 * A check of correct behaviour the migration does not have yet goes in as
 * knownDefect(): it prints ⚠ and is reported, but does not fail the run. When
 * it starts passing it says so — then turn it into a plain test().
 *
 * WHAT IT CANNOT PIN
 * PGlite is PostgreSQL 19; the floor this project writes for is 15. Newer syntax
 * passes here silently (exam-groups-sql.test.mjs refuses it by name). And it is
 * one connection: two admins adding the same group at the same moment is not raced.
 *
 * PGlite is optional (it is not in package.json). Without it this file prints
 * one SKIP line and exits 0:   npm i --no-save @electric-sql/pglite
 */

import { createHarness, readMigration } from "./helpers/pgliteHarness.mjs";

const MIGRATION = "20261202000000_exam_groups.sql";
const CATEGORIES_MIGRATION = "20260727000000_exam_categories.sql";
const MIGRATION_SQL = readMigration(MIGRATION);

let passed = 0;
let failed = 0;
const failures = [];
const knownDefects = [];

// Async on purpose, and every call site awaits it: a runner that only calls
// fn() counts every rejected promise as a pass.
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

/** See [10] in the header. `where` says which line of the migration is at fault. */
async function knownDefect(name, where, fn) {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
    console.log("     (this was a KNOWN DEFECT and it passes now — make it a plain test())");
    passed++;
  } catch (e) {
    console.log(`  ⚠️  KNOWN DEFECT — ${name}`);
    console.log(`     → ${e?.message ?? e}`);
    console.log(`     → at: ${where}`);
    knownDefects.push({ name, error: e?.message ?? String(e), where });
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message || "Assertion failed");
}

// jsonb stores object keys in its own order, so objects are compared with their
// keys sorted; arrays keep their order.
const canonical = (v) =>
  Array.isArray(v)
    ? v.map(canonical)
    : v && typeof v === "object" && !(v instanceof Date)
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]))
      : v;

function eq(actual, expected, message) {
  const a = JSON.stringify(canonical(actual));
  const b = JSON.stringify(canonical(expected));
  if (a !== b) throw new Error(`${message || "Mismatch"}\n       got:  ${a}\n       want: ${b}`);
}

/** fn must reject with a message matching `pattern`; resolves to the error. */
async function rejects(fn, pattern, message) {
  let value;
  try {
    value = await fn();
  } catch (e) {
    if (!pattern.test(String(e?.message ?? e))) {
      throw new Error(`${message || "wrong error"} — got: ${e?.message ?? e}`);
    }
    return e;
  }
  throw new Error(`${message || "expected an error"} — but it succeeded with ${JSON.stringify(value)}`);
}

const sorted = (list) => [...list].sort();
const NOBODY = "00000000-0000-0000-0000-000000000000";

console.log("\nEXAM GROUPS — THE SQL, EXECUTED\n");

const bootStarted = Date.now();
// Exits 0 with the SKIP line when PGlite is missing.
const h = await createHarness({ migrations: [CATEGORIES_MIGRATION] });

// ─── shorthands ──────────────────────────────────────────────────────────────
const own = (sql, params) => h.asOwner(() => h.query(sql, params));
const ownOne = (sql, params) => h.asOwner(() => h.one(sql, params));
const ownValue = (sql, params) => h.asOwner(() => h.value(sql, params));
const count = (table, where = "true", params = []) => ownValue(`select count(*)::int from ${table} where ${where}`, params);
/** An admin RPC that returns a scalar, jsonb or void. */
const adm = (name, args) => h.asAdmin(() => h.rpc(name, args));
/** An admin RPC that returns one table row (public.exam_groups / public.exam_categories). */
const admRow = async (name, args) => (await h.asAdmin(() => h.rpcRows(name, args)))[0];
const groupId = (name) => ownValue("select id from public.exam_groups where name = $1", [name]);
const groupOf = (category) =>
  ownValue(
    "select g.name from public.exam_categories c left join public.exam_groups g on g.id = c.group_id where c.name = $1",
    [category]
  );
const categoryId = (name) => ownValue("select id from public.exam_categories where name = $1", [name]);
/** A bare INSERT, as the SQL editor (the owner) would write it. */
const insertCategory = (name, group = null) =>
  ownValue("insert into public.exam_categories (name, group_id) values ($1, $2) returning id", [name, group]);
const signaturesOf = (name) =>
  own(
    `select pg_get_function_arguments(p.oid) as args
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = $1 order by 1`,
    [name]
  ).then((rows) => rows.map((r) => r.args));

/** Every row of the three tables, as text — equal snapshots mean nothing changed. */
async function snapshot() {
  return JSON.stringify({
    groups: await own("select id::text, name, slug, sort_order, is_system from public.exam_groups order by id"),
    rules: await own("select id::text, keyword, group_id::text from public.exam_group_rules order by id"),
    categories: await own("select id::text, name, group_id::text from public.exam_categories order by id"),
  });
}

const NOTICE = /^exam groups: (\d+) groups, (\d+) rules, every category filed$/;

// ─── the pastes ──────────────────────────────────────────────────────────────
const addCategoryBefore = await signaturesOf("admin_add_exam_category");
const firstPaste = await h.applyMigration(MIGRATION);
const afterFirst = await snapshot();
const secondPaste = await h.applyMigration(MIGRATION);
const afterSecond = await snapshot();
console.log(`  (PGlite booted, 20260727000000 applied once, ${MIGRATION} twice: ${Date.now() - bootStarted} ms)`);

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[1] The file applies — twice — and the second paste changes nothing");

await test("both pastes end with the self-check's notice: 15 groups, the same rule count, every category filed", async () => {
  const counts = [firstPaste, secondPaste].map((notices, i) => {
    const mine = notices.filter((n) => NOTICE.test(n));
    eq(mine.length, 1, `paste ${i + 1} must reach its closing notice exactly once (got: ${notices.join(" | ")})`);
    const [, groups, rules] = NOTICE.exec(mine[0]);
    return [Number(groups), Number(rules)];
  });
  eq(counts[0], counts[1], "the second paste reported different counts");
  eq(counts[0][0], 15, "fourteen starting groups and Others");
  assert(counts[0][1] > 100, `only ${counts[0][1]} rules were seeded`);
});

await test("the second paste changed nothing: same groups, rules and filing, row for row", async () => {
  assert(afterFirst === afterSecond, "a re-paste moved, renamed, re-created or re-filed something");
});

await test("every category that existed before the migration is filed — by the rules, not dumped in Others", async () => {
  const PRE_EXISTING = {
    "JEE Main": "Engineering", "JEE Advanced": "Engineering", GATE: "Engineering", BITSAT: "Engineering",
    VITEEE: "Engineering", SRMJEEE: "Engineering", "SBI SO": "Banking & Insurance", "RBI Grade B": "Banking & Insurance",
    "RBI Assistant": "Banking & Insurance", "NABARD Grade A": "Banking & Insurance", "NABARD Grade B": "Banking & Insurance",
    "LIC AAO": "Banking & Insurance", "LIC ADO": "Banking & Insurance", CAT: "Management", XAT: "Management",
    CMAT: "Management", Others: "Others",
  };
  const rows = await own(
    "select c.name, g.name as grp from public.exam_categories c left join public.exam_groups g on g.id = c.group_id order by c.name"
  );
  eq(Object.fromEntries(rows.map((r) => [r.name, r.grp])), PRE_EXISTING, "the backfill filed the 17 starting categories wrongly");
});

await test("the one-argument admin_add_exam_category production has today becomes one function with an optional group", async () => {
  eq(addCategoryBefore, ["category_name text"], "20260727000000 should have installed the one-argument form");
  eq(await signaturesOf("admin_add_exam_category"), ["category_name text, group_name text DEFAULT NULL::text"],
    "exactly one candidate must remain, or PostgREST cannot choose for a call that names only category_name");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[2] The starting groups and rules, exactly as the file writes them");

const STARTING_GROUPS = [
  ["Engineering", "engineering", 10], ["Medical", "medical", 20], ["Management", "management", 30],
  ["Banking & Insurance", "banking-insurance", 40], ["SSC", "ssc", 50], ["Railways", "railways", 60],
  ["Civil Services", "civil-services", 70], ["State PSC", "state-psc", 80], ["Defence", "defence", 90],
  ["Law", "law", 100], ["Teaching", "teaching", 110], ["University Entrance", "university-entrance", 120],
  ["Commerce & Finance", "commerce-finance", 130], ["Agriculture", "agriculture", 140],
];

await test("Others is the one system group: slug 'others', sort order 100000", async () => {
  const system = await own("select name, slug, sort_order from public.exam_groups where is_system");
  eq(system, [{ name: "Others", slug: "others", sort_order: 100000 }]);
});

await test("the fourteen starting groups, in the file's order, with the URL slugs the library links use", async () => {
  const rows = await own("select name, slug, sort_order from public.exam_groups where not is_system order by sort_order");
  eq(rows.map((r) => [r.name, r.slug, r.sort_order]), STARTING_GROUPS);
});

await test("every rule the file lists is in the table, pointing where the file says", async () => {
  const start = MIGRATION_SQL.indexOf("FOR v_rule IN");
  const block = MIGRATION_SQL.slice(start, MIGRATION_SQL.indexOf(") AS r(keyword, group_name)", start)).replace(/--[^\n]*/g, "");
  const expected = {};
  for (const m of block.matchAll(/\('([^']+)',\s*'([^']+)'\)/g)) if (!(m[1] in expected)) expected[m[1]] = m[2];
  const rows = await own(
    "select r.keyword, g.name from public.exam_group_rules r join public.exam_groups g on g.id = r.group_id order by r.keyword"
  );
  eq(Object.fromEntries(rows.map((r) => [r.keyword, r.name])), expected);
  assert(rows.length > 100, `only ${rows.length} rules`);
  eq(await count("public.exam_group_rules", "keyword <> public.exam_group_norm(keyword)"), 0, "a stored keyword is not in norm form");
});

await test("each starting group's own name, as a category, files under that group", async () => {
  const rows = await own(
    `select g.name, (select f.name from public.exam_groups f where f.id = public.exam_group_for_category(g.name)) as filed
     from public.exam_groups g where not g.is_system order by g.sort_order`
  );
  const wrong = rows.filter((r) => r.filed !== r.name).map((r) => `"${r.name}" files under ${r.filed}`);
  assert(wrong.length === 0, wrong.join("; "));
});

await test("one group per spelling; the name is tidied and the slug follows it, renames included", async () => {
  await rejects(() => own("insert into public.exam_groups (name, slug) values ('S.S.C.', 'x')"), /duplicate key|unique/i, "a second SSC");
  await rejects(() => own("insert into public.exam_groups (name, slug) values ('banking   AND insurance', 'x')").then(() => {
    throw new Error("NOT_A_DUPLICATE");
  }), /NOT_A_DUPLICATE/, "'Banking and Insurance' is a different spelling — it must be allowed");
  await own("delete from public.exam_groups where name = 'banking AND insurance'");
  const id = await ownValue("insert into public.exam_groups (name, slug) values (E'  Police \\t  Exams ', 'ignored') returning id");
  eq(await ownOne("select name, slug from public.exam_groups where id = $1", [id]), { name: "Police Exams", slug: "police-exams" });
  await own("update public.exam_groups set name = 'Police Recruitment' where id = $1", [id]);
  eq(await ownValue("select slug from public.exam_groups where id = $1", [id]), "police-recruitment", "the slug must follow a rename");
  await own("delete from public.exam_groups where id = $1", [id]);
  await rejects(() => own("insert into public.exam_groups (name, slug) values ($1, 'x')", ["x".repeat(51)]), /check constraint|violates/i, "51 characters");
  await rejects(() => own("insert into public.exam_groups (name, slug) values ('   ', 'x')"), /check constraint|violates/i, "a blank name");
  const law = await groupId("Law");
  await rejects(() => own("insert into public.exam_group_rules (keyword, group_id) values ('JEE', $1)", [law]), /check constraint|violates/i, "a keyword not in norm form");
  await rejects(() => own("insert into public.exam_group_rules (keyword, group_id) values ('', $1)", [law]), /check constraint|violates/i, "an empty keyword");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[3] The trigger files every insert: by the rules, else under Others");

// [name, group it must land in, the keyword that must win (null = none)]
const FILING = [
  ["COMEDK UGET", "Engineering", "comedk"],
  ["My Weird Exam", "Others", null],
  ["B.Ed Education", "Teaching", "b ed"], //               a two-word phrase across punctuation
  ["Vocational Education", "Others", null], //            'cat' is not a whole word of "Education"
  ["GATE CSE", "Engineering", "gate"],
  ["SSC JE", "SSC", "ssc"], //                            'jee' is not 'je'
  ["IBPS RRB PO", "Banking & Insurance", "ibps"], //      longer beats shorter: ibps (4) over rrb (3, Railways)
  ["MHT-CET 2026", "Engineering", "mht cet"],
  ["CMAT 2027", "Management", "cmat"], //                 'mat' is not a whole word of "CMAT"
  ["Mathematics Olympiad", "Others", null], //            …nor of "Mathematics"
  ["SSC MTS 2026", "SSC", "mts"], //                      equal length: 'mts' < 'ssc' by bytes
  ["ICAR NEET", "Agriculture", "icar"], //                equal length across groups: 'icar' < 'neet'
  ["AIIMS INI-CET", "Medical", "ini cet"],
  ["SBI PO Prelims", "Banking & Insurance", "sbi"], //      a stage word is no keyword: 'prelims' (7) took
  ["BPSC Prelims", "State PSC", "bpsc"], //                  every "<exam> Prelims" to Civil Services
  ["UPSC Prelims", "Civil Services", "upsc"],
  ["NCHM JEE", "University Entrance", "nchm"], //           hotel management, not 'jee' Engineering
];

await test(`a bare INSERT is filed by the rules — ${FILING.length} names, the hard cases included`, async () => {
  const wrong = [];
  for (const [i, [name, group, keyword]] of FILING.entries()) {
    // Every insert path: most as the SQL editor, two through the service role.
    if (i % 6 === 5) await h.asService(() => h.query("insert into public.exam_categories (name) values ($1)", [name]));
    else await insertCategory(name);
    const got = await groupOf(name);
    const won = await ownValue("select keyword from public.exam_group_match($1)", [name]);
    if (got !== group) wrong.push(`"${name}" → ${got}, expected ${group}`);
    if ((won ?? null) !== keyword) wrong.push(`"${name}" matched '${won}', expected '${keyword}'`);
  }
  assert(wrong.length === 0, wrong.join("\n       "));
});

await test("a group the insert chose is kept: the trigger only fills a NULL", async () => {
  await insertCategory("JEE Hand Placed", await groupId("Law"));
  eq(await groupOf("JEE Hand Placed"), "Law", "the trigger overwrote the caller's group");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[4] admin_add_exam_category: with a group, without one, idempotent");

await test("with a group name: the group is created when new, and the category lands there whatever the rules say", async () => {
  const maxBefore = await ownValue("select max(sort_order) from public.exam_groups where not is_system");
  const police = await admRow("admin_add_exam_category", { category_name: "Delhi Police Constable", group_name: "Police" });
  const group = await ownOne("select id, name, slug, sort_order, is_system from public.exam_groups where name = 'Police'");
  assert(group, "the Police group was not created");
  eq([group.slug, group.sort_order, group.is_system], ["police", maxBefore + 10, false], "a new group goes after every ordinary group");
  eq(police.group_id, group.id, "the category is not in the group it was added with");
  eq((await admRow("admin_add_exam_category", { category_name: "JEE Foundation", group_name: "Others" })).group_id,
    await groupId("Others"), "an explicit group must beat the rules ('jee' says Engineering)");
  const groupsBefore = await count("public.exam_groups");
  eq((await admRow("admin_add_exam_category", { category_name: "Kerala Bank Clerk", group_name: "banking  &  insurance" })).group_id,
    await groupId("Banking & Insurance"), "a spelling of an existing group files there");
  eq(await count("public.exam_groups"), groupsBefore, "…without creating a second Banking group");
});

await test("without one, the rules file it — the one-argument call the console makes before groups still resolves", async () => {
  const row = await admRow("admin_add_exam_category", { category_name: "  NEET   PG  " });
  eq([row.name, row.group_id], ["NEET PG", await groupId("Medical")], "tidied name, filed by 'neet'");
});

await test("idempotent: an existing name comes back as the same row, in the group it already has", async () => {
  const first = await categoryId("NEET PG");
  eq((await admRow("admin_add_exam_category", { category_name: "NEET PG" })).id, first);
  const again = await admRow("admin_add_exam_category", { category_name: " NEET  PG", group_name: "Police" });
  eq([again.id, again.group_id], [first, await groupId("Medical")], "re-adding with a group name must not move the category");
  eq(await count("public.exam_categories", "name = 'NEET PG'"), 1);
});

await test("refusals: a blank name, a name over 50 characters; a blank group name means 'file it by the rules'", async () => {
  await rejects(() => admRow("admin_add_exam_category", { category_name: "   " }), /Category name cannot be empty\./);
  await rejects(() => admRow("admin_add_exam_category", { category_name: "x".repeat(51) }), /under 50 characters/);
  eq((await admRow("admin_add_exam_category", { category_name: "CUET PG", group_name: "   " })).group_id, await groupId("University Entrance"));
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[5] Rules: add, repoint, delete");

const A = await insertCategory("Weird Exam Alpha"); //   → Others (no rule)
const B = await insertCategory("Weird Exam Beta"); //    → Others, then hand-filed under Law
const C = await insertCategory("Weird Exam Gamma"); //   → Others, then unfiled (NULL)
const D = await insertCategory("Plain Unrelated Test"); // → Others, matches nothing below
await adm("admin_set_exam_category_group", { target_category_id: B, target_group_id: await groupId("Law") });
await own("update public.exam_categories set group_id = NULL where id = $1", [C]);
let weirdRule;

await test("a new rule is stored in norm form, creates its group, and moves only what sits in Others or is unfiled", async () => {
  eq([await groupOf("Weird Exam Alpha"), await groupOf("Weird Exam Beta"), await groupOf("Weird Exam Gamma")], ["Others", "Law", null], "setup");
  const result = await adm("admin_add_exam_group_rule", { rule_keyword: "  Weird--EXAM ", group_name: "Weird Stuff" });
  weirdRule = result.rule;
  eq(result.rule.keyword, "weird exam", "the keyword is stored the way the matcher compares it");
  const weird = await ownOne("select id, slug, is_system from public.exam_groups where name = 'Weird Stuff'");
  assert(weird && weird.slug === "weird-stuff" && weird.is_system === false, "the rule's group was not created");
  eq(result.rule.group_id, weird.id);
  // "My Weird Exam" ([3]) has sat in Others since it was inserted, and matches too.
  eq(sorted(result.moved_category_ids), sorted([A, C, await categoryId("My Weird Exam")]), "the moved ids are what the console reports");
  eq([await groupOf("Weird Exam Alpha"), await groupOf("Weird Exam Beta"), await groupOf("Weird Exam Gamma"), await groupOf("Plain Unrelated Test")],
    ["Weird Stuff", "Law", "Weird Stuff", "Others"], "a hand-filed category must not be second-guessed by a later rule");
});

await test("re-adding a keyword repoints the same rule; categories it already filed stay; new ones follow it", async () => {
  const result = await adm("admin_add_exam_group_rule", { rule_keyword: "weird exam", group_name: "Law" });
  eq([result.rule.id, result.rule.group_id], [weirdRule.id, await groupId("Law")], "the rule row is updated in place");
  eq(result.moved_category_ids, [], "categories outside Others are not moved by a repoint");
  eq(await groupOf("Weird Exam Alpha"), "Weird Stuff");
  await insertCategory("Weird Exam Delta");
  eq(await groupOf("Weird Exam Delta"), "Law", "the trigger follows the repointed rule");
});

await test("a rule that points at Others moves nothing", async () => {
  const result = await adm("admin_add_exam_group_rule", { rule_keyword: "plain unrelated", group_name: "Others" });
  eq([result.rule.group_id, result.moved_category_ids], [await groupId("Others"), []]);
});

await test("refusals: a keyword with no letters or digits, one over 50 characters, a blank group", async () => {
  await rejects(() => adm("admin_add_exam_group_rule", { rule_keyword: " -- !! ", group_name: "Law" }), /Keyword cannot be empty\./);
  await rejects(() => adm("admin_add_exam_group_rule", { rule_keyword: "k".repeat(51), group_name: "Law" }), /keyword under 50 characters/);
  await rejects(() => adm("admin_add_exam_group_rule", { rule_keyword: "fine", group_name: "  " }), /Group name cannot be empty\./);
});

await test("deleting a rule leaves every category where it is; an unknown id is a quiet no-op", async () => {
  await adm("admin_delete_exam_group_rule", { rule_id: weirdRule.id });
  eq(await count("public.exam_group_rules", "keyword = 'weird exam'"), 0);
  eq([await groupOf("Weird Exam Alpha"), await groupOf("Weird Exam Delta")], ["Weird Stuff", "Law"]);
  await adm("admin_delete_exam_group_rule", { rule_id: weirdRule.id });
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[6] Groups: add, rename, move a category, reorder, delete");

await test("adding an existing spelling returns that group, unchanged", async () => {
  const before = await snapshot();
  const row = await admRow("admin_add_exam_group", { group_name: "S.S.C." });
  eq([row.id, row.name, row.slug], [await groupId("SSC"), "SSC", "ssc"]);
  assert((await snapshot()) === before, "adding an existing spelling changed something");
});

await test("adding a new name creates it after every ordinary group — Others stays last", async () => {
  const maxBefore = await ownValue("select max(sort_order) from public.exam_groups where not is_system");
  await h.asAdmin(() => h.rpcRows("admin_add_exam_group", { group_name: "  Law   Enforcement " }));
  const row = await ownOne("select name, slug, sort_order, is_system from public.exam_groups where slug = 'law-enforcement'");
  eq(row, { name: "Law Enforcement", slug: "law-enforcement", sort_order: maxBefore + 10, is_system: false });
});

await test("adding refuses a blank name, punctuation only, and over 50 characters", async () => {
  await rejects(() => admRow("admin_add_exam_group", { group_name: "   " }), /Group name cannot be empty\./);
  await rejects(() => admRow("admin_add_exam_group", { group_name: "&&!" }), /Group name cannot be empty\./);
  await rejects(() => admRow("admin_add_exam_group", { group_name: "g".repeat(51) }), /group name under 50 characters/);
});

await test("rename: whitespace tidied, the slug follows, categories go with the group; a case-only rename is allowed", async () => {
  const weird = await groupId("Weird Stuff");
  const row = await admRow("admin_rename_exam_group", { target_group_id: weird, new_name: "Weirder   Stuff" });
  eq([row.id, row.name, row.slug], [weird, "Weirder Stuff", "weirder-stuff"]);
  eq(await groupOf("Weird Exam Alpha"), "Weirder Stuff", "the category still points at the same group");
  eq((await admRow("admin_rename_exam_group", { target_group_id: weird, new_name: "WEIRDER stuff" })).name, "WEIRDER stuff",
    "renaming a group to its own spelling is not a clash");
});

await test("rename refuses Others, another group's spelling, a blank or long name, and a group that is gone", async () => {
  const weird = await groupId("WEIRDER stuff");
  const others = await groupId("Others");
  await rejects(() => admRow("admin_rename_exam_group", { target_group_id: others, new_name: "Misc" }), /The "Others" group cannot be renamed\./);
  await rejects(() => admRow("admin_rename_exam_group", { target_group_id: weird, new_name: "police" }), /A group called "Police" already exists\./);
  await rejects(() => admRow("admin_rename_exam_group", { target_group_id: weird, new_name: "S.S.C" }), /A group called "SSC" already exists\./);
  await rejects(() => admRow("admin_rename_exam_group", { target_group_id: weird, new_name: "  " }), /Group name cannot be empty\./);
  await rejects(() => admRow("admin_rename_exam_group", { target_group_id: weird, new_name: "w".repeat(51) }), /under 50 characters/);
  await rejects(() => admRow("admin_rename_exam_group", { target_group_id: NOBODY, new_name: "Ghost" }), /That group no longer exists\./);
  eq(await groupOf("Weird Exam Alpha"), "WEIRDER stuff", "a refused rename changed the group");
});

await test("a category can be moved into any group, Others included; a missing group or category is refused", async () => {
  const alpha = await categoryId("Weird Exam Alpha");
  await adm("admin_set_exam_category_group", { target_category_id: alpha, target_group_id: await groupId("Others") });
  eq(await groupOf("Weird Exam Alpha"), "Others");
  await adm("admin_set_exam_category_group", { target_category_id: alpha, target_group_id: await groupId("WEIRDER stuff") });
  eq(await groupOf("Weird Exam Alpha"), "WEIRDER stuff");
  await rejects(() => adm("admin_set_exam_category_group", { target_category_id: alpha, target_group_id: null }), /That group no longer exists\./);
  await rejects(() => adm("admin_set_exam_category_group", { target_category_id: alpha, target_group_id: NOBODY }), /That group no longer exists\./);
  const lawId = await groupId("Law");
  await rejects(() => adm("admin_set_exam_category_group", { target_category_id: NOBODY, target_group_id: lawId }), /That category no longer exists\./);
});

await test("reorder: the array's order becomes 10, 20, …; Others stays at 100000 even when listed; groups left out keep their place", async () => {
  const original = await own("select id, sort_order from public.exam_groups where not is_system order by sort_order, name");
  const medicalBefore = await ownValue("select sort_order from public.exam_groups where name = 'Medical'");
  await adm("admin_reorder_exam_groups", { group_ids: [await groupId("Law"), await groupId("Engineering"), await groupId("Others")] });
  const orders = Object.fromEntries((await own("select name, sort_order from public.exam_groups")).map((r) => [r.name, r.sort_order]));
  eq([orders.Law, orders.Engineering, orders.Others, orders.Medical], [10, 20, 100000, medicalBefore]);
  await adm("admin_reorder_exam_groups", { group_ids: [] });
  await adm("admin_reorder_exam_groups", { group_ids: null });
  // Put the original order back for what follows.
  await adm("admin_reorder_exam_groups", { group_ids: original.map((r) => r.id) });
  const restored = await own("select id from public.exam_groups where not is_system order by sort_order, name");
  eq(restored.map((r) => r.id), original.map((r) => r.id), "reordering by the full list restores the order");
});

await test("delete: its categories go to Others, its rules go with it, and the payload is enough to undo it", async () => {
  await adm("admin_add_exam_group_rule", { rule_keyword: "zz alpha", group_name: "Doomed" });
  await adm("admin_add_exam_group_rule", { rule_keyword: "zz beta", group_name: "Doomed" });
  const z1 = await insertCategory("ZZ Alpha Test");
  const z2 = await insertCategory("ZZ Beta Test");
  eq([await groupOf("ZZ Alpha Test"), await groupOf("ZZ Beta Test")], ["Doomed", "Doomed"], "setup");
  const doomed = await groupId("Doomed");

  const payload = await adm("admin_delete_exam_group", { target_group_id: doomed });
  eq([payload.name, sorted(payload.moved_category_ids), payload.rule_keywords], ["Doomed", sorted([z1, z2]), ["zz alpha", "zz beta"]],
    "the payload names the group, every moved category, and the rules in the order they were made");
  eq([await groupOf("ZZ Alpha Test"), await groupOf("ZZ Beta Test")], ["Others", "Others"], "moved to Others, not left unfiled");
  eq(await count("public.exam_groups", "id = $1", [doomed]), 0);
  eq(await count("public.exam_group_rules", "keyword in ('zz alpha', 'zz beta')"), 0, "the rules went with their group");

  // Undo, the way the console does it: the group, its rules (which move the categories back), done.
  await h.asAdmin(() => h.rpcRows("admin_add_exam_group", { group_name: payload.name }));
  const moved = [];
  for (const keyword of payload.rule_keywords) {
    moved.push(...(await adm("admin_add_exam_group_rule", { rule_keyword: keyword, group_name: payload.name })).moved_category_ids);
  }
  eq(sorted(moved), sorted(payload.moved_category_ids), "re-adding the rules moves exactly the deleted group's categories back");
  eq([await groupOf("ZZ Alpha Test"), await groupOf("ZZ Beta Test")], ["Doomed", "Doomed"]);
});

await test("delete refuses Others and a group that is gone", async () => {
  const others = await groupId("Others");
  await rejects(() => adm("admin_delete_exam_group", { target_group_id: others }), /The "Others" group cannot be deleted\./);
  await rejects(() => adm("admin_delete_exam_group", { target_group_id: NOBODY }), /That group no longer exists\./);
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[7] Refile");

const misfiled = (onlyUnfiled) =>
  count(
    "public.exam_categories c",
    `public.exam_group_for_category(c.name) is distinct from c.group_id
     and ($1::boolean is false or c.group_id is null or c.group_id = (select id from public.exam_groups where is_system))`,
    [onlyUnfiled]
  );

await test("refile moves what sits in Others that a rule now claims, says how many, and leaves hand-filing alone", async () => {
  await insertCategory("Quokka Board Exam");
  eq(await groupOf("Quokka Board Exam"), "Others", "setup");
  // A rule written straight into the table, so nothing has moved anything yet.
  await own("insert into public.exam_group_rules (keyword, group_id) values ('quokka', $1)", [await groupId("Railways")]);
  const expected = await misfiled(true);
  assert(expected >= 1, "setup: nothing for refile to do");
  eq(await adm("admin_refile_exam_categories", {}), expected, "the count is what moved");
  eq(await groupOf("Quokka Board Exam"), "Railways");
  eq(await groupOf("JEE Hand Placed"), "Law", "the default scope must not touch a category outside Others");
  eq(await adm("admin_refile_exam_categories", { only_unfiled: true }), 0, "a second run has nothing to do");
});

await test("refile(only_unfiled := false) re-files every category by the rules, discarding hand-filing", async () => {
  const expected = await misfiled(false);
  assert(expected >= 1, "setup: no hand-filing to discard");
  eq(await adm("admin_refile_exam_categories", { only_unfiled: false }), expected);
  eq(await misfiled(false), 0, "afterwards every category is where its rules say");
  eq(await groupOf("JEE Hand Placed"), "Engineering");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[8] Who may call what");

const ADMIN_RPCS = [
  "admin_add_exam_group", "admin_rename_exam_group", "admin_delete_exam_group", "admin_reorder_exam_groups",
  "admin_set_exam_category_group", "admin_add_exam_group_rule", "admin_delete_exam_group_rule",
  "admin_refile_exam_categories", "admin_add_exam_category",
];
/** Defined by 20260727000000; this file's grants block locks it down with the rest. */
const CARRIED_ADMIN = ["admin_delete_exam_category"];
const INTERNAL = ["exam_group_ensure", "exam_group_for_category", "exam_categories_assign_group", "exam_groups_set_slug", "exam_groups_admin_gate"];
const READ_ONLY = ["exam_group_norm", "exam_group_key", "exam_group_slug", "exam_group_match"];
const ALL_FUNCTIONS = [...ADMIN_RPCS, ...CARRIED_ADMIN, ...INTERNAL, ...READ_ONLY];

await h.asOwner(() => h.exec("CREATE ROLE exam_groups_nobody NOLOGIN"));
const PRIVILEGES = await own(
  `select p.proname as name, p.prosecdef as definer, p.provolatile as volatility,
          coalesce(array_to_string(p.proconfig, ','), '') as config,
          has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
          has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated,
          has_function_privilege('service_role', p.oid, 'EXECUTE') as service,
          has_function_privilege('exam_groups_nobody', p.oid, 'EXECUTE') as public
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = any($1::text[])
   order by p.proname`,
  [`{${ALL_FUNCTIONS.join(",")}}`]
);
const priv = Object.fromEntries(PRIVILEGES.map((r) => [r.name, r]));

await test(`all ${ALL_FUNCTIONS.length} functions are installed, once each`, async () => {
  eq(PRIVILEGES.map((r) => r.name), sorted(ALL_FUNCTIONS), "a function is missing or overloaded");
});

await test("admin RPCs: closed to PUBLIC and anon, open to signed-in users (the gate inside decides)", async () => {
  const wrong = [];
  for (const name of [...ADMIN_RPCS, ...CARRIED_ADMIN]) {
    const p = priv[name];
    if (p.anon) wrong.push(`${name}: anon can`);
    if (p.public) wrong.push(`${name}: PUBLIC can`);
    if (!p.authenticated) wrong.push(`${name}: signed-in users cannot — the console would 403`);
    if (!p.service) wrong.push(`${name}: the service role cannot`);
  }
  assert(wrong.length === 0, wrong.join("; "));
});

await test("internal helpers and trigger functions: closed to PUBLIC, anon AND signed-in users", async () => {
  const open = [];
  for (const name of INTERNAL) {
    const p = priv[name];
    if (p.anon) open.push(`${name}: anon`);
    if (p.authenticated) open.push(`${name}: authenticated`);
    if (p.public) open.push(`${name}: PUBLIC`);
  }
  assert(open.length === 0, `wrong privileges — ${open.join("; ")}`);
});

await test("whatever a browser can still execute here cannot write (IMMUTABLE or STABLE)", async () => {
  const writable = PRIVILEGES.filter((p) => (p.anon || p.public) && !["i", "s"].includes(p.volatility)).map((p) => p.name);
  assert(writable.length === 0, `anon can execute a VOLATILE function: ${writable.join(", ")}`);
  const reachable = PRIVILEGES.filter((p) => p.anon).map((p) => p.name);
  assert(reachable.every((n) => READ_ONLY.includes(n)), `anon can execute something outside the read-only helpers: ${reachable.join(", ")}`);
});

await test("every SECURITY DEFINER function this file defines pins search_path = public", async () => {
  const loose = PRIVILEGES.filter((p) => p.definer && !CARRIED_ADMIN.includes(p.name) && !/(^|,)search_path=public(,|$)/.test(p.config));
  assert(loose.length === 0, `SECURITY DEFINER without a pinned search_path: ${loose.map((p) => p.name).join(", ")}`);
});

const student = { email: "student@example.com" };
student.id = await h.createUser({ email: student.email });
const asStudent = (fn) => h.asUser(student.id, student.email, fn);
const someCategory = await categoryId("GATE");
const someRule = await ownValue("select id from public.exam_group_rules where keyword = 'gate'");
const law = await groupId("Law");
const CALLS = {
  admin_add_exam_group: { group_name: "Gatecrashers" },
  admin_rename_exam_group: { target_group_id: law, new_name: "Gatecrashers" },
  admin_delete_exam_group: { target_group_id: law },
  admin_reorder_exam_groups: { group_ids: [law] },
  admin_set_exam_category_group: { target_category_id: someCategory, target_group_id: law },
  admin_add_exam_group_rule: { rule_keyword: "gatecrash", group_name: "Gatecrashers" },
  admin_delete_exam_group_rule: { rule_id: someRule },
  admin_refile_exam_categories: { only_unfiled: false },
  admin_add_exam_category: { category_name: "Gatecrash Exam", group_name: "Gatecrashers" },
  admin_delete_exam_category: { category_id: someCategory },
};
const HELPER_CALLS = {
  exam_group_ensure: { group_name: "Gatecrashers" },
  exam_group_for_category: { category_name: "JEE Main" },
  exam_groups_admin_gate: {},
};

await test("the calls are real: anon is refused every admin RPC and every internal helper", async () => {
  eq(sorted(Object.keys(CALLS)), sorted([...ADMIN_RPCS, ...CARRIED_ADMIN]), "this test must cover every admin RPC");
  const before = await snapshot();
  for (const [name, args] of Object.entries({ ...CALLS, ...HELPER_CALLS })) {
    await rejects(() => h.asAnon(() => h.rpc(name, args)), /permission denied for function/, `anon → ${name}`);
  }
  assert((await snapshot()) === before, "a refused call changed something");
});

await test("a signed-in non-admin gets 'Access Denied' from every admin RPC, and permission denied from the helpers", async () => {
  const before = await snapshot();
  for (const [name, args] of Object.entries(CALLS)) {
    await rejects(() => asStudent(() => h.rpc(name, args)), /^Access Denied: Admin privileges required\./, `${name} let a student in`);
  }
  for (const [name, args] of Object.entries(HELPER_CALLS)) {
    await rejects(() => asStudent(() => h.rpc(name, args)), /permission denied for function/, `a student → ${name}`);
  }
  assert((await snapshot()) === before, "a refused call changed something");
});

await test("a caller with no e-mail claim at all (the service key) is refused too: NULL NOT IN (...) must not pass", async () => {
  const before = await snapshot();
  for (const name of ADMIN_RPCS) {
    await rejects(() => h.asService(() => h.rpc(name, CALLS[name])), /^Access Denied/, `${name} let a caller without an e-mail in`);
  }
  assert((await snapshot()) === before, "a refused call changed something");
});

await test("both of the console's admin accounts are admitted", async () => {
  const gate = /'email' NOT IN \('([^']+)', '([^']+)'\)/.exec(MIGRATION_SQL.slice(MIGRATION_SQL.indexOf("FUNCTION public.exam_groups_admin_gate")));
  assert(gate, "could not read the gate's two addresses");
  const addresses = [gate[1], gate[2]];
  assert(addresses.includes(h.adminEmail), `the harness's admin (${h.adminEmail}) is not one of this file's (${addresses.join(", ")})`);
  const other = addresses.find((a) => a !== h.adminEmail);
  const otherId = await h.createUser({ email: other });
  const row = (await h.asUser(otherId, other, () => h.rpcRows("admin_add_exam_group", { group_name: "SSC" })))[0];
  eq(row.name, "SSC", `${other} was refused`);
  eq(await h.asUser(otherId, other, () => h.rpc("admin_refile_exam_categories", {})), 0, `${other} was refused refile`);
});

await test("browsers read all three tables and write none of them — not even through the API's own grants", async () => {
  const runners = { anon: (fn) => h.asAnon(fn), "a signed-in user": asStudent };
  const law2 = await groupId("Law");
  const writes = {
    exam_groups: ["insert into public.exam_groups (name, slug) values ('Hack', 'hack')", "update public.exam_groups set sort_order = 0", "delete from public.exam_groups"],
    exam_group_rules: [`insert into public.exam_group_rules (keyword, group_id) values ('hack', '${law2}')`, "update public.exam_group_rules set keyword = keyword", "delete from public.exam_group_rules"],
    exam_categories: ["insert into public.exam_categories (name) values ('Hack')", "update public.exam_categories set name = name", "delete from public.exam_categories"],
  };
  const before = await snapshot();
  for (const [who, run] of Object.entries(runners)) {
    for (const [table, statements] of Object.entries(writes)) {
      const seen = await run(() => h.value(`select count(*)::int from public.${table}`));
      assert(seen > 0, `${who} cannot read ${table}`);
      for (const sql of statements) {
        await rejects(() => run(() => h.query(sql)), /permission denied for table/, `${who}: ${sql.slice(0, 40)}`);
      }
    }
  }
  assert((await snapshot()) === before, "a refused write changed something");
  const grants = await own(
    `select t.name, r.role, p.priv, has_table_privilege(r.role, 'public.' || t.name, p.priv) as has
     from unnest(array['exam_groups', 'exam_group_rules']) as t(name),
          unnest(array['anon', 'authenticated']) as r(role),
          unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as p(priv)`
  );
  const extra = grants.filter((g) => g.has).map((g) => `${g.role}: ${g.priv} on ${g.name}`);
  assert(extra.length === 0, `the new tables are SELECT-only for browsers, but: ${extra.join(", ")}`);
});

await test("the public read the app makes — categories with their group embedded — has exactly one path to follow", async () => {
  const fks = await own(
    `select c.conrelid::regclass::text as from_table, c.confdeltype as on_delete
     from pg_constraint c where c.contype = 'f' and c.confrelid = 'public.exam_groups'::regclass order by 1`
  );
  eq(fks, [{ from_table: "exam_categories", on_delete: "n" }, { from_table: "exam_group_rules", on_delete: "c" }],
    "one FK from categories (SET NULL) — a second would make PostgREST's embed ambiguous (PGRST201) — and rules CASCADE");
  const embedded = await h.asAnon(() =>
    h.query("select c.name, g.slug from public.exam_categories c left join public.exam_groups g on g.id = c.group_id")
  );
  assert(embedded.length > 0 && embedded.every((r) => r.slug), "as anon, some category came back without its group");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[9] The closing self-check catches what it claims to; a re-paste repairs what it owns");

const CHECK_START = MIGRATION_SQL.indexOf("DO $check$");
const CHECK_BLOCK = MIGRATION_SQL.slice(CHECK_START, MIGRATION_SQL.indexOf("$check$;", CHECK_START + 10) + "$check$;".length);
const UNDO = "EXAM_GROUPS_TEST_UNDO";

/**
 * Some damage, then the file's own DO $check$ block, then a sentinel error —
 * one simple-protocol script, so it is one transaction and nothing of it is kept.
 */
const selfCheckAgainst = (damage) =>
  h.asOwner(() => h.db.exec(`${damage}\n${CHECK_BLOCK}\nDO $undo$ BEGIN RAISE EXCEPTION '${UNDO}'; END $undo$;`, { onNotice: () => {} }));

await test("the self-check, as written in the file, passes on a healthy database", async () => {
  assert(CHECK_START > 0 && CHECK_BLOCK.endsWith("$check$;"), "could not cut the DO $check$ block out of the file");
  await rejects(() => selfCheckAgainst(""), new RegExp(UNDO), "the self-check failed on a healthy database");
});

await test("…and fails, naming the problem, for each thing it promises to catch", async () => {
  const before = await snapshot();
  // Broken CODE, not edited data: an admin may legitimately repoint 'jee' or
  // add a rule that matches "Vocational Education" (see the known defect in
  // [10]); a matcher that never matches, or a fallback that returns NULL, is
  // what the paste must refuse.
  const CASES = [
    ["DELETE FROM public.exam_groups WHERE is_system;", /the system group "Others" is missing/],
    ["DROP TRIGGER exam_categories_assign_group ON public.exam_categories;", /the auto-filing trigger is missing/],
    [
      `CREATE OR REPLACE FUNCTION public.exam_group_match(category_name text)
       RETURNS TABLE (rule_id uuid, keyword text, group_id uuid) LANGUAGE sql STABLE
       AS $broken$ SELECT NULL::uuid, NULL::text, NULL::uuid WHERE false $broken$;`,
      /did not file/,
    ],
    [
      `CREATE OR REPLACE FUNCTION public.exam_group_for_category(category_name text)
       RETURNS uuid LANGUAGE sql STABLE
       AS $broken$ SELECT m.group_id FROM public.exam_group_match(category_name) m $broken$;`,
      /did not fall back to Others/,
    ],
    ["UPDATE public.exam_categories SET group_id = NULL WHERE name = 'GATE';", /some categories are still unfiled after the backfill/],
    // The embed the public read makes: no path to follow, or two.
    ["ALTER TABLE public.exam_categories DROP CONSTRAINT exam_categories_group_id_fkey;", /needs exactly one foreign key to exam_groups/],
    [
      "ALTER TABLE public.exam_categories ADD CONSTRAINT zz_second_group_fk FOREIGN KEY (group_id) REFERENCES public.exam_groups(id);",
      /needs exactly one foreign key to exam_groups/,
    ],
  ];
  for (const [damage, pattern] of CASES) await rejects(() => selfCheckAgainst(damage), pattern, damage.split("\n")[0]);
  assert((await snapshot()) === before, "a probe was kept — the damage must roll back with it");
  eq(await count("pg_trigger", "tgname = 'exam_categories_assign_group'"), 1, "the dropped trigger came back with the rollback");
  eq(await ownValue("select keyword from public.exam_group_match('JEE Advanced')"), "jee", "the broken matcher came back with the rollback");
  eq(await ownValue("select public.exam_group_for_category('Vocational Education')"), await groupId("Others"), "the broken fallback came back with the rollback");
});

await test("a re-paste repairs what it owns: a deleted Others, a dropped trigger, unfiled categories", async () => {
  const othersBefore = await groupId("Others");
  const wasInOthers = await count("public.exam_categories", "group_id = $1", [othersBefore]);
  await own("DELETE FROM public.exam_groups WHERE is_system"); // ON DELETE SET NULL unfiles its categories
  await own("DROP TRIGGER exam_categories_assign_group ON public.exam_categories");
  await own("UPDATE public.exam_categories SET group_id = NULL WHERE name = 'GATE'");
  eq(await count("public.exam_categories", "group_id is null"), wasInOthers + 1, "setup");

  const notices = await h.applyMigration(MIGRATION);
  assert(notices.some((n) => NOTICE.test(n)), `the repairing paste did not reach its notice: ${notices.join(" | ")}`);
  eq(await own("select name, slug, sort_order from public.exam_groups where is_system"), [{ name: "Others", slug: "others", sort_order: 100000 }]);
  eq(await count("public.exam_categories", "group_id is null"), 0, "something is still unfiled");
  eq(await groupOf("GATE"), "Engineering");
  eq(await count("public.exam_categories", "group_id = $1", [await groupId("Others")]), wasInOthers, "Others' categories went back to (the new) Others");
  await insertCategory("Repair Probe Exam");
  eq(await groupOf("Repair Probe Exam"), "Others", "the trigger is back");
});

await test("a re-paste keeps the console's ordinary edits: new groups, renames, hand-filing, repointed rules, order", async () => {
  // [7]'s refile(false) sent both of these where the rules say; file them by hand again.
  const police = await groupId("Police");
  await adm("admin_set_exam_category_group", { target_category_id: await categoryId("Delhi Police Constable"), target_group_id: police });
  await admRow("admin_rename_exam_group", { target_group_id: police, new_name: "Police Services" });
  await adm("admin_set_exam_category_group", { target_category_id: await categoryId("JEE Hand Placed"), target_group_id: await groupId("Law") });
  await adm("admin_add_exam_group_rule", { rule_keyword: "nursing", group_name: "Nursing Council" });
  const [eng, med] = [await groupId("Engineering"), await groupId("Medical")];
  const order = (await own("select id from public.exam_groups where not is_system order by sort_order, name")).map((r) => r.id);
  [order[order.indexOf(eng)], order[order.indexOf(med)]] = [med, eng];
  await adm("admin_reorder_exam_groups", { group_ids: order });
  const before = await snapshot();

  const notices = await h.applyMigration(MIGRATION);
  assert(notices.some((n) => NOTICE.test(n)), `the paste did not reach its notice: ${notices.join(" | ")}`);
  assert((await snapshot()) === before, "the re-paste changed something the admin had set");
  eq([await groupOf("Delhi Police Constable"), await groupOf("JEE Hand Placed")], ["Police Services", "Law"]);
  eq(await ownValue("select g.name from public.exam_group_rules r join public.exam_groups g on g.id = r.group_id where r.keyword = 'nursing'"), "Nursing Council");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[10] What a re-paste must not undo, and what admin_add_exam_group returns");

/**
 * A script, then a look at the result — in ONE script that always rolls back
 * (the look travels out in an exception's message). Resolves to
 * { applied: true, look } or { applied: false, error }.
 */
async function lookAfter(script, look = "json_build_object('ok', true)") {
  const sql = `${script}\nDO $look$ BEGIN RAISE EXCEPTION 'EXAM_GROUPS_LOOK:%', (${look})::text; END $look$;`;
  try {
    await h.asOwner(() => h.db.exec(sql, { onNotice: () => {} }));
  } catch (e) {
    const message = String(e?.message ?? e);
    const m = /EXAM_GROUPS_LOOK:([\s\S]*)$/.exec(message);
    return m ? { applied: true, look: JSON.parse(m[1]) } : { applied: false, error: message };
  }
  throw new Error("the probe script committed — it must always roll back");
}

/** The admin's edit, then a full re-paste of the file, then the look. */
const repasteAfter = (edit, look) => lookAfter(`${edit}\n${MIGRATION_SQL}`, look);

/** Inside a lookAfter script: what follows runs with the console admin's JWT, as the RPCs see it. */
const AS_ADMIN = `SELECT set_config('request.jwt.claims', '${JSON.stringify({ sub: h.adminId, email: h.adminEmail, role: "authenticated" })}', true);`;

await test(
  "admin_add_exam_group returns the group it has just created (the volatile ensure() is not in a WHERE)",
  async () => {
    const row = await admRow("admin_add_exam_group", { group_name: "Nursing Board" });
    const stored = await ownOne("select id, name, slug from public.exam_groups where name = 'Nursing Board'");
    assert(stored, "the group was not even created");
    assert(row?.id === stored.id && row?.name === "Nursing Board" && row?.slug === "nursing-board",
      `a NEW name returns ${JSON.stringify(row)} although the group was created — the console's addExamGroup() gets a group with no id`);
  }
);

await test(
  "a re-paste survives the console's own edits to what the self-check probes (it probes with its own rule)",
  async () => {
    const before = await snapshot();
    const EDITS = [
      ["after renaming Engineering", "UPDATE public.exam_groups SET name = 'Engineering Entrance' WHERE name = 'Engineering';"],
      ["after pointing 'jee' at a new JEE group",
        "WITH g AS (INSERT INTO public.exam_groups (name, slug, sort_order) VALUES ('JEE', 'jee', 990) RETURNING id) UPDATE public.exam_group_rules SET group_id = (SELECT id FROM g) WHERE keyword = 'jee';"],
      ["after adding a rule for 'vocational'",
        "INSERT INTO public.exam_group_rules (keyword, group_id) SELECT 'vocational', id FROM public.exam_groups WHERE name = 'Teaching';"],
    ];
    const broken = [];
    for (const [what, edit] of EDITS) {
      const result = await repasteAfter(edit);
      if (!result.applied) broken.push(`${what}: ${result.error}`);
    }
    assert((await snapshot()) === before, "a probe was kept — it must always roll back");
    assert(broken.length === 0, `the re-paste fails\n       ${broken.join("\n       ")}`);
  }
);

await test(
  "a re-paste does not bring back a starting group or rule the admin renamed or deleted",
  async () => {
    const before = await snapshot();
    const renamed = await repasteAfter(
      "UPDATE public.exam_groups SET name = 'Legal Studies' WHERE name = 'Law';",
      "json_build_object('law', (SELECT count(*) FROM public.exam_groups WHERE name = 'Law'))"
    );
    const deleted = await repasteAfter(
      "DELETE FROM public.exam_groups WHERE name = 'Agriculture';",
      "json_build_object('group', (SELECT count(*) FROM public.exam_groups WHERE name = 'Agriculture'), 'rules', (SELECT count(*) FROM public.exam_group_rules WHERE keyword IN ('icar', 'agriculture', 'agri')))"
    );
    const rule = await repasteAfter(
      "DELETE FROM public.exam_group_rules WHERE keyword = 'mat';",
      "json_build_object('mat', (SELECT count(*) FROM public.exam_group_rules WHERE keyword = 'mat'))"
    );
    assert((await snapshot()) === before, "a probe was kept — it must always roll back");
    const wrong = [];
    for (const [what, r] of [["Law renamed to Legal Studies", renamed], ["Agriculture deleted", deleted], ["rule 'mat' deleted", rule]]) {
      if (!r.applied) wrong.push(`${what}: the re-paste failed — ${r.error}`);
    }
    if (renamed.applied && renamed.look.law !== 0) wrong.push("Law renamed to Legal Studies: a second, empty \"Law\" group appears");
    if (deleted.applied && (deleted.look.group !== 0 || deleted.look.rules !== 0)) {
      wrong.push(`Agriculture deleted: it comes back with ${deleted.look.rules} of its rules`);
    }
    if (rule.applied && rule.look.mat !== 0) wrong.push("rule 'mat' deleted: it comes back");
    assert(wrong.length === 0, wrong.join("\n       "));
  }
);

await test("a re-paste after the admin deleted every group and every rule in the console brings none of them back", async () => {
  // "No ordinary group and no rule" used to read as "first paste": all fourteen
  // groups and every starting rule came back. The console cannot delete
  // Others, so the table is never empty again after the first paste.
  const before = await snapshot();
  const r = await repasteAfter(
    `${AS_ADMIN}
     DO $wipe$ DECLARE r record; BEGIN
       FOR r IN SELECT id FROM public.exam_group_rules LOOP PERFORM public.admin_delete_exam_group_rule(r.id); END LOOP;
       FOR r IN SELECT id FROM public.exam_groups WHERE NOT is_system LOOP PERFORM public.admin_delete_exam_group(r.id); END LOOP;
     END $wipe$;`,
    "json_build_object('groups', (SELECT json_agg(name) FROM public.exam_groups), 'rules', (SELECT count(*) FROM public.exam_group_rules), 'unfiled', (SELECT count(*) FROM public.exam_categories WHERE group_id IS NULL))"
  );
  assert((await snapshot()) === before, "a probe was kept — it must always roll back");
  assert(r.applied, `the re-paste failed: ${r.error}`);
  eq(r.look, { groups: ["Others"], rules: 0, unfiled: 0 }, "the wipe must survive the re-paste");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[11] Others: one row, found one way, put back when it is gone");

const filedUnder = (name) =>
  `(SELECT json_build_object('name', g.name, 'is_system', g.is_system, 'sort_order', g.sort_order)
    FROM public.exam_categories c JOIN public.exam_groups g ON g.id = c.group_id WHERE c.name = '${name}')`;

await test("Others deleted by hand: the next unmatched insert puts it back and lands in it — not unfiled", async () => {
  const before = await snapshot();
  const r = await lookAfter(
    `DELETE FROM public.exam_groups WHERE is_system;
     INSERT INTO public.exam_categories (name) VALUES ('Zz Orphan After Delete'), ('JEE Orphan Probe');`,
    `json_build_object('orphan', ${filedUnder("Zz Orphan After Delete")}, 'jee', ${filedUnder("JEE Orphan Probe")},
                       'system', (SELECT count(*) FROM public.exam_groups WHERE is_system))`
  );
  assert((await snapshot()) === before, "a probe was kept — it must always roll back");
  assert(r.applied, r.error);
  eq(r.look, {
    orphan: { name: "Others", is_system: true, sort_order: 100000 },
    jee: { name: "Engineering", is_system: false, sort_order: await ownValue("select sort_order from public.exam_groups where name = 'Engineering'") },
    system: 1,
  }, "every insert path lands in a group, as the header promises");
});

await test("Others deleted by hand, then a group named Others made in the console: the next paste makes it the system group", async () => {
  // Before: ensure('Others', true) returned the console's ordinary "Others",
  // nothing was flagged, and every paste from then on failed its self-check.
  const r = await lookAfter(
    `DELETE FROM public.exam_groups WHERE is_system;
     ${AS_ADMIN}
     SELECT public.admin_add_exam_group('Others');
     ${MIGRATION_SQL}`,
    "(SELECT json_agg(json_build_object('name', name, 'is_system', is_system, 'sort_order', sort_order)) FROM public.exam_groups WHERE is_system OR public.exam_group_key(name) = 'others')"
  );
  assert(r.applied, `the re-paste failed: ${r.error}`);
  eq(r.look, [{ name: "Others", is_system: true, sort_order: 100000 }], "one Others, flagged, last");
});

await test("…and deleting that group in the console, before any paste, is refused: it is Others now", async () => {
  const r = await lookAfter(
    `DELETE FROM public.exam_groups WHERE is_system;
     ${AS_ADMIN}
     SELECT public.admin_add_exam_group('Others');
     SELECT public.admin_delete_exam_group((SELECT id FROM public.exam_groups WHERE name = 'Others'));`
  );
  // Before: ensure() handed back the group being deleted as "Others", its
  // categories were "moved" into it, and the delete left them all unfiled.
  assert(!r.applied && /The "Others" group cannot be deleted\./.test(r.error), `the delete went through: ${JSON.stringify(r)}`);
});

await test("the system group renamed by hand: a re-paste makes no second one; the trigger, refile and a deleted group all use it", async () => {
  const before = await snapshot();
  // The admin's hand edit, the re-paste, then the three paths that need Others.
  const r = await lookAfter(
    `UPDATE public.exam_groups SET name = 'Misc Exams' WHERE is_system;
     ${MIGRATION_SQL}
     ${AS_ADMIN}
     INSERT INTO public.exam_categories (name) VALUES ('Zz Unmatched Renamed'), ('Zz Refile Renamed');
     INSERT INTO public.exam_group_rules (keyword, group_id) SELECT 'zz refile renamed', id FROM public.exam_groups WHERE name = 'Law';
     SELECT public.admin_refile_exam_categories();
     SELECT public.admin_add_exam_group_rule('zz doomed renamed', 'Zz Doomed Renamed');
     INSERT INTO public.exam_categories (name) VALUES ('Zz Doomed Renamed Paper');
     SELECT public.admin_delete_exam_group((SELECT id FROM public.exam_groups WHERE name = 'Zz Doomed Renamed'));`,
    `json_build_object('system', (SELECT json_agg(name) FROM public.exam_groups WHERE is_system),
                       'unmatched', ${filedUnder("Zz Unmatched Renamed")}->>'name',
                       'refiled', ${filedUnder("Zz Refile Renamed")}->>'name',
                       'orphaned', ${filedUnder("Zz Doomed Renamed Paper")}->>'name')`
  );
  assert((await snapshot()) === before, "a probe was kept — it must always roll back");
  assert(r.applied, r.error);
  // Before: a second, new "Others" appeared; unmatched categories went to the
  // renamed one, while refile and a deleted group's categories used the new one.
  eq(r.look, { system: ["Misc Exams"], unmatched: "Misc Exams", refiled: "Law", orphaned: "Misc Exams" });
});

await test("exam_group_ensure, when another caller makes the same group between its look and its insert, returns that row", async () => {
  // One connection cannot race, so the other caller is a trigger that inserts
  // the group (another spelling of it) the moment ensure() inserts its own.
  const before = await snapshot();
  const r = await lookAfter(
    `CREATE FUNCTION public.zz_exam_groups_race() RETURNS trigger LANGUAGE plpgsql AS $race$
     BEGIN
       IF NEW.name = 'Zz Race Group' THEN
         INSERT INTO public.exam_groups (name, slug, sort_order) VALUES ('ZZ RACE GROUP', 'ignored', 777);
       END IF;
       RETURN NEW;
     END $race$;
     CREATE TRIGGER aaa_zz_exam_groups_race BEFORE INSERT ON public.exam_groups
       FOR EACH ROW EXECUTE FUNCTION public.zz_exam_groups_race();
     CREATE TEMP TABLE zz_race_out AS SELECT public.exam_group_ensure('Zz Race Group') AS got;`,
    `json_build_object('same', (SELECT got FROM zz_race_out) = (SELECT id FROM public.exam_groups WHERE name = 'ZZ RACE GROUP'),
                       'rows', (SELECT count(*) FROM public.exam_groups WHERE public.exam_group_key(name) = 'zzracegroup'))`
  );
  assert((await snapshot()) === before, "a probe was kept — it must always roll back");
  assert(r.applied, `ensure() failed instead of taking the other caller's row: ${r.error}`);
  eq(r.look, { same: true, rows: 1 });
});

// ─── Results ────────────────────────────────────────────────────────────────
await h.close();
console.log("\n" + "─".repeat(60));
console.log(`  ${passed} passed, ${failed} failed, ${knownDefects.length} known defect(s) reported`);
if (failures.length > 0) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  • ${f.name}\n    ${f.error}`);
}
if (knownDefects.length > 0) {
  console.log("\nKnown defects (the migration's owner fixes these; they do not fail this run):");
  for (const k of knownDefects) console.log(`  • ${k.name}\n    ${k.where}`);
}
console.log("─".repeat(60) + "\n");
process.exit(failed > 0 ? 1 : 0);
