/**
 * CUSTOM TESTS — THE CLIENT CALLS EXACTLY THE FUNCTIONS THE SQL DEFINES
 *
 * Run with: node src/__tests__/custom-tests-contract.test.mjs
 *
 * PostgREST finds a function by its name AND its argument names: a wrapper
 * that sends `p_testId` where the SQL says `p_test_id` fails at runtime with a
 * "could not find the function" that reads exactly like an unpasted migration.
 * This holds the two side by side, statically:
 *
 *   [1] api.ts         every call("…", {…}) it makes: the function name and
 *                      the keys of its argument object
 *   [2] the SQL        every CREATE OR REPLACE FUNCTION public.custom_test_* /
 *                      admin_custom_test_* in 20261204000000_custom_tests.sql
 *                      (internal custom_test__* helpers excluded), and every
 *                      public.ct_* in the files pasted after it (FOLLOW_UPS):
 *                      same names, same argument names, and a wrapper for each
 *                      one. When the first file is not on disk yet, prints SKIP
 *                      and holds api.ts to the signatures in
 *                      docs/custom-tests-contract.md
 *   [3] one door       no file under src/ but api.ts calls rpc("custom_test…")
 *                      or rpc("ct_…")
 *
 * A function added in a later file is named ct_*, never custom_test_*: the
 * first file's self-check refuses any custom_test* function it does not list,
 * and it must stay safe to paste again ([2] holds that too).
 *
 * Reads source text only (CRLF normalised); no build, no network.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { dirname, join, relative, resolve } from "path";
import { fileURLToPath } from "url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const API = resolve(ROOT, "src/lib/customTests/api.ts");
const SQL = resolve(ROOT, "supabase/migrations/20261204000000_custom_tests.sql");
/** Pasted after SQL, in this order. The app works without them (api.ts reads "no such function" as "cannot say"). */
const FOLLOW_UPS = ["20261209000000_custom_tests_had_before.sql"].map((f) => resolve(ROOT, "supabase/migrations", f));
/** The functions the browser may call: the first file's, and a follow-up's ct_*. */
const NAME = "(?:admin_)?custom_test_[a-z0-9_]*|ct_[a-z0-9_]+";
const DOC = resolve(ROOT, "docs/custom-tests-contract.md");

let passed = 0;
let failed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}`);
    console.log(`     → ${e?.message ?? e}`);
    failed++;
    failures.push({ name, error: e?.message ?? String(e) });
  }
}

const read = (path) => readFileSync(path, "utf8").replace(/\r\n?/g, "\n");

/** The text between a bracket at `open` and its partner; strings are skipped. */
function balanced(text, open) {
  const pairs = { "(": ")", "{": "}", "[": "]" };
  const stack = [];
  let quote = null;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") quote = ch;
    else if (pairs[ch]) stack.push(pairs[ch]);
    else if (ch === stack[stack.length - 1]) {
      stack.pop();
      if (stack.length === 0) return text.slice(open + 1, i);
    }
  }
  throw new Error(`unbalanced bracket at offset ${open}`);
}

/** Split at commas that are not inside brackets. */
function topLevelParts(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if ("({[".includes(ch)) depth++;
    else if (")}]".includes(ch)) depth--;
    else if (ch === "," && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** name → [argument names], from api.ts's call("name", {...}) / call("name", undefined). */
function apiCalls(source) {
  const calls = new Map();
  const re = /\bcall\s*(?:<[^>]*>)?\s*\(\s*"([a-z_]+)"\s*,\s*/g;
  let m;
  while ((m = re.exec(source))) {
    const name = m[1];
    const at = re.lastIndex;
    let args = [];
    if (source[at] === "{") {
      args = topLevelParts(balanced(source, at)).map((part) => part.split(":")[0].trim());
    } else if (!source.startsWith("undefined", at)) {
      throw new Error(`${name}: the argument is neither an object literal nor undefined`);
    }
    if (calls.has(name)) throw new Error(`${name} is called twice in api.ts — one wrapper per function`);
    calls.set(name, args);
  }
  return calls;
}

/** name → [argument names], from CREATE OR REPLACE FUNCTION public.<name>(…). */
function sqlFunctions(source) {
  const fns = new Map();
  const re = new RegExp(`CREATE\\s+OR\\s+REPLACE\\s+FUNCTION\\s+public\\.(${NAME})\\s*\\(`, "gi");
  let m;
  while ((m = re.exec(source))) {
    const name = m[1].toLowerCase();
    if (name.startsWith("custom_test__")) continue;
    const inside = balanced(source, re.lastIndex - 1);
    const args = topLevelParts(inside).map((part) => part.split(/\s+/)[0].replace(/"/g, "").toLowerCase());
    if (fns.has(name) && JSON.stringify(fns.get(name)) !== JSON.stringify(args)) {
      throw new Error(`${name} is declared twice with different arguments (an overload — the contract forbids them)`);
    }
    fns.set(name, args);
  }
  return fns;
}

/** name → [argument names], from the signatures written in the contract doc. */
function docFunctions(source) {
  const flat = source.replace(/\s+/g, " ");
  const fns = new Map();
  for (const m of flat.matchAll(new RegExp(`\\b(${NAME})\\(([^)]*)\\)`, "g"))) {
    if (m[1].startsWith("custom_test__") || fns.has(m[1])) continue;
    fns.set(m[1], topLevelParts(m[2]).map((part) => part.split(" ")[0]));
  }
  return fns;
}

function compare(expected, actual, where) {
  const problems = [];
  for (const [name, args] of expected) {
    if (!actual.has(name)) {
      problems.push(`${name}: no wrapper in api.ts`);
      continue;
    }
    const sent = actual.get(name);
    if (JSON.stringify([...sent].sort()) !== JSON.stringify([...args].sort())) {
      problems.push(`${name}: api.ts sends (${sent.join(", ")}) but ${where} declares (${args.join(", ")})`);
    }
  }
  for (const name of actual.keys()) {
    if (!expected.has(name)) problems.push(`${name}: called by api.ts but not in ${where}`);
  }
  return problems;
}

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) yield* walk(path);
    else if (/\.(ts|tsx|js|jsx)$/.test(entry)) yield path;
  }
}

console.log("\nCUSTOM TESTS — THE CLIENT AGAINST THE SQL\n");

const apiSource = read(API);
const calls = apiCalls(apiSource);
const docFns = docFunctions(read(DOC));

console.log("[1] api.ts");
test("api.ts wraps every function, each with its argument object", () => {
  if (calls.size < 21) throw new Error(`only ${calls.size} calls found: ${[...calls.keys()].join(", ")}`);
  for (const [name, args] of calls) {
    for (const a of args) if (!/^p_[a-z_]+$/.test(a)) throw new Error(`${name}: argument "${a}" is not a p_ name`);
  }
});
test("every rpc in api.ts goes through call() — no second path that this test cannot read", () => {
  const rpcs = apiSource.match(/\.rpc\b/g) ?? [];
  if (rpcs.length !== 1) throw new Error(`expected the one supabase.rpc inside call(), found ${rpcs.length}`);
});

console.log("\n[2] the SQL");
if (existsSync(SQL)) {
  const first = sqlFunctions(read(SQL));
  const sqlFns = new Map(first);
  test("each file pasted after the first is on disk and adds only ct_* functions — the first file's self-check refuses a custom_test* name it does not list", () => {
    for (const path of FOLLOW_UPS) {
      const rel = relative(ROOT, path).replace(/\\/g, "/");
      if (!existsSync(path)) throw new Error(`${rel} is not on disk`);
      const added = sqlFunctions(read(path));
      if (added.size === 0) throw new Error(`${rel} defines no function the browser calls`);
      for (const [name, args] of added) {
        if (!name.startsWith("ct_")) throw new Error(`${rel} defines ${name}: name it ct_*, or the first file cannot be pasted again`);
        if (first.has(name) || sqlFns.has(name)) throw new Error(`${name} is defined in two files`);
        sqlFns.set(name, args);
      }
    }
    if ([...first.keys()].some((n) => n.startsWith("ct_"))) throw new Error("the first file defines a ct_* function");
  });
  test("the migration defines the functions the contract names", () => {
    const missing = [...docFns.keys()].filter((n) => !sqlFns.has(n));
    if (missing.length) throw new Error(`not in the SQL: ${missing.join(", ")}`);
  });
  test("every name and argument in api.ts matches the SQL exactly, and every function has a wrapper", () => {
    const problems = compare(sqlFns, calls, "the SQL");
    if (problems.length) throw new Error(problems.join("\n       "));
  });
} else {
  console.log(`  ⏭  SKIP — ${relative(ROOT, SQL)} is not on disk yet; holding api.ts to docs/custom-tests-contract.md`);
}
test("every name and argument in api.ts matches the signatures in the contract doc", () => {
  if (docFns.size < 21) throw new Error(`only ${docFns.size} signatures read from the doc`);
  const problems = compare(docFns, calls, "docs/custom-tests-contract.md");
  if (problems.length) throw new Error(problems.join("\n       "));
});

console.log("\n[3] one door");
test("no file under src/ but api.ts calls rpc('custom_test…'), rpc('admin_custom_test…') or rpc('ct_…')", () => {
  const offenders = [];
  const re = /\brpc\b[^(\n]*\(\s*["'`](?:(?:admin_)?custom_test|ct_)/;
  for (const path of walk(resolve(ROOT, "src"))) {
    const rel = relative(ROOT, path).replace(/\\/g, "/");
    if (rel === "src/lib/customTests/api.ts" || rel.startsWith("src/__tests__/")) continue;
    if (re.test(read(path))) offenders.push(rel);
  }
  if (offenders.length) throw new Error(`direct calls outside api.ts: ${offenders.join(", ")}`);
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed) {
  for (const f of failures) console.log(`  ✗ ${f.name}\n    ${f.error}`);
  process.exit(1);
}
