/**
 * THE ADMIN CONSOLE SEES EVERY ACCOUNT, NOT THE NEWEST 1,000
 *
 * Run with: node src/__tests__/admin-list-row-cap.test.mjs
 *
 * PostgREST caps every response at the project's max-rows — 1,000 on Supabase
 * unless someone changes it — and admin_get_all_users / admin_get_all_exams
 * both RETURN TABLE, so the cap applies to them. The console called each once.
 * Both functions sort newest first, so the oldest accounts silently fell off:
 * "1,000 sign-ups this year" with empty bars for January to April, DAU/MAU
 * missing older users who came back, and older creators impossible to find in
 * search, so nobody could grant them permissions. Nothing errored; the
 * numbers were just short.
 *
 * Two things are pinned:
 *
 *   PAGED      both lists go through fetchAllRows, never a bare single call.
 *   CORRECT    the real helper, run through the real supabase-js client against
 *              a fake PostgREST that enforces the cap, returns every row once
 *              — including when a sign-up lands between two pages.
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

const ADMIN = readFileSync(resolve(ROOT, "src/pages/AdminDashboard.tsx"), "utf-8");

/** The newest migration that (re)defines a function: the one the database runs. */
function latestDefinition(name) {
  const dir = resolve(ROOT, "supabase/migrations");
  const pattern = new RegExp(`create\\s+or\\s+replace\\s+function\\s+(public\\.)?${name}\\s*\\(`, "i");
  const files = readdirSync(dir).filter(f => f.endsWith(".sql")).sort();
  for (const file of files.reverse()) {
    const sql = readFileSync(resolve(dir, file), "utf-8");
    const match = pattern.exec(sql);
    if (match) return { file, body: sql.slice(match.index, match.index + 600) };
  }
  throw new Error(`no migration defines ${name}`);
}

console.log("\nTHE ADMIN CONSOLE SEES EVERY ACCOUNT, NOT THE NEWEST 1,000\n");
console.log("1. paged");

await test("both list RPCs still return tables, so the row cap applies to them", () => {
  for (const fn of ["admin_get_all_users", "admin_get_all_exams"]) {
    const { file, body } = latestDefinition(fn);
    assert(
      /returns\s+table/i.test(body),
      `${fn} (${file}) no longer RETURNS TABLE — if it now returns one json value, the cap no longer applies and fetchAllRows can go`
    );
  }
});

await test("the console loads both lists through fetchAllRows", () => {
  assert(ADMIN.includes("fetchAllRows('admin_get_all_users')"), "users are not paged");
  assert(ADMIN.includes("fetchAllRows('admin_get_all_exams')"), "exams are not paged");
  assert(
    !/\(supabase\.rpc as any\)\(\s*'admin_get_all_(users|exams)'\s*\)\s*;/.test(ADMIN),
    "a bare single call is back — it returns at most 1,000 rows"
  );
});

await test("pages are ordered on a unique key", () => {
  assert(ADMIN.includes(".order('id', { ascending: true })"), "without an id tie-breaker, rows sharing a created_at can repeat or vanish across pages");
});

console.log("\n2. correct");

let transformSync;
let createClient;
try {
  ({ transformSync } = require("esbuild"));
  ({ createClient } = require("@supabase/supabase-js"));
} catch (e) {
  console.log(`  ⏭  ${e?.message?.split("\n")[0] ?? e} — skipping (needs esbuild + @supabase/supabase-js)`);
}

if (transformSync && createClient) {
  // The helper's own source, so this exercises what ships rather than a copy.
  const start = ADMIN.indexOf("const RPC_PAGE_SIZE");
  const end = ADMIN.indexOf("const formatCount");
  const helperJs = transformSync(ADMIN.slice(start, end) + "\nreturn fetchAllRows;", { loader: "ts" }).code;

  const MAX_ROWS = 1000;
  const load = async (total, { insertAfterFirstPage = false } = {}) => {
    let table = Array.from({ length: total }, (_, i) => ({
      id: `id-${String(i).padStart(5, "0")}`,
      // Every pair of rows shares a timestamp, so the id tie-breaker matters.
      created_at: new Date(Date.UTC(2026, 0, 1) + Math.floor(i / 2) * 3_600_000).toISOString(),
    }));
    let requests = 0;
    const fakePostgrest = async (url) => {
      const params = new URL(url).searchParams;
      requests++;
      assert(params.get("order") === "created_at.asc,id.asc", `unexpected order ${params.get("order")}`);
      const offset = Number(params.get("offset") ?? 0);
      const limit = Math.min(Number(params.get("limit") ?? Infinity), MAX_ROWS);
      const page = table.slice(offset, offset + limit);
      if (insertAfterFirstPage && requests === 1) {
        table = [...table, { id: "id-signup", created_at: new Date(Date.UTC(2027, 0, 1)).toISOString() }];
      }
      return new Response(JSON.stringify(page), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    const supabase = createClient("http://postgrest.test", "anon", { global: { fetch: fakePostgrest } });
    const fetchAllRows = new Function("supabase", helperJs)(supabase);
    const rows = await fetchAllRows("admin_get_all_users");
    return { rows, unique: new Set(rows.map(r => r.id)).size, requests };
  };

  await test("a small project is one request", async () => {
    const r = await load(152);
    assert(r.rows.length === 152 && r.requests === 1, `got ${r.rows.length} rows in ${r.requests} requests`);
  });

  await test("exactly 1,000 rows is not mistaken for the whole list without checking", async () => {
    const r = await load(1000);
    assert(r.rows.length === 1000 && r.requests === 2, `got ${r.rows.length} rows in ${r.requests} requests`);
  });

  await test("past the cap, every row arrives once", async () => {
    const r = await load(2345);
    assert(r.rows.length === 2345, `got ${r.rows.length} of 2345 — the cap is truncating again`);
    assert(r.unique === 2345, `${r.rows.length - r.unique} rows arrived twice`);
  });

  await test("a sign-up between two pages joins the end instead of duplicating a row", async () => {
    const r = await load(2345, { insertAfterFirstPage: true });
    assert(r.rows.length === 2346 && r.unique === 2346, `got ${r.rows.length} rows, ${r.unique} unique`);
  });
}

console.log("\n" + "-".repeat(60));
console.log(`  ${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  - ${f.name}\n    ${f.error}`);
  console.log("-".repeat(60));
  process.exit(1);
}
console.log("-".repeat(60) + "\n");
