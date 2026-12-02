/**
 * EXAM GROUPS — THE PURE HELPERS, AND THE SQL THEY MIRROR
 *
 * Run with: node src/__tests__/exam-groups-helpers.test.mjs
 *
 * src/lib/examGroups.ts is compiled on the fly (esbuild transformSync: the
 * module imports nothing, so no bundle) and driven directly:
 *
 *   [1] normalisation — groupNorm / groupKey / slugifyGroup / tidyName on the
 *       awkward inputs: punctuation, Unicode compatibility forms (NFKC), runs
 *       of whitespace, leading and trailing junk
 *   [2] matchGroupRule — longest keyword wins; equal lengths go to the smaller
 *       keyword whatever the order; identical keywords to the earlier rule;
 *       whole words and word phrases only ("cat" is not in "Education")
 *   [3] ordering and lookup — Others last whatever its sort_order; slugs
 *       found however they are cased or spaced
 *   [4] category → group — unknown and unfiled categories read as Others
 *   [5] the URL — ?group= parsed and canonicalised
 *   [6] THE DATABASE AGREES — PGlite runs the real migration and, for every
 *       name, exam_group_match(name) must pick the keyword matchGroupRule(name,
 *       the database's own rules) picks. The module header promises the two
 *       never disagree on an ASCII name; this is where that promise is held.
 *
 * Skips with exit 0 when esbuild is missing; [6] alone is skipped (with one
 * line) when PGlite is:   npm i --no-save @electric-sql/pglite
 */

import { existsSync, readFileSync } from "fs";
import { createRequire } from "module";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";
import { createHarness, PGLITE_SKIP_LINE } from "./helpers/pgliteHarness.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(resolve(ROOT, "package.json"));

let transformSync;
try {
  ({ transformSync } = require("esbuild"));
} catch (e) {
  console.log(`\n  ⏭  ${e?.message?.split("\n")[0] ?? e} — skipping (this suite needs esbuild)\n`);
  process.exit(0);
}

let passed = 0;
let failed = 0;
const failures = [];
const knownDefects = [];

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

/**
 * A check of the CORRECT behaviour that the module does not have yet: printed
 * as ⚠ and reported, not counted as a failure (this suite writes tests only;
 * the fix belongs to the module's owner). When it passes, it says so — then
 * turn it into a plain test().
 */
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
    knownDefects.push({ name, where });
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message || "Assertion failed");
}

function eq(actual, expected, message) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${message || "Mismatch"}\n       got:  ${a}\n       want: ${b}`);
}

/** Every row of a [input, expected] table through fn; all mismatches reported at once. */
function table(fn, rows, label) {
  const wrong = rows.filter(([input, want]) => fn(input) !== want).map(([input, want]) => `${label}(${JSON.stringify(input)}) = ${JSON.stringify(fn(input))}, want ${JSON.stringify(want)}`);
  assert(wrong.length === 0, wrong.join("\n       "));
}

// ─── The module under test ──────────────────────────────────────────────────
const SOURCE = readFileSync(resolve(ROOT, "src/lib/examGroups.ts"), "utf8");
if (/^\s*import\s/m.test(SOURCE)) {
  console.log("  ❌ src/lib/examGroups.ts now imports something — compile it with esbuild's build() and a bundle instead of transformSync");
  process.exit(1);
}
const { code } = transformSync(SOURCE, { loader: "ts", format: "esm", target: "es2022" });
const G = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);

const group = (id, name, sort_order, is_system = false, slug = G.slugifyGroup(name)) => ({ id, name, slug, sort_order, is_system });
const ENG = group("g-eng", "Engineering", 10);
const BANK = group("g-bank", "Banking & Insurance", 40);
const SSC = group("g-ssc", "SSC", 50);
const LAW = group("g-law", "Law", 100);
const OTHERS = group("g-oth", "Others", 100000, true);
/** Deliberately out of order. */
const GROUPS = [OTHERS, LAW, SSC, ENG, BANK];
const rule = (id, keyword, group_id = "g") => ({ id, keyword, group_id });

console.log("\nEXAM GROUPS — THE PURE HELPERS\n");

// ═════════════════════════════════════════════════════════════════════════════
console.log("[1] Normalisation");

await test("groupNorm: lower-case, every run of non-letters/digits one space, trimmed — across punctuation and Unicode forms", () => {
  table(G.groupNorm, [
    ["MHT-CET  2026", "mht cet 2026"],
    ["  --SBI   PO--  ", "sbi po"],
    ["Banking & Insurance", "banking insurance"],
    ["B.Ed.", "b ed"],
    ["SSC_CGL", "ssc cgl"], //                         an underscore is punctuation, as in SQL's [[:alnum:]]
    ["Newton's Laws", "newton s laws"],
    ["CA (Foundation)", "ca foundation"],
    ["JEE-Advanced/2026", "jee advanced 2026"],
    ["Tier\t1\nExam", "tier 1 exam"],
    ["ＪＥＥ Ｍａｉｎ", "jee main"], //                full-width letters fold (NFKC)
    ["ﬁnance", "finance"], //                          a ligature unfolds
    ["Ⅻ Board", "xii board"], //                      a Roman-numeral sign becomes letters
    ["x²", "x2"],
    ["Café", "café"], //                         e + combining accent composes, so it stays one letter
    ["", ""],
    ["   ", ""],
    ["!!!", ""],
    ["&", ""],
  ], "groupNorm");
});

await test("groupKey is the identity for duplicates: spacing, case and punctuation do not make a new group", () => {
  for (const variants of [["S.S.C.", "ssc", "SSC", " s s c "], ["SSC MTS", "ssc-mts", "SSCMTS", "Ssc_Mts"], ["Banking & Insurance", "banking insurance", "BANKING-INSURANCE"]]) {
    const keys = new Set(variants.map(G.groupKey));
    assert(keys.size === 1, `${variants.join(" / ")} gave ${[...keys].join(", ")}`);
  }
  eq(G.groupKey("Banking & Insurance"), "bankinginsurance");
  eq(G.groupKey("Banking and Insurance") === G.groupKey("Banking & Insurance"), false, "'and' is a word, '&' is not — they are different groups");
  eq(G.groupKey(""), "");
});

await test("slugifyGroup is the URL form: words joined by single hyphens", () => {
  table(G.slugifyGroup, [
    ["Banking & Insurance", "banking-insurance"],
    ["  State   PSC ", "state-psc"],
    ["Commerce & Finance", "commerce-finance"],
    ["Civil Services", "civil-services"],
    ["UNIVERSITY entrance", "university-entrance"],
    ["a--b", "a-b"],
    ["banking-insurance", "banking-insurance"], //   a slug is its own slug
    ["Others", "others"],
    ["", ""],
  ], "slugifyGroup");
});

await test("tidyName stores what was typed, trimmed and with inner whitespace collapsed — case and punctuation kept", () => {
  table(G.tidyName, [
    ["  Police   Exams \t", "Police Exams"],
    ["\nLaw\n", "Law"],
    ["Banking  &  Insurance", "Banking & Insurance"],
    ["S.S.C.", "S.S.C."],
  ], "tidyName");
});

await test("categoryKey and normalizeRuleKeyword are the same rules under the names the panels use", () => {
  assert(G.categoryKey === G.groupKey, "categoryKey must be groupKey — two identity rules would split one category in two");
  assert(G.normalizeRuleKeyword === G.groupNorm, "normalizeRuleKeyword must be groupNorm — the database stores keywords in norm form");
});

await test(
  "a vowel sign is part of its word: Hindi names that differ only by a matra keep different keys (\\p{M} is kept with the letters)",
  () => {
    // Real words, different meanings: yesterday/time, team/lentil, army/year.
    const wrong = [["कल", "काल"], ["दल", "दाल"], ["सेना", "सन"]]
      .filter(([a, b]) => G.groupKey(a) === G.groupKey(b))
      .map(([a, b]) => `"${a}" and "${b}" both key to "${G.groupKey(a)}" (groupNorm("${a}") = "${G.groupNorm(a)}")`);
    assert(wrong.length === 0, `different words, one category:\n       ${wrong.join("\n       ")}`);
  }
);

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[2] matchGroupRule");

const pick = (name, rules) => G.matchGroupRule(name, rules)?.id ?? null;

await test("the longest matching keyword wins, wherever it sits in the list", () => {
  const rules = [rule("jee", "jee", "eng"), rule("jee-adv", "jee advanced", "adv")];
  eq(pick("JEE Advanced 2026", rules), "jee-adv");
  eq(pick("JEE Advanced 2026", [...rules].reverse()), "jee-adv");
  eq(pick("JEE Main", rules), "jee");
});

await test("whole words and word phrases only: 'cat' is not in Education, 'mat' not in Mathematics or CMAT", () => {
  const rules = [rule("cat", "cat"), rule("mat", "mat"), rule("bed", "b ed"), rule("mht", "mht cet")];
  eq(pick("Vocational Education", rules), null);
  eq(pick("Mathematics Olympiad", rules), null);
  eq(pick("CMAT 2027", rules), null);
  eq(pick("MAT 2026", rules), "mat");
  eq(pick("CAT", rules), "cat");
  eq(pick("B.Ed Education", rules), "bed", "a phrase matches across punctuation");
  eq(pick("BEd", rules), null, "…but not across a missing word break");
  eq(pick("MHT-CET 2026", rules), "mht");
  eq(pick("MHTCET", rules), null);
});

await test("equal lengths go to the smaller keyword (code units, as SQL's COLLATE \"C\"), whatever the list order", () => {
  const rules = [rule("ssc", "ssc", "SSC"), rule("mts", "mts", "SSC")];
  eq(pick("SSC MTS", rules), "mts");
  eq(pick("SSC MTS", [...rules].reverse()), "mts");
  const crossGroup = [rule("rpf", "rpf", "Railways"), rule("bsf", "bsf", "Defence")];
  eq(pick("BSF RPF Constable", crossGroup), "bsf");
  eq(pick("BSF RPF Constable", [...crossGroup].reverse()), "bsf");
  eq(pick("Zeta ABC", [rule("z", "zeta"), rule("u", "ZETA"), rule("a", "abc")]), "z", "only the length and the keyword decide — 'zeta' (4) beats 'abc' (3)");
});

await test("two rules with the same keyword: the earlier one wins", () => {
  const rules = [rule("first", "ssc", "g1"), rule("second", "ssc", "g2")];
  eq(pick("SSC CGL", rules), "first");
  eq(pick("SSC CGL", [...rules].reverse()), "second");
  eq(pick("SSC CGL", [rule("a", "SSC"), rule("b", " ssc ")]), "a", "the same keyword in a different spelling is the same keyword");
});

await test("rule keywords are normalised before matching; empty keywords and blank names never match", () => {
  eq(pick("MHT CET 2026", [rule("x", "  MHT-CET ")]), "x");
  eq(pick("Anything", [rule("e", ""), rule("p", "!!"), { id: "n", keyword: null, group_id: "g" }, { id: "u", group_id: "g" }]), null);
  eq(pick("   ", [rule("a", "a")]), null);
  eq(pick("", []), null);
  eq(G.matchGroupRule("JEE Main", []), null);
  const r = rule("jee", "jee");
  assert(G.matchGroupRule("JEE Main", [r]) === r, "it returns the rule object itself, not a copy");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[3] Ordering and lookup");

await test("orderGroups: sort_order, then name (case-insensitive); Others last whatever its sort_order; the input untouched", () => {
  const input = [group("o", "Others", 0, true), group("z", "zeta", 10), group("b", "Beta", 20), group("a", "alpha", 10)];
  const copy = JSON.stringify(input);
  eq(G.orderGroups(input).map((g) => g.id), ["a", "z", "b", "o"]);
  eq(JSON.stringify(input), copy, "orderGroups must not sort in place");
  eq(G.orderGroups([group("n", "OTHERS", -5), group("m", "Medical", 20)]).map((g) => g.id), ["m", "n"], "a group spelled Others counts as Others even without the system flag");
  eq(G.orderGroups(GROUPS).map((g) => g.name), ["Engineering", "Banking & Insurance", "SSC", "Law", "Others"]);
});

await test("orderGroups is total: names only case or an accent tells apart still sort the same way from either input order", () => {
  // Different groups to the database ("Cafe" and "Café" key differently), equal
  // to localeCompare at base sensitivity; the public read hands rows over unsorted.
  const tie = [group("acc", "Café", 10), group("plain", "Cafe", 10), group("up", "CAFE", 10)];
  const ids = (list) => G.orderGroups(list).map((g) => g.id);
  const once = ids(tie);
  eq(ids([...tie].reverse()), once, "the order of the input decided the order of the output");
  eq(ids([tie[1], tie[2], tie[0]]), once);
  eq(once, ["up", "plain", "acc"], "code units break the tie: 'CAFE' < 'Cafe' < 'Café'");
});

await test("isOthersGroup / findOthersGroup: the system group, or one spelled Others; null when there is none", () => {
  assert(G.isOthersGroup(OTHERS) && G.isOthersGroup({ name: "OTHERS", is_system: false }) && G.isOthersGroup({ name: "Renamed", is_system: true }));
  assert(!G.isOthersGroup({ name: "Other", is_system: false }), "'Other' is a different group");
  eq(G.findOthersGroup(GROUPS)?.id, "g-oth");
  eq(G.findOthersGroup([ENG, group("x", "others", 7)])?.id, "x");
  eq(G.findOthersGroup([ENG, LAW]), null);
});

await test("findGroupByName: any spelling of the name; nothing for blank or unknown", () => {
  eq(G.findGroupByName("banking  &  INSURANCE", GROUPS)?.id, "g-bank");
  eq(G.findGroupByName("S.S.C.", GROUPS)?.id, "g-ssc");
  eq(G.findGroupByName("   ", GROUPS), null);
  eq(G.findGroupByName("Medical", GROUPS), null);
});

await test("findGroupBySlug: casing and spacing forgiven; a stale slug still finds its group by name", () => {
  for (const slug of ["banking-insurance", " BANKING-insurance ", "Banking & Insurance", "banking_insurance", "banking insurance"]) {
    eq(G.findGroupBySlug(slug, GROUPS)?.id, "g-bank", `findGroupBySlug(${JSON.stringify(slug)})`);
  }
  const stale = { ...LAW, slug: "law-old" };
  eq(G.findGroupBySlug("law", [stale])?.id, "g-law", "the name's slug is accepted too");
  eq(G.findGroupBySlug("law-old", [stale])?.id, "g-law");
  eq(G.findGroupBySlug("", GROUPS), null);
  eq(G.findGroupBySlug("--", GROUPS), null);
  eq(G.findGroupBySlug("medical", GROUPS), null);
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[4] Category → group");

const CATEGORIES = [
  { id: "c1", name: "JEE Main", group_id: "g-eng" },
  { id: "c2", name: "SBI SO", group_id: "g-bank" },
  { id: "c3", name: "Legacy Exam", group_id: null }, //   unfiled
  { id: "c4", name: "Ghost Exam", group_id: "g-gone" }, // its group was deleted
  { id: "c5", name: "   ", group_id: "g-eng" }, //        no key: skipped
  { id: "c6", name: "gate", group_id: "g-eng" },
  { id: "c7", name: "No Group Key" }, //                   a row from a database without the migration
];

await test("buildCategoryGroupIndex: by category key; unfiled, deleted-group and pre-migration rows read as Others", () => {
  const index = G.buildCategoryGroupIndex(CATEGORIES, GROUPS);
  eq(Object.fromEntries([...index].map(([k, g]) => [k, g.id])), {
    jeemain: "g-eng", sbiso: "g-bank", legacyexam: "g-oth", ghostexam: "g-oth", gate: "g-eng", nogroupkey: "g-oth",
  });
  const bare = G.buildCategoryGroupIndex(CATEGORIES, [ENG, BANK]);
  eq([...bare.keys()], ["jeemain", "sbiso", "gate"], "with no Others group, the strays are left out rather than guessed");
});

await test("buildCategoryGroupIndex: two spellings of one category filed apart — the filed one beats Others, then admin order; row order never decides", () => {
  // "SSCCGL" files nowhere by the rules while "SSC CGL" files under SSC: same key.
  const pairs = [
    [{ id: "a", name: "SSC CGL", group_id: "g-ssc" }, { id: "b", name: "SSCCGL", group_id: "g-oth" }, "g-ssc"],
    [{ id: "a", name: "SSC CGL", group_id: "g-ssc" }, { id: "b", name: "ssc-cgl", group_id: null }, "g-ssc"],
    [{ id: "a", name: "SSC CGL", group_id: "g-ssc" }, { id: "b", name: "Ssc Cgl", group_id: "g-gone" }, "g-ssc"],
    [{ id: "a", name: "Law Exam", group_id: "g-law" }, { id: "b", name: "LAW-EXAM", group_id: "g-eng" }, "g-eng"], // Engineering (10) before Law (100)
  ];
  const wrong = [];
  for (const [x, y, want] of pairs) {
    for (const rows of [[x, y], [y, x]]) {
      const key = G.categoryKey(x.name);
      const got = G.buildCategoryGroupIndex(rows, GROUPS).get(key)?.id;
      if (got !== want) wrong.push(`${rows.map((r) => `${r.name}→${r.group_id}`).join(", ")}: ${got}, want ${want}`);
    }
  }
  assert(wrong.length === 0, wrong.join("\n       "));
});

await test("othersStandIn: the Others a list falls back on — never a real id, the real slug, last in admin order", () => {
  const stand = G.othersStandIn();
  eq(stand, { id: G.OTHERS_STAND_IN_ID, name: "Others", slug: "others", sort_order: 100000, is_system: true });
  assert(G.othersStandIn() !== stand, "a fresh object each time — a caller that edits its copy edits no one else's");
  assert(G.isOthersGroup(stand) && G.findOthersGroup([ENG, stand]) === stand);
  eq(G.orderGroups([stand, LAW, ENG]).map((g) => g.id), ["g-eng", "g-law", G.OTHERS_STAND_IN_ID]);
  eq(G.findGroupBySlug("Others", [ENG, stand])?.id, G.OTHERS_STAND_IN_ID, "?group=others resolves to it");
});

await test("groupOfCategory: spelling variants of a known category; anything unknown or blank is Others (or null without one)", () => {
  const index = G.buildCategoryGroupIndex(CATEGORIES, GROUPS);
  const of = (c, groups = GROUPS, idx = index) => G.groupOfCategory(c, idx, groups)?.id ?? null;
  eq([of("jee  MAIN"), of("JEE-Main"), of(" GATE "), of("sbi so")], ["g-eng", "g-eng", "g-eng", "g-bank"]);
  eq([of("Never Heard Of"), of("Legacy Exam"), of(null), of(undefined), of(""), of("  ")], ["g-oth", "g-oth", "g-oth", "g-oth", "g-oth", "g-oth"]);
  const noOthers = [ENG, BANK];
  const bare = G.buildCategoryGroupIndex(CATEGORIES, noOthers);
  eq([of("JEE Main", noOthers, bare), of("Never Heard Of", noOthers, bare), of(null, noOthers, bare)], ["g-eng", null, null]);
});

await test("examMatchesGroups: nothing selected matches nothing; Others catches the unknown when it is selected", () => {
  const index = G.buildCategoryGroupIndex(CATEGORIES, GROUPS);
  const m = (c, slugs, groups = GROUPS, idx = index) => G.examMatchesGroups(c, slugs, idx, groups);
  eq([m("JEE Main", ["engineering"]), m("JEE Main", []), m("JEE Main", ["ssc", "engineering"]), m("JEE Main", ["others"])], [true, false, true, false]);
  eq([m("Unknown Exam", ["others"]), m(null, ["others"]), m("Unknown Exam", ["engineering"])], [true, true, false]);
  eq(m("SBI SO", ["Banking & Insurance"]), false, "selected slugs are compared as slugs — canonicalise them first");
  const noOthers = [ENG];
  eq(m("Unknown Exam", ["others"], noOthers, G.buildCategoryGroupIndex(CATEGORIES, noOthers)), false);
});

await test("groupCategories: every group in admin order, empty ones included, names sorted; strays under Others", () => {
  const input = [...CATEGORIES];
  const out = G.groupCategories(input, GROUPS);
  eq(out.map((b) => [b.group.id, b.categories.map((c) => c.id)]), [
    ["g-eng", ["c5", "c6", "c1"]], //   "   " < "gate" < "JEE Main", case-insensitively
    ["g-bank", ["c2"]],
    ["g-ssc", []],
    ["g-law", []],
    ["g-oth", ["c4", "c3", "c7"]],
  ]);
  eq(input.map((c) => c.id), CATEGORIES.map((c) => c.id), "the input list keeps its order");
});

await test("groupCategories without an Others row: strays get a stand-in Others at the end, and only when there are strays", () => {
  const out = G.groupCategories(CATEGORIES, [LAW, ENG]);
  const last = out.at(-1);
  eq(last.group, { id: "__others__", name: "Others", slug: "others", sort_order: 100000, is_system: true });
  eq(last.categories.map((c) => c.id), ["c4", "c3", "c7", "c2"].sort((a, b) => {
    const name = (id) => CATEGORIES.find((c) => c.id === id).name;
    return name(a).localeCompare(name(b), undefined, { sensitivity: "base" });
  }));
  eq(out.map((b) => b.group.id), ["g-eng", "g-law", "__others__"]);
  eq(G.groupCategories([CATEGORIES[0]], [ENG]).map((b) => b.group.id), ["g-eng"], "no strays, no stand-in");
  eq(G.groupCategories([], []), []);
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[5] The URL");

await test("parseGroupParam: comma lists and repeats, slugified, de-duplicated, blanks dropped, other params ignored", () => {
  const p = (q) => G.parseGroupParam(new URLSearchParams(q));
  eq(p("group=engineering,ssc&group=SSC&group=Banking%20%26%20Insurance&group=&group=,,&category=JEE%20Main"), ["engineering", "ssc", "banking-insurance"]);
  eq(p("group=%20Civil%20%20Services%20"), ["civil-services"]);
  eq(p("category=GATE"), []);
  eq(p(""), []);
  eq(G.GROUP_PARAM, "group", "the library's links use ?group=");
});

await test("canonicalizeGroupSlugs: snapped onto real slugs, unknown dropped — but only once the groups are known", () => {
  eq(G.canonicalizeGroupSlugs(["engineering", "nope", "Banking & Insurance", "banking-insurance", "LAW"], GROUPS), ["engineering", "banking-insurance", "law"]);
  const asWritten = ["engineering", "nope"];
  assert(G.canonicalizeGroupSlugs(asWritten, []) === asWritten, "with no groups yet (loading, or no migration) the link's filter must be kept as written");
  eq(G.canonicalizeGroupSlugs(["law"], [{ ...LAW, slug: "law-old" }]), ["law-old"], "the group's own slug is what goes back in the URL");
  eq(G.canonicalizeGroupSlugs([], GROUPS), []);
});

await test("the constants the panels and pages share", () => {
  eq([G.OTHERS_GROUP_NAME, G.MAX_GROUP_NAME_LENGTH], ["Others", 50]);
  assert(existsSync(resolve(ROOT, "supabase/migrations", G.EXAM_GROUPS_MIGRATION)), `EXAM_GROUPS_MIGRATION names ${G.EXAM_GROUPS_MIGRATION}, which does not exist`);
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[6] The database's matcher and the JavaScript one agree");

const h = await createHarness({
  migrations: ["20260727000000_exam_categories.sql", G.EXAM_GROUPS_MIGRATION],
  exitIfMissing: false,
});

if (!h) {
  console.log(`  ⏭  ${PGLITE_SKIP_LINE} (the agreement checks need it; everything above ran)`);
} else {
  const RULES = await h.asOwner(() => h.query("select id::text as id, keyword, group_id::text as group_id from public.exam_group_rules order by id"));
  const DB_GROUPS = await h.asOwner(() => h.query("select id::text as id, name, slug, sort_order, is_system from public.exam_groups"));
  const othersId = DB_GROUPS.find((g) => g.is_system)?.id;

  /** What the database says about each name, in one round trip. */
  const sqlSays = (names) =>
    h.asOwner(() =>
      h.query(
        `select t.ord::int as ord,
                public.exam_group_norm(t.name) as norm,
                public.exam_group_key(t.name) as key,
                public.exam_group_slug(t.name) as slug,
                (select m.keyword from public.exam_group_match(t.name) m) as keyword,
                public.exam_group_for_category(t.name)::text as group_id
         from jsonb_array_elements_text($1::jsonb) with ordinality as t(name, ord)
         order by t.ord`,
        [JSON.stringify(names)]
      )
    );

  /** Every way the two sides can differ on these names, as readable lines. */
  async function disagreements(names) {
    const sql = await sqlSays(names);
    const reversed = [...RULES].reverse();
    const diffs = [];
    names.forEach((name, i) => {
      const s = sql[i];
      const js = G.matchGroupRule(name, RULES);
      const jsReversed = G.matchGroupRule(name, reversed);
      const where = (r) => r?.group_id ?? othersId;
      const show = JSON.stringify(name);
      if (s.norm !== G.groupNorm(name)) diffs.push(`${show}: norm sql "${s.norm}" vs js "${G.groupNorm(name)}"`);
      if (s.key !== G.groupKey(name)) diffs.push(`${show}: key sql "${s.key}" vs js "${G.groupKey(name)}"`);
      if (s.slug !== G.slugifyGroup(name)) diffs.push(`${show}: slug sql "${s.slug}" vs js "${G.slugifyGroup(name)}"`);
      if ((s.keyword ?? null) !== (js?.keyword ?? null)) diffs.push(`${show}: sql picks '${s.keyword}', js picks '${js?.keyword}'`);
      if ((jsReversed?.keyword ?? null) !== (js?.keyword ?? null)) diffs.push(`${show}: js picks '${js?.keyword}', or '${jsReversed?.keyword}' with the rules reversed`);
      if (s.group_id !== where(js)) diffs.push(`${show}: sql files it under ${s.group_id}, js under ${where(js)}`);
    });
    return diffs;
  }

  // The hard cases, by hand: [name, the keyword both sides must pick (null = none)].
  const FIXED = [
    ["JEE Main", "jee"], ["JEE-Advanced 2026", "jee"], ["MHT-CET 2026", "mht cet"], ["MHT CET", "mht cet"], ["MHTCET", "mhtcet"],
    ["B.Ed Education", "b ed"], ["Vocational Education", null], ["Mathematics Olympiad", null], ["CMAT 2027", "cmat"], ["CAT", "cat"],
    ["GATE CSE", "gate"], ["SSC JE", "ssc"], ["SSC MTS", "mts"], ["SSC GD Constable", "gd constable"], ["IBPS RRB PO", "ibps"],
    ["RRB NTPC", "ntpc"], ["UPSC CDS", "upsc"], ["BSF RPF Constable", "bsf"], ["ICAR NEET", "icar"], ["NEST NIFT", "nest"],
    ["TGT PGT PRT", "pgt"], ["CA Foundation", "ca foundation"], ["CA Inter", "ca inter"], ["AIIMS INI-CET", "ini cet"],
    ["CLAT 2027", "clat"], ["MH CET Law", "mh cet law"], ["UGC NET Paper 1", "ugc net"], ["CSIR NET JRF", "csir net"],
    ["Super TET", "super tet"], ["State Bank PO", "bank"], ["Air Force AFCAT", "air force"], ["Banking & Insurance", "insurance"],
    ["Delhi Police Constable", null], ["My Weird Exam", null], ["", null], ["   ", null], ["!!!", null],
    ["ssc_cgl", "cgl"], //   the underscore splits the words on both sides; 'cgl' < 'ssc' at equal length
    // A stage word is no keyword ('prelims' would outrank every acronym below),
    // and "NCHM JEE" is hotel management, not 'jee'.
    ["SBI PO Prelims", "sbi"], ["IBPS Clerk Prelims", "ibps"], ["BPSC Prelims", "bpsc"], ["UPSC Prelims", "upsc"],
    ["NABARD Grade A Prelims", "nabard"], ["NCHM JEE", "nchm"], ["NCHMCT JEE", "nchmct"],
  ];

  await test(`the slugs the migration gave its groups are slugifyGroup(name), and their keys groupKey(name)`, async () => {
    assert(DB_GROUPS.length === 15 && RULES.length > 100, `expected the seeded 15 groups and 100+ rules, got ${DB_GROUPS.length} and ${RULES.length}`);
    const wrong = DB_GROUPS.filter((g) => g.slug !== G.slugifyGroup(g.name)).map((g) => `${g.name}: stored slug ${g.slug} vs ${G.slugifyGroup(g.name)}`);
    // The URL's ?group= slugs are made on both sides: by the trigger, and by the library's parser.
    const diffs = [...wrong, ...(await disagreements(DB_GROUPS.map((g) => g.name)))];
    assert(diffs.length === 0, diffs.join("\n       "));
  });

  await test(`${FIXED.length} hand-picked names: both pick the keyword written down here, and file under the same group`, async () => {
    const names = FIXED.map(([n]) => n);
    const sql = await sqlSays(names);
    const expected = FIXED.map(([n, k], i) => ((sql[i].keyword ?? null) === k ? null : `${JSON.stringify(n)}: sql picks '${sql[i].keyword}', expected '${k}'`)).filter(Boolean);
    const diffs = [...expected, ...(await disagreements(names))];
    assert(diffs.length === 0, `${diffs.length} problem(s):\n       ${diffs.slice(0, 12).join("\n       ")}`);
  });

  /** Deterministic ASCII names made of the seeded keywords, noise words and every kind of separator. */
  function generatedNames(howMany) {
    let seed = 20261202;
    const rnd = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const pickOne = (list) => list[Math.floor(rnd() * list.length)];
    const WORDS = [
      ...RULES.map((r) => r.keyword),
      ...RULES.flatMap((r) => r.keyword.split(" ")),
      "Exam", "Test", "2026", "2027", "Tier", "I", "II", "Paper", "Main", "Prelims", "Mains", "Mock", "Grade", "A", "B",
      "PO", "Clerk", "Officer", "Junior", "Senior", "Board", "Education", "Mathematics", "Vocational", "Catalyst", "Matrix",
      "Category", "Bedrock", "Nested", "Networks", "Lawn", "Navy Seal", "Rail",
    ];
    const JOINTS = [" ", " ", " ", "  ", "-", " - ", ".", ". ", "/", " & ", ", ", "_", " (", ") ", "'", ": ", "\t", "+"];
    const recase = (w) => {
      const r = rnd();
      return r < 0.35 ? w.toUpperCase() : r < 0.6 ? w.toLowerCase() : w.replace(/\b\w/g, (c) => c.toUpperCase());
    };
    const names = [];
    while (names.length < howMany) {
      const n = 1 + Math.floor(rnd() * 5);
      let name = rnd() < 0.1 ? pickOne(JOINTS) : "";
      for (let i = 0; i < n; i++) name += (i ? pickOne(JOINTS) : "") + recase(pickOne(WORDS));
      if (rnd() < 0.15) name += pickOne(JOINTS);
      names.push(name);
    }
    return names;
  }

  await test("500 generated names — every seeded keyword, phrase halves, near-misses, every separator — agree", async () => {
    const names = generatedNames(500);
    assert(names.every((n) => /^[\x00-\x7f]*$/.test(n)), "the generator must stay ASCII — that is the promise being tested");
    const diffs = await disagreements(names);
    const matched = (await sqlSays(names)).filter((r) => r.keyword).length;
    assert(diffs.length === 0, `${diffs.length} disagreement(s):\n       ${diffs.slice(0, 10).join("\n       ")}`);
    assert(matched > 300 && matched < 500, `the generator is too tame (${matched} of 500 names matched a rule)`);
  });

  await test("beyond ASCII the two may part ways, as the module header says — reported, not required", async () => {
    const names = ["ＪＥＥ Main", "Café Éclair Exam", "İstanbul Board", "x² Olympiad", "गति परीक्षा"];
    const diffs = await disagreements(names);
    console.log(`     (${names.length} non-ASCII names: ${diffs.length === 0 ? "no disagreement on this database" : `${diffs.length} difference(s), e.g. ${diffs[0]}`})`);
  });

  await h.close();
}

// ─── Results ────────────────────────────────────────────────────────────────
console.log("\n" + "─".repeat(60));
console.log(`  ${passed} passed, ${failed} failed, ${knownDefects.length} known defect(s) reported`);
if (failures.length > 0) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  • ${f.name}\n    ${f.error}`);
}
if (knownDefects.length > 0) {
  console.log("\nKnown defects (the module's owner fixes these; they do not fail this run):");
  for (const k of knownDefects) console.log(`  • ${k.name}\n    ${k.where}`);
}
console.log("─".repeat(60) + "\n");
process.exit(failed > 0 ? 1 : 0);
