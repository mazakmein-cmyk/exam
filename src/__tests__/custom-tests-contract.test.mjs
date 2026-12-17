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
 *                      public.ct_* in the files pasted after it (FOLLOW_UPS:
 *                      had_before, then ask): same names, same argument names,
 *                      and a wrapper for each one — except EDGE_ONLY
 *                      (ct_ask_begin, ct_ask__finish), which only the edge
 *                      function calls: api.ts must have NO wrapper for them.
 *                      When the first file is not on disk yet, prints SKIP and
 *                      holds api.ts to the signatures in
 *                      docs/custom-tests-contract.md
 *   [3] one door       no file under src/ but api.ts calls rpc("custom_test…")
 *                      or rpc("ct_…"); no file under src/ but
 *                      src/lib/customTests/ask/admin.ts calls rpc("admin_ct_…")
 *                      (passes while that file is not written yet), and what
 *                      it calls matches the ask file's arguments
 *   [4] the edge function  every .rpc("name", {...}) in
 *                      supabase/functions/custom-test-ask/*.ts names a ct_* or
 *                      admin_ct_* function that 20261210000000_custom_tests_ask.sql
 *                      defines, and sends exactly its argument names (every
 *                      required one, none it does not have); it calls every
 *                      EDGE_ONLY function, so the exemption cannot hide a
 *                      browser function. Read from the code alone (TypeScript's
 *                      parser drops comments: a commented .rpc is no call);
 *                      any other reference to rpc is a problem, and a
 *                      variable argument must be declared once, never written
 *                      again. [1] also holds every call(…) in api.ts to a
 *                      literal name; [3] also refuses a function's name as a
 *                      string outside its door (a name kept in a variable)
 *   [5] the checks bite  each check of [1]–[4] run on doctored text must fail
 *
 * A function added in a later file is named ct_* (admin_ct_* for the admin's),
 * never custom_test_*: the first file's self-check refuses any custom_test*
 * function it does not list, and it must stay safe to paste again ([2] holds
 * that too).
 *
 * Reads source text only (CRLF normalised); no build, no network.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { createRequire } from "module";
import { dirname, join, relative, resolve } from "path";
import { fileURLToPath } from "url";

// TypeScript's own parser, only to drop comments and to count every reference
// to "rpc" — a regex cannot tell a comment or a string from code.
const ts = createRequire(import.meta.url)("typescript");

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const API = resolve(ROOT, "src/lib/customTests/api.ts");
const SQL = resolve(ROOT, "supabase/migrations/20261204000000_custom_tests.sql");
/** Pasted after SQL, in this order. The app works without them (api.ts reads "no such function" as "cannot say"). */
const ASK_FILE = "20261210000000_custom_tests_ask.sql";
const FOLLOW_UPS = ["20261209000000_custom_tests_had_before.sql", ASK_FILE].map((f) => resolve(ROOT, "supabase/migrations", f));
const ASK_SQL = resolve(ROOT, "supabase/migrations", ASK_FILE);
/** The functions the browser may call: the first file's, and a follow-up's ct_*. */
const NAME = "(?:admin_)?custom_test_[a-z0-9_]*|ct_[a-z0-9_]+";
const DOC = resolve(ROOT, "docs/custom-tests-contract.md");
/**
 * ct_* functions the browser never calls: the edge function custom-test-ask
 * calls ct_ask_begin with the caller's token and ct_ask__finish with the
 * service role (docs/custom-tests-ask.md 6.3). Exempt from "a wrapper for
 * each" BY NAME, and held by checks of their own: api.ts has no wrapper for
 * them, the doc does not write them as browser signatures, the SQL defines
 * them, and the edge function really calls each ([4]).
 */
const EDGE_ONLY = ["ct_ask_begin", "ct_ask__finish"];
const EDGE_DIR = resolve(ROOT, "supabase/functions/custom-test-ask");
/** The one file under src/ that may call rpc("admin_ct_…"): the ask admin card's library (written later). */
const ADMIN_TS = "src/lib/customTests/ask/admin.ts";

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
const eq = (actual, expected, label) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
};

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

// ─── The ask file and the edge function ─────────────────────────────────────

/** Every function a SQL file defines, whatever its name: name → { args, required } (an argument with a DEFAULT is not required). */
function sqlSignatures(source) {
  const fns = new Map();
  const re = /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.([a-z0-9_]+)\s*\(/gi;
  let m;
  while ((m = re.exec(source))) {
    const name = m[1].toLowerCase();
    const parts = topLevelParts(balanced(source, re.lastIndex - 1));
    const argName = (part) => part.split(/\s+/)[0].replace(/"/g, "").toLowerCase();
    const sig = { args: parts.map(argName), required: parts.filter((p) => !/\bDEFAULT\b|=/i.test(p)).map(argName) };
    if (fns.has(name) && JSON.stringify(fns.get(name)) !== JSON.stringify(sig)) {
      throw new Error(`${name} is declared twice with different arguments (an overload — the contract forbids them)`);
    }
    fns.set(name, sig);
  }
  return fns;
}

/** The keys of an object literal's body, or a problem (a spread, a computed key). */
function objectKeys(body) {
  const keys = [];
  for (const raw of topLevelParts(body)) {
    const part = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "").trim();
    if (!part) continue;
    if (part.startsWith("...")) return { problem: `a spread (${part}) — this test cannot read which arguments it sends` };
    const m = /^["']?([A-Za-z_$][\w$]*)["']?\s*(?::|$)/.exec(part);
    if (!m) return { problem: `cannot read the key of "${part.slice(0, 40)}"` };
    keys.push(m[1]);
  }
  return { args: keys };
}

/** The members of a TypeScript type literal's body; an optional one is a problem (it may go unsent). */
function typeKeys(body) {
  const keys = [];
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === ">" && body[i - 1] === "=") continue; // an arrow, not a closing bracket
    if ("({[<".includes(ch)) depth++;
    else if (")}]>".includes(ch)) depth--;
    else if (depth === 0 && (ch === ";" || ch === "," || ch === "\n")) {
      parts.push(body.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(body.slice(start));
  for (const raw of parts) {
    const part = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "").trim();
    if (!part) continue;
    const m = /^(?:readonly\s+)?["']?([A-Za-z_$][\w$]*)["']?(\?)?\s*:/.exec(part);
    if (!m) return { problem: `cannot read the member "${part.slice(0, 40)}"` };
    if (m[2]) return { problem: `optional member ${m[1]} — it may go unsent, and PostgREST then finds no function` };
    keys.push(m[1]);
  }
  return { args: keys };
}

/**
 * A source file as code only: { code, sf, problem }. TypeScript parses it and
 * prints it back without comments, so a comment that mentions
 * .rpc("ct_ask_begin") is not a call; a file that does not parse is a problem.
 */
function codeOf(text, rel = "file.ts") {
  const kind = /\.tsx$/.test(rel) ? ts.ScriptKind.TSX : /\.jsx$/.test(rel) ? ts.ScriptKind.JSX : /\.m?js$/.test(rel) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, kind);
  const broken = sf.parseDiagnostics?.length ?? 0;
  const code = ts.createPrinter({ removeComments: true }).printFile(sf);
  return { code, sf, problem: broken ? `${rel} does not parse (${broken} syntax errors): nothing in it can be read` : null };
}

/** Every reference to rpc in a parsed file: .rpc, ["rpc"], a destructured or renamed rpc. */
function rpcReferences(sf) {
  let n = 0;
  const visit = (node) => {
    if (ts.isIdentifier(node) && node.text === "rpc") n++;
    else if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && node.text === "rpc") n++;
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return n;
}

/** What an rpc's second argument sends: an object literal, or a variable (an object literal it was set to, or its declared type). */
function argsAt(text, at, all) {
  if (text[at] === "{") return objectKeys(balanced(text, at));
  const id = /^[A-Za-z_$][\w$]*(?=\s*\))/.exec(text.slice(at))?.[0];
  if (!id) return { problem: "the argument is neither an object literal nor a variable" };
  const esc = id.replace(/\$/g, "\\$");
  // One declaration only, never written again: else the reader may take another one's keys.
  const declared = [...text.matchAll(new RegExp(`\\b(?:const|let|var)\\s+${esc}\\b`, "g"))].length;
  const typedOnly = [...text.matchAll(new RegExp(`(?<![\\w$.])${esc}\\s*\\??\\s*:\\s*[A-Za-z_$]`, "g"))].filter(
    (m) => !/\b(?:const|let|var)\s+$/.test(text.slice(0, m.index))
  ).length;
  if (declared + typedOnly > 1) return { problem: `${id} is declared more than once in this file: this test cannot tell which one is sent` };
  const literal = new RegExp(`\\b(?:const|let|var)\\s+${esc}\\s*(?::[^=]+)?=\\s*\\{`).exec(text);
  const writes = [...text.matchAll(new RegExp(`(?<![\\w$.])${esc}\\s*(?:\\.\\s*[\\w$]+|\\[[^\\]]*\\])*\\s*(?:\\*\\*|<<|>>>?|\\?\\?|&&|\\|\\||[-+*/%&|^])?=(?![=>])`, "g"))].filter(
    (m) => !/\b(?:const|let|var)\s+$/.test(text.slice(0, m.index))
  ).length;
  if (writes > 0 || new RegExp(`\\bObject\\.assign\\s*\\(\\s*${esc}\\b|\\bdelete\\s+${esc}\\b`).test(text)) {
    return { problem: `${id} is written after it is set: this test cannot tell what is sent` };
  }
  if (literal) return objectKeys(balanced(text, literal.index + literal[0].length - 1));
  const typed = new RegExp(`\\b${esc}\\s*:\\s*([A-Z][\\w$]*)\\b`).exec(text);
  if (!typed) return { problem: `cannot tell what ${id} holds: give it an object literal or a type alias` };
  const decl = new RegExp(`\\b(?:type\\s+${typed[1]}\\s*=|interface\\s+${typed[1]})\\s*\\{`).exec(all);
  if (!decl) return { problem: `${id}: ${typed[1]} is not a type literal in these files` };
  return typeKeys(balanced(all, decl.index + decl[0].length - 1));
}

/**
 * Every .rpc("name", …) in files [{ rel, text }]: { rel, name, args } or { rel, name, problem }.
 * Read from the code alone (comments dropped); every other reference to rpc
 * (a name built at run time, ["rpc"], a destructured rpc) is a problem.
 */
function rpcCalls(files) {
  const parsed = files.map(({ rel, text }) => ({ rel, ...codeOf(text, rel) }));
  const all = parsed.map((f) => f.code).join("\n");
  const out = [];
  for (const { rel, code: text, sf, problem } of parsed) {
    if (problem) {
      out.push({ rel, name: null, problem });
      continue;
    }
    const total = rpcReferences(sf);
    const re = /\.rpc\s*(?:<[^>]*>)?\s*\(\s*(["'`])([^"'`]*)\1\s*([,)])/g;
    let found = 0;
    let m;
    while ((m = re.exec(text))) {
      found++;
      let at = re.lastIndex;
      while (/\s/.test(text[at] ?? "")) at++;
      if (m[3] === ")" || text[at] === ")") out.push({ rel, name: m[2], args: [] });
      else out.push({ rel, name: m[2], ...argsAt(text, at, all) });
    }
    if (found !== total) out.push({ rel, name: null, problem: `${total - found} .rpc call(s) whose function name is not a string literal (or a reference to rpc this test cannot read)` });
  }
  return out;
}

/** Each rpc call must name a ct_* / admin_ct_* function of `fns` and send exactly its argument names. */
function rpcProblems(found, fns, where) {
  const problems = [];
  for (const c of found) {
    const at = `${c.rel}: rpc("${c.name ?? "?"}")`;
    if (c.problem) {
      problems.push(`${at}: ${c.problem}`);
      continue;
    }
    if (!/^(?:admin_)?ct_[a-z0-9_]+$/.test(c.name)) {
      problems.push(`${at} is not a ct_* or admin_ct_* function`);
      continue;
    }
    const sig = fns.get(c.name);
    if (!sig) {
      problems.push(`${at}: ${where} defines no such function`);
      continue;
    }
    const extra = c.args.filter((a) => !sig.args.includes(a));
    const missing = sig.required.filter((a) => !c.args.includes(a));
    const twice = c.args.filter((a, i) => c.args.indexOf(a) !== i);
    if (extra.length) problems.push(`${at} sends ${extra.join(", ")}, which ${where} does not declare (${sig.args.join(", ")})`);
    if (missing.length) problems.push(`${at} leaves out ${missing.join(", ")}, which ${where} requires`);
    if (twice.length) problems.push(`${at} names ${twice.join(", ")} twice`);
  }
  return problems;
}

/** EDGE_ONLY is an exemption by name: each one is defined, called by the edge function, and wrapped and documented nowhere. */
function edgeOnlyProblems({ apiSource, apiCallMap, sqlFns, docFns, edgeCalled }) {
  const problems = [];
  for (const name of EDGE_ONLY) {
    if (!sqlFns.has(name)) problems.push(`${name} is exempt, but no follow-up file defines it`);
    if (apiCallMap.has(name)) problems.push(`api.ts wraps ${name}: only the edge function calls it`);
    else if (new RegExp(`["'\`]${name}["'\`]`).test(apiSource)) problems.push(`api.ts names "${name}": only the edge function calls it`);
    if (docFns.has(name)) problems.push(`docs/custom-tests-contract.md writes ${name}(…) as a browser signature`);
    if (!edgeCalled.has(name)) problems.push(`the edge function never calls ${name}, so it is not edge-only: give it a wrapper`);
  }
  return problems;
}

const CT_RPC = /\brpc\b[^(\n]*\(\s*["'`](?:(?:admin_)?custom_test|ct_)/;
const ADMIN_CT_RPC = /\brpc\b[^(\n]*\(\s*["'`]admin_ct_/;
/** Files [{ rel, text }] under src/ (tests aside) that call rpc("custom_test…" | "ct_…") and are not api.ts. */
function ctDoorOffenders(files) {
  return files.filter(({ rel, text }) => rel !== "src/lib/customTests/api.ts" && !rel.startsWith("src/__tests__/") && CT_RPC.test(text)).map((f) => f.rel);
}
/** Files under src/ (tests aside) that call rpc("admin_ct_…") and are not ask/admin.ts. */
function adminDoorOffenders(files) {
  return files.filter(({ rel, text }) => rel !== ADMIN_TS && !rel.startsWith("src/__tests__/") && ADMIN_CT_RPC.test(text)).map((f) => f.rel);
}

/** api.ts: every call(…) site (comments aside, the definition aside) names its function with a string literal apiCalls can read. */
function apiCallSiteProblems(source) {
  const { code, problem } = codeOf(source, "api.ts");
  if (problem) return [problem];
  const sites = [...code.matchAll(/(?<![\w$.])call\s*(?:<[^>]*>)?\s*\(/g)].filter((m) => !/\bfunction\s*$/.test(code.slice(0, m.index))).length;
  const readable = [...code.matchAll(/(?<![\w$.])call\s*(?:<[^>]*>)?\s*\(\s*"([a-z_]+)"\s*,\s*(?:\{|undefined\b)/g)].length;
  return sites === readable ? [] : [`${sites - readable} call(…) in api.ts whose function name is not a string literal followed by an object literal or undefined: this test cannot read which function it calls`];
}

/**
 * A function's name as a string literal ("…" or '…') outside its door: a
 * custom_test* / ct_* name outside api.ts, an admin_ct_* name outside
 * ask/admin.ts, an EDGE_ONLY name anywhere under src/. Catches an rpc whose
 * name sits in a variable, which the rpc(…) patterns of [3] cannot see.
 * `names`: every function the SQL files define. Returns "rel (name)".
 */
function literalDoorOffenders(files, names) {
  const door = (name) => (EDGE_ONLY.includes(name) ? null : name.startsWith("admin_ct_") ? ADMIN_TS : "src/lib/customTests/api.ts");
  const out = [];
  for (const { rel, text } of files) {
    if (rel.startsWith("src/__tests__/") || !/["'](?:admin_)?(?:custom_test|ct)_/.test(text)) continue;
    const { code } = codeOf(text, rel);
    for (const m of code.matchAll(/["']((?:admin_)?(?:custom_test|ct)_[a-z0-9_]+)["']/g)) {
      if (names.has(m[1]) && door(m[1]) !== rel) out.push(`${rel} (${m[1]})`);
    }
  }
  return [...new Set(out)];
}

const edgeFiles = (existsSync(EDGE_DIR) ? readdirSync(EDGE_DIR) : [])
  .filter((f) => f.endsWith(".ts"))
  .sort()
  .map((f) => ({ rel: `supabase/functions/custom-test-ask/${f}`, text: read(join(EDGE_DIR, f)) }));
const askFns = existsSync(ASK_SQL) ? sqlSignatures(read(ASK_SQL)) : new Map();
const edgeFound = rpcCalls(edgeFiles);
const edgeCalled = new Set(edgeFound.filter((c) => c.name).map((c) => c.name));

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
test("(review) every call(…) in api.ts names its function with a string literal — a name built at run time is a wrapper this test cannot see", () => {
  const problems = apiCallSiteProblems(apiSource);
  if (problems.length) throw new Error(problems.join("\n       "));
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
  test("every name and argument in api.ts matches the SQL exactly, and every function has a wrapper (EDGE_ONLY aside, by name)", () => {
    const browserFns = new Map([...sqlFns].filter(([name]) => !EDGE_ONLY.includes(name)));
    if (browserFns.size !== sqlFns.size - EDGE_ONLY.length) throw new Error("an EDGE_ONLY name is not among the SQL's functions");
    const problems = compare(browserFns, calls, "the SQL");
    if (problems.length) throw new Error(problems.join("\n       "));
  });
  test("EDGE_ONLY (ct_ask_begin, ct_ask__finish): defined, called by the edge function, and no wrapper, string or doc signature for either", () => {
    const problems = edgeOnlyProblems({ apiSource, apiCallMap: calls, sqlFns, docFns, edgeCalled });
    if (problems.length) throw new Error(problems.join("\n       "));
  });
  test("the ask file names every function ct_ask_*, ct_ask__* or admin_ct_ask_* — never custom_test*", () => {
    if (askFns.size < 7) throw new Error(`only ${askFns.size} functions read from ${ASK_FILE}`);
    const bad = [...askFns.keys()].filter((n) => !/^(?:admin_)?ct_ask_[a-z0-9_]+$/.test(n));
    if (bad.length) throw new Error(`${ASK_FILE} defines ${bad.join(", ")}`);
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
const srcFiles = [...walk(resolve(ROOT, "src"))].map((path) => ({ rel: relative(ROOT, path).replace(/\\/g, "/"), text: read(path) }));
test("no file under src/ but api.ts calls rpc('custom_test…'), rpc('admin_custom_test…') or rpc('ct_…')", () => {
  const offenders = ctDoorOffenders(srcFiles);
  if (offenders.length) throw new Error(`direct calls outside api.ts: ${offenders.join(", ")}`);
});
test(`no file under src/ but ${ADMIN_TS} calls rpc('admin_ct_…') (api.ts included; passes while that file is not written)`, () => {
  if (srcFiles.length < 50) throw new Error(`only ${srcFiles.length} files read under src/`);
  const offenders = adminDoorOffenders(srcFiles);
  if (offenders.length) throw new Error(`rpc('admin_ct_…') outside ${ADMIN_TS}: ${offenders.join(", ")}`);
});
test(`${ADMIN_TS}, once written: every rpc('admin_ct_…') it makes names an ask-file function and sends exactly its arguments`, () => {
  const admin = srcFiles.filter((f) => f.rel === ADMIN_TS);
  if (!admin.length) {
    console.log(`     (${ADMIN_TS} is not on disk yet)`);
    return;
  }
  const found = rpcCalls(admin).filter((c) => c.name === null || c.name.startsWith("admin_ct_"));
  const problems = rpcProblems(found, askFns, ASK_FILE);
  if (problems.length) throw new Error(problems.join("\n       "));
});
/** Every function name the SQL files define (the first file, its follow-ups, the ask file's admin_ct_*). */
const allSqlNames = new Set(
  [SQL, ...FOLLOW_UPS].filter((p) => existsSync(p)).flatMap((p) => [...sqlSignatures(read(p)).keys()]).filter((n) => /^(?:admin_)?(?:custom_test|ct)_/.test(n))
);
test("(review) no file under src/ names a function as a string outside its door (a name in a variable, then rpc(name))", () => {
  if (allSqlNames.size < 30) throw new Error(`only ${allSqlNames.size} function names read from the SQL files`);
  const offenders = literalDoorOffenders(srcFiles, allSqlNames);
  if (offenders.length) throw new Error(`function names outside their door: ${offenders.join(", ")}`);
});

console.log("\n[4] the edge function");
test("supabase/functions/custom-test-ask/ is on disk with its .ts files, and every .rpc in them is read", () => {
  const names = edgeFiles.map((f) => f.rel.split("/").pop());
  for (const f of ["index.ts", "ask.ts", "call.ts"]) if (!names.includes(f)) throw new Error(`${f} is missing (have: ${names.join(", ") || "none"})`);
  if (edgeFound.length < 3) throw new Error(`only ${edgeFound.length} .rpc calls read: ${edgeFound.map((c) => c.name).join(", ")}`);
});
test("every .rpc it makes names a ct_* / admin_ct_* function of the ask file and sends exactly that function's argument names", () => {
  const problems = rpcProblems(edgeFound, askFns, ASK_FILE);
  if (problems.length) throw new Error(problems.join("\n       "));
});
test("it calls ct_ask_begin, ct_ask__finish (EDGE_ONLY) and admin_ct_ask_stats (Check), and no ct_* the browser has a wrapper for", () => {
  for (const name of [...EDGE_ONLY, "admin_ct_ask_stats"]) if (!edgeCalled.has(name)) throw new Error(`never calls ${name}`);
  const wrapped = [...edgeCalled].filter((n) => calls.has(n));
  if (wrapped.length) throw new Error(`calls ${wrapped.join(", ")}, which the browser calls through api.ts: one caller a function`);
});

console.log("\n[5] the checks bite (doctored text, nothing on disk)");
const sample = (text, rel = "supabase/functions/custom-test-ask/index.ts") => rpcCalls([{ rel, text }]);
const mustFind = (problems, pattern, label) => {
  if (!problems.some((p) => pattern.test(p))) throw new Error(`${label}: no problem matching ${pattern} (got: ${problems.join(" | ") || "none"})`);
};
test("[4] refuses a missing argument, an extra one, an undefined function, a non-ct name, a non-literal name, a spread and an optional member", () => {
  const p = (text) => rpcProblems(sample(text), askFns, ASK_FILE);
  mustFind(p(`await admin.rpc("ct_ask__finish", { p_day: null, p_keys: [], p_model: null, p_ms: 1, p_tokens_in: 1 });`), /leaves out p_tokens_out/, "missing");
  mustFind(p(`await c.rpc("ct_ask_begin", { p_user: id });`), /sends p_user/, "extra");
  mustFind(p(`await c.rpc("ct_ask_gone");`), /defines no such function/, "undefined");
  mustFind(p(`await c.rpc("custom_test_bank");`), /not a ct_\* or admin_ct_\*/, "a first-file name");
  mustFind(p(`await c.rpc(fnName, {});`), /not a string literal/, "a variable name");
  mustFind(p(`await c.rpc("ct_ask_note", { ...rest });`), /a spread/, "a spread");
  mustFind(p(`type A = { p_keys?: string[] };\nfunction f(a: A) { return c.rpc("ct_ask_note", a); }`), /optional member p_keys/, "optional");
  mustFind(p(`await c.rpc("ct_ask_note", { p_keys, p_keys: [] });`), /twice/, "a key twice");
  mustFind(p(`await c.rpc("ct_ask_note", someCall());`), /neither an object literal nor a variable/, "a call");
});
test("[4] passes the right shapes: a literal, shorthand, a typed variable, a variable set to a literal, no arguments", () => {
  const p = (text) => rpcProblems(sample(text), askFns, ASK_FILE);
  const ok = [
    `await c.rpc("ct_ask_note", { p_keys });`,
    `await c.rpc<Foo>("ct_ask_note", { "p_keys": keys, });`,
    `type B = {\n  p_keys: string[]; // the keys\n};\nfunction f(b: B) { return c.rpc("ct_ask_note", b); }`,
    `const args = { p_email: e, p_on: true };\nawait c.rpc("admin_ct_ask_tester_set", args);`,
    `await c.rpc("ct_ask_begin");`,
  ];
  for (const text of ok) {
    const problems = p(text);
    if (problems.length) throw new Error(`${text}\n       → ${problems.join(" | ")}`);
  }
});
test("[2] EDGE_ONLY bites: a wrapper, a quoted name in api.ts, a doc signature, a missing definition or an uncalled function", () => {
  const base = { apiSource, apiCallMap: calls, sqlFns: new Map([["ct_ask_begin", []], ["ct_ask__finish", []]]), docFns, edgeCalled };
  if (edgeOnlyProblems(base).length) throw new Error(`the control is not clean: ${edgeOnlyProblems(base).join(" | ")}`);
  const wrapped = apiSource + `\nexport const begin = () => call("ct_ask_begin", undefined);\n`;
  mustFind(edgeOnlyProblems({ ...base, apiSource: wrapped, apiCallMap: apiCalls(wrapped) }), /api\.ts wraps ct_ask_begin/, "a wrapper");
  mustFind(edgeOnlyProblems({ ...base, apiSource: apiSource + `\nconst x = "ct_ask__finish";\n` }), /api\.ts names "ct_ask__finish"/, "a quoted name");
  mustFind(edgeOnlyProblems({ ...base, docFns: docFunctions("**`ct_ask__finish(p_day date)`**") }), /writes ct_ask__finish/, "a doc signature");
  mustFind(edgeOnlyProblems({ ...base, sqlFns: new Map([["ct_ask_begin", []]]) }), /ct_ask__finish is exempt, but no follow-up/, "not defined");
  mustFind(edgeOnlyProblems({ ...base, edgeCalled: new Set(["ct_ask__finish"]) }), /never calls ct_ask_begin/, "not called");
  // Any other ct_ask_* the SQL gains still wants its wrapper: the exemption is by name only.
  const withOther = new Map([...calls, ["ct_ask_other", []]]);
  const browserOnly = new Map([...withOther].filter(([n]) => !EDGE_ONLY.includes(n)));
  mustFind(compare(browserOnly, calls, "the SQL"), /ct_ask_other: no wrapper in api\.ts/, "another ct_ask_*");
});
test("[3] bites: admin_ct_ outside admin.ts (api.ts too), ct_ outside api.ts (admin.ts too); admin.ts and api.ts in their own lanes pass", () => {
  const f = (rel, text) => [{ rel, text }];
  const adminCall = `const r = await supabase.rpc("admin_ct_ask_stats");`;
  const ctCall = `const r = await supabase.rpc('ct_ask_status');`;
  eq(adminDoorOffenders(f("src/components/admin/CustomTestsAskSettings.tsx", adminCall)), ["src/components/admin/CustomTestsAskSettings.tsx"], "a component");
  eq(adminDoorOffenders(f("src/lib/customTests/api.ts", adminCall)), ["src/lib/customTests/api.ts"], "api.ts");
  eq(adminDoorOffenders(f(ADMIN_TS, adminCall)), [], "admin.ts");
  eq(adminDoorOffenders(f("src/__tests__/x.test.mjs", adminCall)), [], "a test");
  eq(ctDoorOffenders(f(ADMIN_TS, ctCall)), [ADMIN_TS], "ct_ in admin.ts");
  eq(ctDoorOffenders(f("src/lib/customTests/api.ts", ctCall)), [], "api.ts");
  eq(ctDoorOffenders(f("src/pages/X.tsx", `supabase.rpc<Foo>(\n  "custom_test_bank")`)), ["src/pages/X.tsx"], "a typed call over two lines");
  eq(ctDoorOffenders(f("src/pages/X.tsx", `supabase.from("custom_tests")`)), [], "a table read is not an rpc");
  const admin = rpcCalls(f(ADMIN_TS, `await supabase.rpc("admin_ct_ask_tester_set", { p_email: e });`));
  mustFind(rpcProblems(admin, askFns, ASK_FILE), /leaves out p_on/, "admin.ts arguments");
});

// ─── (review) a hostile second pass: wrong code these checks once let through ──
test("(review) [4] a comment is not a call: a commented .rpc neither counts as calling an EDGE_ONLY function nor is checked", () => {
  const calledIn = (text) => new Set(sample(text).filter((c) => c.name).map((c) => c.name));
  const commented = `// the old way: await admin.rpc("ct_ask_begin");\n/**\n * finish(): admin.rpc("ct_ask__finish", args)\n */\nexport const x = 1;\n`;
  eq([...calledIn(commented)], [], "nothing called");
  mustFind(edgeOnlyProblems({ apiSource, apiCallMap: calls, sqlFns: new Map(EDGE_ONLY.map((n) => [n, []])), docFns, edgeCalled: calledIn(commented) }), /never calls ct_ask_begin/, "EDGE_ONLY from a comment");
  eq(rpcProblems(sample(`// await c.rpc("ct_ask_gone", { p_x: 1 });\nawait c.rpc("ct_ask_begin");`), askFns, ASK_FILE), [], "a commented-out call is not checked");
  eq([...calledIn(`const url = "https://x.supabase.co/rest/v1/rpc"; // not a call\nawait c.rpc("ct_ask_begin");`)], ["ct_ask_begin"], "a string with // in it is not a comment");
});
test("(review) [4] every other reference to rpc is a problem: [\"rpc\"], a destructured or renamed rpc, a built name, a file that does not parse", () => {
  const p = (text) => rpcProblems(sample(text), askFns, ASK_FILE);
  mustFind(p(`await c["rpc"]("ct_ask_begin");`), /not a string literal/, `c["rpc"]`);
  mustFind(p(`const { rpc } = c;\nawait rpc("ct_ask_begin");`), /not a string literal/, "destructured");
  mustFind(p(`const { rpc: go } = c;\nawait go("ct_ask_begin");`), /not a string literal/, "renamed");
  mustFind(p("await c.rpc(`ct_ask_${which}`);"), /not a ct_\* or admin_ct_\*/, "a template name");
  mustFind(p(`await c.rpc("ct_ask_" + "begin");`), /not a string literal/, "a concatenated name");
  mustFind(p(`await c.rpc("ct_ask_begin"`), /does not parse/, "a syntax error");
});
test("(review) [4] a variable argument must be one declaration, never written again — else another one's keys are read", () => {
  const p = (text) => rpcProblems(sample(text), askFns, ASK_FILE);
  const twoScopes =
    `function a() { const args = { p_keys: [] }; return c.rpc("ct_ask_note", args); }\n` +
    `function b() { const args = { p_wrong: 1 }; return c.rpc("ct_ask_note", args); }`;
  mustFind(p(twoScopes), /declared more than once/, "two consts");
  mustFind(p(`type F = { p_keys: string[] };\nconst args = { p_keys: [] };\nfunction f(args: G) { return c.rpc("ct_ask_note", args); }`), /declared more than once/, "a parameter shadows a const");
  mustFind(p(`let args = { p_keys: [] };\nargs = { p_wrong: 1 };\nawait c.rpc("ct_ask_note", args);`), /written after it is set/, "reassigned");
  mustFind(p(`const args = { p_keys: [] };\nargs.p_extra = 1;\nawait c.rpc("ct_ask_note", args);`), /written after it is set/, "a property added");
  mustFind(p(`const args = { p_keys: [] };\nargs["p_extra"] = 1;\nawait c.rpc("ct_ask_note", args);`), /written after it is set/, "a property added by index");
  mustFind(p(`const args = { p_keys: [] };\nObject.assign(args, { p_extra: 1 });\nawait c.rpc("ct_ask_note", args);`), /written after it is set/, "Object.assign");
  mustFind(p(`type F = { p_keys: string[] };\nfunction f(args: F) { delete args.p_keys; return c.rpc("ct_ask_note", args); }`), /written after it is set/, "delete");
  // The shape index.ts really has stays readable.
  const real =
    `type FinishArgs = {\n  p_day: string | null;\n  p_keys: string[];\n  p_model: string | null;\n  p_ms: number | null;\n  p_tokens_in: number | null;\n  p_tokens_out: number | null;\n};\n` +
    `async function finish(url: string, service: string, args: FinishArgs): Promise<void> {\n  const { error } = await admin.rpc("ct_ask__finish", args);\n  if (args.p_ms === 1) log("x");\n}`;
  eq(p(real), [], "index.ts's own shape");
  eq(p(`const args: Record<string, unknown> = { p_keys: [] };\nawait c.rpc("ct_ask_note", args);`), [], "a typed const set to a literal");
});
test("(review) [1] a call(…) in api.ts whose name is not a literal is a problem (a hidden ct_ask_begin wrapper); comments and the definition are not", () => {
  eq(apiCallSiteProblems(apiSource), [], "the control is clean");
  for (const [label, extra] of [
    ["concatenated", `export const begin = () => call("ct_ask_" + "begin", undefined);`],
    ["a variable", `const NAME = "ct_ask_begin";\nexport const begin = () => call(NAME, undefined);`],
    ["a template", "export const begin = () => call(`ct_ask_begin`, undefined);"],
    ["arguments in a variable", `const a = { p_keys: [] };\nexport const note2 = () => call("ct_ask_note", a);`],
  ]) {
    mustFind(apiCallSiteProblems(`${apiSource}\n${extra}\n`), /not a string literal/, label);
  }
  eq(apiCallSiteProblems(`${apiSource}\n// call(anything) in a comment\nconst y = fn.call(null);\n`), [], "a comment, Function.prototype.call");
});
test("(review) [3] a function name as a string outside its door is caught even when rpc gets it from a variable", () => {
  const f = (rel, text) => literalDoorOffenders([{ rel, text }], allSqlNames);
  eq(f("src/components/admin/X.tsx", `const fn = "admin_ct_ask_stats";\nawait supabase.rpc(fn);`), ["src/components/admin/X.tsx (admin_ct_ask_stats)"], "admin_ct_ in a component");
  eq(f("src/pages/Y.tsx", `const fn = 'custom_test_bank';\nawait supabase.rpc(fn);`), ["src/pages/Y.tsx (custom_test_bank)"], "custom_test_ in a page");
  eq(f(ADMIN_TS, `const fn = "ct_ask_status";`), [`${ADMIN_TS} (ct_ask_status)`], "ct_ in admin.ts");
  eq(f("src/lib/customTests/api.ts", `const n = "ct_ask_begin";`), ["src/lib/customTests/api.ts (ct_ask_begin)"], "an EDGE_ONLY name in api.ts");
  eq(f("src/lib/customTests/api.ts", `const n = "admin_ct_ask_stats";`), ["src/lib/customTests/api.ts (admin_ct_ask_stats)"], "admin_ct_ in api.ts");
  eq(f(ADMIN_TS, `const n = "admin_ct_ask_stats";`), [], "admin.ts's own");
  eq(f("src/lib/customTests/api.ts", `const n = "ct_ask_status";`), [], "api.ts's own");
  eq(f("src/components/Z.tsx", `const key = "ct_ask_held"; // "admin_ct_ask_stats"\n/* 'ct_ask_begin' */`), [], "not a function name, or only in a comment");
  eq(f("src/__tests__/x.test.mjs", `const n = "ct_ask_begin";`), [], "a test");
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed) {
  for (const f of failures) console.log(`  ✗ ${f.name}\n    ${f.error}`);
  process.exit(1);
}
