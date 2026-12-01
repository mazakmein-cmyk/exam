/**
 * THE COUNT THE ADMIN PANEL LOADS A STARTER SYLLABUS ON, AGAINST THE REAL TABLE
 *
 * Run:  node src/__tests__/starter-syllabus-count-db.test.mjs
 *
 * The Topics panel decides "does this exam hold anything from its starter
 * file?" with one HEAD count on syllabus_nodes (countStarterEntries in
 * src/lib/adminTopics.ts):
 *
 *     root_id = <the exam>  AND  origin = 'seed'  AND  level > 1
 *
 * and when the answer is 0 for an exam in use, it LOADS the file without
 * anyone pressing a button. The jsdom suite only ever sees a fake of that
 * read, so this file runs the same three conditions on the real migration in
 * PGlite and pins what they rest on:
 *
 *   - a signed-in browser may make the read at all (grant + row level security);
 *   - a load gives the EXAM'S OWN ROW origin 'seed' too, and that row's root_id
 *     is its own id — so without `level > 1` an exam a load created would read
 *     as "holds starter entries" for as long as it holds anything at all;
 *   - entries the AI or an admin made never count, entries a load made always
 *     do, and a load into an exam somebody else created counts from then on.
 *
 * Needs PGlite; SKIPs and exits 0 without it.
 */

import { readFileSync } from "fs";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";
import { createHarness } from "./helpers/pgliteHarness.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const h = await createHarness();

let passed = 0;
let failed = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}\n     → ${e?.message ?? e}`);
    failed++;
    failures.push(name);
  }
}
const eq = (a, b, m) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m || "mismatch"}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
};
const assert = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };

const FILE = [
  { name: "Physics", chapters: [{ name: "Laws of Motion", topics: ["Friction", "Newton's Laws"] }] },
  { name: "Chemistry", chapters: [{ name: "Organic Chemistry", topics: ["Alkanes"] }] },
];
const ENTRIES = 7; // 2 subjects + 2 chapters + 3 topics; the exam itself is not one of them

const browser = await h.createUser({ email: "creator@example.in" });
/** The panel's count, exactly as PostgREST would run it for a signed-in browser. */
const starterEntries = (exam) =>
  h.asUser(browser, "creator@example.in", () =>
    h.value("select count(*)::int from public.syllabus_nodes where root_id = $1 and origin = 'seed' and level > 1", [exam]));
/** The same without `level > 1`: what the count would say if the exam's own row were let in. */
const withTheExamRow = (exam) =>
  h.asUser(browser, "creator@example.in", () =>
    h.value("select count(*)::int from public.syllabus_nodes where root_id = $1 and origin = 'seed'", [exam]));
const examOf = (name) => h.asOwner(() => h.one("select id, origin from public.syllabus_nodes where parent_id is null and norm_key = public.syllabus_norm_key($1)", [name]));
const childrenOf = (exam, level) => h.asOwner(() => h.query("select id, name, origin from public.syllabus_nodes where root_id = $1 and level = $2 order by name", [exam, level]));
const load = (exam) => h.asAdmin(() => h.rpc("admin_syllabus_seed", { p_exam: exam, p_tree: FILE }));

console.log("\n  The starter count the admin panel loads on, on the real table\n");

await test("the source asks for exactly these three conditions, as a HEAD count", () => {
  const lib = readFileSync(resolve(ROOT, "src/lib/adminTopics.ts"), "utf8").replace(/\r\n/g, "\n");
  const at = lib.indexOf("export const countStarterEntries");
  assert(at > 0, "countStarterEntries is gone from adminTopics.ts");
  const body = lib.slice(at, lib.indexOf("\n};", at));
  for (const needle of ['.from("syllabus_nodes")', '{ count: "exact", head: true }', '.eq("root_id", rootId)', '.eq("origin", "seed")', '.gt("level", 1)']) {
    assert(body.includes(needle), `countStarterEntries no longer has ${needle} — this file tests a query the panel does not make`);
  }
  assert(body.includes('typeof count !== "number"'), "an answer with no count must be a failure, never a 0");
});

await test("an exam a load created: the count is the file's entries — its own row, also origin 'seed', is not one of them", async () => {
  const first = await load("Zeta Entrance");
  eq([first.created, first.existing], [ENTRIES, 0], "the load");
  const exam = await examOf("Zeta Entrance");
  eq(exam.origin, "seed", "a load gives the exam's own row origin 'seed'");
  eq(await starterEntries(exam.id), ENTRIES, "what the panel counts, as a signed-in browser");
  eq(await withTheExamRow(exam.id), ENTRIES + 1, "the exam's own row has root_id = its own id: this is the row `level > 1` keeps out");
});

await test("emptied of its list and holding only what an admin or the AI put there, that exam counts 0 — not 1", async () => {
  const exam = await examOf("Zeta Entrance");
  for (const subject of await childrenOf(exam.id, 2)) await h.asAdmin(() => h.rpc("admin_syllabus_delete", { p_node: subject.id }));
  eq(await starterEntries(exam.id), 0, "nothing of the file is left");
  await h.asAdmin(() => h.rpc("admin_syllabus_add", { p_parent: exam.id, p_name: "General Studies" }));
  await h.asService(() => h.query("select public.syllabus_resolve_child($1, 'Quant', 'ai')", [exam.id]));
  eq((await childrenOf(exam.id, 2)).map((s) => s.origin).sort(), ["admin", "ai"], "one entry by hand, one from the AI");
  eq(await starterEntries(exam.id), 0, "neither is a starter entry");
  eq(await withTheExamRow(exam.id), 1, "the exam's own row alone would have made this exam read as loaded");
});

await test("an exam somebody else created counts 0 until its file is loaded into it, and the file's entries after", async () => {
  await h.asAdmin(() => h.rpc("admin_syllabus_add", { p_parent: null, p_name: "Yotta Entrance" }));
  const exam = await examOf("Yotta Entrance");
  eq(exam.origin, "admin", "added by hand");
  await h.asService(() => h.query("select public.syllabus_resolve_child($1, 'Physics', 'ai')", [exam.id]));
  eq(await starterEntries(exam.id), 0, "the AI's own 'Physics' is not a starter entry");

  const loaded = await load("Yotta Entrance");
  eq([loaded.created, loaded.existing], [ENTRIES - 1, 1], "the AI's Physics was kept, the rest created");
  eq((await examOf("Yotta Entrance")).origin, "admin", "the exam's own row keeps whoever made it");
  eq(await starterEntries(exam.id), ENTRIES - 1, "every entry the load created counts; the one it found does not");
  eq(await withTheExamRow(exam.id), ENTRIES - 1, "and there is no 'seed' exam row here to add one");
});

await test("pruning leaves the count above 0 for as long as one starter entry is left", async () => {
  const exam = await examOf("Yotta Entrance");
  const chemistry = (await childrenOf(exam.id, 2)).find((s) => s.name === "Chemistry");
  await h.asAdmin(() => h.rpc("admin_syllabus_delete", { p_node: chemistry.id }));
  const left = await starterEntries(exam.id);
  assert(left > 0 && left < ENTRIES - 1, `some of the list is gone and some is left: ${left}`);
});

await h.close();
console.log(`\n${"─".repeat(60)}\n  ${passed} passed, ${failed} failed`);
if (failed) console.log("  failed:\n   - " + failures.join("\n   - "));
console.log("─".repeat(60) + "\n");
process.exit(failed ? 1 : 0);
