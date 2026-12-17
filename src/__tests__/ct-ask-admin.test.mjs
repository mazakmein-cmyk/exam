/**
 * ct-ask-admin.test.mjs — the admin card "Create custom test with AI" and the
 * library behind it (src/lib/customTests/ask/admin.ts), the real card in jsdom
 * on the real SQL (the harness world), the edge function scripted through
 * world.functions. Docs: docs/custom-tests-ask.md 4.4, 6.3, 6.4, 11; plan 16.
 *
 *   [1] static     the card mounts in the console's Settings tab, once, right
 *                  after the Custom tests card; admin.ts is the one door (its
 *                  three rpc calls are literal and name the SQL's arguments, no
 *                  rpc("ct_…")); the card never calls the database or the
 *                  network itself; the card's ranges are the SQL's; the model
 *                  card's classes; no styling trap (bg-[hsl()]/N, font-mono,
 *                  typed ticks); 44 px targets; the figures scroll inside the
 *                  card
 *   [2] rules      the pure helpers: the limit rule at 0, 100, 5000 and one
 *                  past, the patch holds only what changed, the Check's rows,
 *                  the version, every figure of Today and Last 7 days grouped
 *                  as plan 16 lists them (computed by hand from a table), the
 *                  notes only when they apply, en-IN grouping -- and each rule
 *                  proved to bite: nineteen rewrites of admin.ts, each one
 *                  caught by the rules
 *   [3] the card   the seeded settings; each control saved and read back from
 *                  the row with the first card's settings untouched, and the
 *                  other way round; another admin's change survives a save; a
 *                  limit out of range or not a number never leaves the page
 *   [4] testers    added by e-mail in another case, a creator and an unknown
 *                  e-mail refused in plain words, removed, Enter adds; a tester
 *                  then sees the button's status, a student who is not one does not
 *   [5] Check      a good reply, a version that differs, a key missing, a key
 *                  that did not answer, model_ignored, 403 / 401 / 404 / 500 /
 *                  a reply that is no reply / a network failure; Checking...;
 *                  the rest of ASK_CHECK_REST_MS between two Checks (the timer
 *                  held and fired by hand)
 *   [6] figures    after real traffic (ct_ask_begin, ct_ask__finish through the
 *                  service client, ct_ask_note, tests made with recipe.quick), at
 *                  zero, and in the thousands (en-IN); the three notes appear only
 *                  when they apply
 *   [7] states     not an admin, the SQL not pasted (one line, no controls), a
 *                  read that failed (Try again; none of the technical words),
 *                  the banned-word scan over every state, information only
 *
 * Harness: helpers/customTestsWorld.mjs and helpers/customTestsScreen.mjs.
 * CT_MUTATE-style: [2] rewrites admin.ts in memory (find / replace, each find
 * must be there) and bundles every rewrite next to the real one.
 * Prints SKIP and exits 0 without PGlite, jsdom or esbuild.
 * Run: node src/__tests__/ct-ask-admin.test.mjs
 */

import { readFileSync } from "fs";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";
import { bundleScreens, mountScreen } from "./helpers/customTestsScreen.mjs";
import { createWorld, fnJson, fnNetworkFailure } from "./helpers/customTestsWorld.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (path) => readFileSync(resolve(ROOT, path), "utf8").replace(/\r\n/g, "\n");

let passed = 0;
let failed = 0;
let ui = null;
async function step(name, fn) {
  let timer;
  try {
    await Promise.race([fn(), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("step still running after 90 s")), 90000); })]);
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}\n     → ${e?.message ?? e}`);
    failed++;
  } finally {
    clearTimeout(timer);
    ui?.unmount();
    ui = null;
  }
}
const assert = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };
const eq = (a, b, m) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m || "mismatch"}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
};
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const CARD_FILE = "src/components/admin/CustomTestsAskSettings.tsx";
const LIB_FILE = "src/lib/customTests/ask/admin.ts";

// ─── [1] static ─────────────────────────────────────────────────────────────

console.log("\n[1] static: the mount, the one door, the ranges, the styling traps");

await step("the console mounts the card in the Settings tab, once, on the line after the Custom tests card", async () => {
  const page = read("src/pages/AdminDashboard.tsx");
  assert(page.includes('import CustomTestsAskSettings from "@/components/admin/CustomTestsAskSettings";'), "the import");
  const lines = page.split("\n");
  const at = lines.findIndex((l) => l.trim() === "<CustomTestsAskSettings />");
  assert(at > 0, "the element");
  eq(lines[at - 1].trim(), "<CustomTestsSettings />", "right after the Custom tests card");
  eq(page.split("<CustomTestsAskSettings").length - 1, 1, "mounted once");
  const settings = page.slice(page.indexOf('<TabsContent value="settings"'));
  const tabEnd = settings.indexOf("</TabsContent>");
  const inTab = settings.indexOf("<CustomTestsAskSettings />");
  assert(inTab > 0 && inTab < tabEnd, "inside the Settings tab");
  assert(settings.indexOf("<CustomTestsSettings />") < inTab, "after the first card");
});

await step("admin.ts is the one door: three literal rpc calls, the SQL's argument names, no ct_* call; the card calls nothing itself", async () => {
  const lib = stripComments(read(LIB_FILE));
  const calls = [...lib.matchAll(/\.rpc\s*\(\s*"([a-z_]+)"\s*(?:,\s*(\{[^}]*\}))?\s*\)/g)].map((m) => [m[1], m[2] ?? null]);
  eq(calls.map((c) => c[0]), ["admin_ct_ask_stats", "admin_ct_ask_settings_set", "admin_ct_ask_tester_set"], "the three admin functions, by literal name");
  eq((lib.match(/\.rpc\b/g) ?? []).length, 3, "no other way to reach rpc");
  assert(!/rpc\s*\(\s*["'`]ct_/.test(lib), "no rpc(ct_…)");
  const sql = read("supabase/migrations/20261210000000_custom_tests_ask.sql");
  assert(/FUNCTION public\.admin_ct_ask_settings_set\(p_settings jsonb\)/.test(sql) && /FUNCTION public\.admin_ct_ask_tester_set\(p_email text, p_on boolean\)/.test(sql) && /FUNCTION public\.admin_ct_ask_stats\(\)/.test(sql), "the SQL's signatures");
  eq(calls[1][1].replace(/\s+/g, ""), "{p_settings:patch}", "the settings argument");
  eq(calls[2][1].replace(/\s+/g, ""), "{p_email:typed,p_on:on}", "the tester arguments");
  assert(/functions\.invoke\(ASK_FUNCTION,\s*\{\s*body:\s*\{\s*check:\s*true\s*\}\s*\}\)/.test(lib), "Check invokes the function with { check: true }");
  const card = stripComments(read(CARD_FILE));
  assert(!/\.rpc\s*\(/.test(card) && !/supabase\b/.test(card) && !/\bfetch\s*\(/.test(card) && !/functions\.invoke/.test(card), "the card goes through admin.ts");
});

await step("the card's limits and the switch are the SQL's", async () => {
  const sql = read("supabase/migrations/20261210000000_custom_tests_ask.sql");
  assert(sql.includes("('per_student', 0, 100), ('per_day', 0, 5000)"), "the setter's ranges");
  assert(/IN \('off', 'testers', 'on'\)/.test(sql), "the setter's three modes");
});

await step("the model card's classes, and none of the styling traps tests cannot see", async () => {
  const card = read(CARD_FILE);
  const model = read("src/components/admin/CustomTestsSettings.tsx");
  const cls = (text) => /const CARD = "([^"]+)"/.exec(text)?.[1];
  eq(cls(card), cls(model), "the same card classes");
  assert(model.includes("border-b border-border/60 p-4 sm:p-5") && card.includes("border-b border-border/60 p-4 sm:p-5"), "the same header");
  assert(!/(?:bg|text|border|ring|from|to|via)-\[hsl\([^\]]*\]\/\d+/.test(card), "no bg-[hsl()]/N");
  assert(!/font-mono/.test(card), "no font-mono (JetBrains Mono is not loaded)");
  assert(!/[✓✔✗✘✕×]/.test(card + read(LIB_FILE)), "no typed tick or cross");
  assert((card.match(/min-h-11|h-11 /g) ?? []).length >= 8, "44 px targets");
  assert(card.includes('className="mt-2 overflow-x-auto"') || /overflow-x-auto/.test(card), "the figures scroll inside the card");
  assert(card.includes("table-fixed") && card.includes("[overflow-wrap:anywhere]"), "long words wrap");
  assert(!/(?<![.\w])targets?\b|review date/i.test(stripComments(card) + stripComments(read(LIB_FILE))), "no target or review date anywhere in the card");
});

// ─── bundle ─────────────────────────────────────────────────────────────────

const adminSource = read(LIB_FILE);
const MUTANTS = [
  ["a limit of 0 refused", "n >= lo && n <= hi ? n : null", "n > lo && n <= hi ? n : null"],
  ["a limit one over the top accepted", "n >= lo && n <= hi ? n : null", "n >= lo && n <= hi + 1 ? n : null"],
  ["a number written 1e2 accepted", 'if (!/^[0-9]+$/.test(text)) return null;', "if (!text) return null;"],
  ["the switch always sent", "if (draft.mode !== saved.mode) patch.mode = draft.mode;", "patch.mode = draft.mode;"],
  ["a message not understood on the phone not counted as the phone's alone", '"phone:phone_only", "phone:not_understood", "phone:personal"', '"phone:phone_only", "phone:personal"'],
  ["a message Gemini found unclear not counted as Gemini's", 'const GEMINI_READ = ["ok", "unclear", "off_topic", "stress", "distress"];', 'const GEMINI_READ = ["ok", "off_topic", "stress", "distress"];'],
  ["a message held back not counted as stopped", '"refused:test_limit", "phone:held_back"]', '"refused:test_limit"]'],
  ["the phone's exam counts left out", ", `phone:exam_missing:${id}`] })", "] })"],
  ["every version taken as the site's", "reply.version === ASK_FUNCTION_VERSION", "true"],
  ["a key that did not answer taken as answered", 'key.answered ? "answered" : "silent"', '"answered"'],
  ["the Google note on every failure", 'key === "fail:google_refused" ? C.adminNoteGoogleRefused', "true ? C.adminNoteGoogleRefused"],
  ["figures without en-IN grouping", "text: [fmtInt(today), fmtInt(last7)]", "text: [String(today), String(last7)]"],
  ["the own-key note always", 'n(today, "own_key_unusable") > 0', 'n(today, "own_key_unusable") >= 0'],
  ["the site's limit of any day taken as today's", "d.day === stats.day && d.site_limit_reached", "d.site_limit_reached"],
  ["the keys in the wrong order", "ASK_KEY_SLOTS.map((slot)", "[...ASK_KEY_SLOTS].reverse().map((slot)"],
  ["a limit never checked before saving", "if (parseAskLimit(draft[key], key) == null) {", "if (false) {"],
  // (review) the own-key rule now reads Google's status (contract 4.5): the builder's mutant here was
  // 'r.slot === "own" && r.state === "silent"' → '!== "answered"'; that code is gone, these take its place.
  ["a busy own key (429) taken as refused", "ASK_OWN_KEY_REFUSED_STATUSES.includes(own.status as number) &&", "true &&"],
  ["the own-key note with no shared key to take over", 'rows.some((r) => r.slot !== "own" && r.state !== "missing")', "true"],
  ["the morning's tally over a Check made since", "reply ? askOwnKeyRefused(reply) : tallyToday", "tallyToday || askOwnKeyRefused(reply)"],
  ["state PSC left in lower case", "label: capitalFirst(ASK_KNOWN_EXAM_NAMES[id])", "label: ASK_KNOWN_EXAM_NAMES[id]"],
  ["the 403 line without the runbook's words", 'checkNotAdmin: "Check is not allowed.', 'checkNotAdmin: "Only the admin can run this check.'],
  ["a part seen only in the last seven days hidden", "if (always || a > 0 || b > 0)", "if (always || a > 0)"],
  ["a Check reply without a version accepted", 'typeof data.version !== "string" || ', ""],
];
const EXPORTS = "parseAskLimit, askLimitProblem, askPatchFrom, askStatsView, askCheckRows, askVersionMatches, askOwnKeyRefused, askOwnKeyNote, askLastGood, readCheckReply, ASK_LIMIT_RANGES, ASK_ADMIN_EXTRA";
function mutatedSource([, find, replace]) {
  if (!adminSource.includes(find)) throw new Error(`CT_MUTATE: "${find}" is not in admin.ts`);
  return (
    adminSource.split(find).join(replace).replace(/from "\.\.\//g, 'from "@/lib/customTests/').replace(/from "\.\//g, 'from "@/lib/customTests/ask/') +
    `\nexport default { ${EXPORTS} };\n`
  );
}

const entries = {
  AskOnly: {
    code: `import CustomTestsAskSettings from "@/components/admin/CustomTestsAskSettings";
import { Toaster } from "@/components/ui/sonner";
export default function AskOnly() { return (<><CustomTestsAskSettings /><Toaster /></>); }`,
  },
  Both: {
    code: `import CustomTestsSettings from "@/components/admin/CustomTestsSettings";
import CustomTestsAskSettings from "@/components/admin/CustomTestsAskSettings";
import { Toaster } from "@/components/ui/sonner";
export default function Both() { return (<><CustomTestsSettings /><CustomTestsAskSettings /><Toaster /></>); }`,
  },
  Admin: "src/lib/customTests/ask/admin.ts#*",
  Types: "src/lib/customTests/ask/types.ts#*",
  Copy: "src/lib/customTests/ask/copy.ts#*",
};
MUTANTS.forEach((m, i) => { entries[`Mut${i}`] = { code: mutatedSource(m) }; });

let bundle;
try {
  bundle = await bundleScreens({ name: "ask-admin", entries });
} catch (e) {
  console.log(`\n  ❌ the card did not bundle: ${e?.message ?? e}`);
  process.exit(1);
}
const world = bundle && (await createWorld());
if (!bundle || !world) {
  console.log(`\n  ⏭  SKIP — needs esbuild, jsdom and PGlite (npm i --no-save @electric-sql/pglite)\n\n  ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
globalThis.CSS ??= { escape: (s) => String(s).replace(/["\\]/g, "\\$&") };
if (!globalThis.window.CSS) globalThis.window.CSS = globalThis.CSS;

const A = bundle.entries.Admin;
const T = bundle.entries.Types;
const C = bundle.entries.Copy;
const X = A.ASK_ADMIN_EXTRA;

// ─── [2] the rules, and each one proved to bite ─────────────────────────────

console.log("\n[2] the rules, and every rule proved to bite");

const mkStats = (over = {}) => ({
  ok: true, settings: { mode: "off", per_student: 20, per_day: 500 }, day: "2026-12-10",
  today: {}, last7: {}, days: [{ day: "2026-12-10", calls: 0, site_limit_reached: false }],
  students: { today: 0, last7: 0 }, heaviest: [],
  tests: { today: { ask: 0, ask_ai: 0 }, last7: { ask: 0, ask_ai: 0 } },
  state: { last_ok_at: null, last_ok_model: null, last_fail_at: null, last_fail_class: null }, testers: [],
  ...over,
});

const TODAY = {
  "phone:phone_only": 2, "phone:not_understood": 1, "phone:off_topic": 1, "phone:personal": 1, "phone:stress": 1, "phone:distress": 1,
  ok: 2, unclear: 1, off_topic: 1, stress: 1, distress: 1,
  "phone:exam_missing:neet": 2, "exam_missing:other": 1, "exam_missing:ssc_mts": 1, "phone:exam_missing:ssc_mts": 1,
  not_found: 3,
  "unsupported:difficulty": 1, "phone:unsupported:difficulty": 1, "phone:unsupported:marks": 2, "unsupported:other": 1,
  "fail:google_refused": 1, "fail:other": 2,
  "refused:daily_limit": 1, "refused:site_limit": 1, "refused:test_limit": 1, "refused:off": 9, "refused:not_tester": 9, "phone:held_back": 2,
  "speed:under_1s": 1, "speed:2_5_to_6s": 2, tokens_in: 500,
};
const LAST7 = { ...TODAY, ok: 14, "phone:phone_only": 12, "fail:google_refused": 5, "speed:over_6s": 3, "exam_missing:cat": 4 };
const FIGURES = mkStats({
  today: TODAY, last7: LAST7,
  days: [{ day: "2026-12-10", calls: 3, site_limit_reached: false }, { day: "2026-12-08", calls: 9, site_limit_reached: true }, { day: "2026-12-07", calls: 9, site_limit_reached: true }],
  students: { today: 5, last7: 1234567 },
  tests: { today: { ask: 1, ask_ai: 2 }, last7: { ask: 100000, ask_ai: 5 } },
  heaviest: [{ email: "a@x.in", calls: 4 }],
});

/** Every rule of admin.ts that is pure, worked by hand; returns the rules that do not hold. */
function rules(M) {
  const bad = [];
  const is = (actual, expected, what) => { if (JSON.stringify(actual) !== JSON.stringify(expected)) bad.push(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`); };
  const safe = (what, fn) => { try { fn(); } catch (e) { bad.push(`${what} threw ${e?.message}`); } };

  safe("limit", () => {
    for (const [typed, key, want] of [
      ["0", "per_student", 0], ["100", "per_student", 100], ["101", "per_student", null], ["-1", "per_student", null], ["1.5", "per_student", null],
      ["abc", "per_student", null], ["", "per_student", null], [" 7 ", "per_student", 7], ["05", "per_student", 5], ["1e2", "per_student", null], ["0x10", "per_student", null], ["+5", "per_student", null],
      ["٣", "per_student", null], ["0", "per_day", 0], ["5000", "per_day", 5000], ["5001", "per_day", null], ["101", "per_day", 101], ["99999999999999999999", "per_day", null],
    ]) is(M.parseAskLimit(typed, key), want, `${key} typed ${JSON.stringify(typed)}`);
    is(M.ASK_LIMIT_RANGES, { per_student: [0, 100], per_day: [0, 5000] }, "the ranges");
  });
  safe("problem", () => {
    is(M.askLimitProblem({ mode: "off", per_student: "101", per_day: "500" }), "Messages per student per day must be a whole number from 0 to 100.", "the sentence for the student limit");
    is(M.askLimitProblem({ mode: "off", per_student: "20", per_day: "5001" }), "Messages per day for the site must be a whole number from 0 to 5000.", "the sentence for the site limit");
    is(M.askLimitProblem({ mode: "off", per_student: "0", per_day: "0" }), null, "zero is allowed");
    is(M.askLimitProblem({ mode: "on", per_student: "100", per_day: "5000" }), null, "the top is allowed");
  });
  safe("patch", () => {
    const saved = { mode: "off", per_student: 20, per_day: 500 };
    is(M.askPatchFrom({ mode: "off", per_student: "20", per_day: "500" }, saved), {}, "nothing changed");
    is(M.askPatchFrom({ mode: "on", per_student: "20", per_day: "500" }, saved), { mode: "on" }, "only the switch");
    is(M.askPatchFrom({ mode: "off", per_student: "30", per_day: "500" }, saved), { per_student: 30 }, "only the student limit, as a number");
    is(M.askPatchFrom({ mode: "off", per_student: " 20 ", per_day: "0500" }, saved), {}, "the same number written otherwise is no change");
    is(M.askPatchFrom({ mode: "testers", per_student: "20", per_day: "abc" }, saved), { mode: "testers", per_day: "abc" }, "a typed value that is no number is kept to be refused");
  });
  safe("check", () => {
    const reply = { keys: [
      { slot: "primary", present: true, answered: true, status: 200, model_version: "m-001" },
      { slot: "fallback", present: true, answered: false, status: 429, model_version: null },
      { slot: "own", present: false, answered: false, status: null, model_version: null },
    ] };
    is(M.askCheckRows(reply).map((r) => [r.slot, r.state, r.modelVersion, r.status]), [
      ["own", "missing", null, null], ["primary", "answered", "m-001", null], ["fallback", "silent", null, 429], ["fallback2", "missing", null, null], ["fallback3", "missing", null, null],
    ], "five slots in their order, a slot left out is not set");
    is(M.askCheckRows(reply).map((r) => r.secret), ["CT_ASK_API_KEY", "GEMINI_API_KEY", "GEMINI_API_KEY_FALLBACK", "GEMINI_API_KEY_FALLBACK2", "GEMINI_API_KEY_FALLBACK3"], "named by the secret");
    is([M.askVersionMatches({ version: "2026-12-10.ask-1" }), M.askVersionMatches({ version: "2026-12-09.ask-0" })], [true, false], "the version against the site's");
    // (review) the builder's case had no shared key at all, so "the shared keys are in use" was untrue there; a shared key is present now.
    const sharedThere = { slot: "primary", present: true, answered: true, status: 200, model_version: "m" };
    is(M.askOwnKeyRefused({ keys: [{ slot: "own", present: true, answered: false, status: 403, model_version: null }, sharedThere] }), true, "an own key that is there and refused (403), a shared key there");
    // (review) the rules below, each with Google's own status (contract 4.5; call.ts UNUSABLE).
    for (const status of [400, 401, 403, 404]) is(M.askOwnKeyRefused({ keys: [{ slot: "own", present: true, answered: false, status, model_version: null }, sharedThere] }), true, `(review) own key ${status}: refused, the shared keys take over`);
    for (const status of [429, 500, 503, null]) is(M.askOwnKeyRefused({ keys: [{ slot: "own", present: true, answered: false, status, model_version: null }, sharedThere] }), false, `(review) own key ${status}: busy or silent, the walk ends there, the shared keys are not in use`);
    is(M.askOwnKeyRefused({ keys: [{ slot: "own", present: true, answered: false, status: 403, model_version: null }] }), false, "(review) own key refused and no shared key: nothing takes over");
    is(M.askOwnKeyRefused({ keys: [{ slot: "own", present: true, answered: false, status: 403, model_version: null }, { slot: "fallback3", present: true, answered: false, status: 429, model_version: null }] }), true, "(review) a shared key that is there but busy still takes the walk");
    is([M.askOwnKeyNote(true, null), M.askOwnKeyNote(false, null)], [true, false], "(review) no Check: today's tally decides");
    is(M.askOwnKeyNote(true, { keys: [{ slot: "own", present: true, answered: true, status: 200, model_version: "m" }, sharedThere] }), false, "(review) a Check made since says the own key answers: no note beside it");
    is(M.askOwnKeyNote(false, { keys: [{ slot: "own", present: true, answered: false, status: 404, model_version: null }, sharedThere] }), true, "(review) a Check says it is refused: the note, whatever the tally");
    is(/not allowed/i.test(M.ASK_ADMIN_EXTRA.checkNotAdmin), true, "(review) the 403 line has the runbook's words (contract 12.3)");
    is(M.askStatsView(mkStats({ today: { "phone:exam_missing:state_psc": 1, "phone:exam_missing:bank": 2, "phone:exam_missing:railway": 3 } })).rows.filter((r) => r.id.startsWith("exam_missing:")).map((r) => r.label), ["State PSC", "Bank exam", "Railway exam"], "(review) row labels start with a capital");
    is(M.askOwnKeyRefused({ keys: [{ slot: "own", present: false, answered: false, status: null, model_version: null }] }), false, "an own key that is not set");
    is(M.askOwnKeyRefused({ keys: [{ slot: "own", present: true, answered: true, status: 200, model_version: "m" }] }), false, "an own key that answered");
    is(M.askOwnKeyRefused(null), false, "no Check yet");
    is(M.readCheckReply({ keys: [] }), null, "a reply with no version is no reply");
    is(M.readCheckReply("x"), null, "text is no reply");
    is(M.readCheckReply({ version: "v", keys: [] })?.form, "responseFormat", "a reply with the usual form");
  });
  safe("last good", () => {
    is(M.askLastGood({ last_ok_at: null, last_ok_model: null }), "None yet", "none yet");
    const t = M.askLastGood({ last_ok_at: "2026-12-10T16:11:00Z", last_ok_model: "gemini-x" });
    if (!/^10 Dec 2026, 9:41\s?pm · gemini-x$/i.test(t)) bad.push(`the last good reply in India time: ${t}`);
  });
  safe("figures", () => {
    const view = M.askStatsView(FIGURES);
    const row = (id) => view.rows.find((r) => r.id === id);
    const v = (id) => row(id)?.values;
    const t = (id) => row(id)?.text;
    // Worked by hand from the table above.
    is([v("students"), t("students")], [[5, 1234567], ["5", "12,34,567"]], "students");
    is(v("phone"), [7, 17], "read on the phone alone: fixed readings and the phone's endings, not the held back, not the server's refusals");
    is(row("phone")?.note, C.adminPhoneCounts, "the phone's note sits under the phone's count");
    is(v("gemini"), [6, 18], "read by Gemini: ok, unclear, off topic, stress, distress");
    is(v("understood"), [4, 26], "understood: the phone's plus Gemini's ok");
    is(v("not_understood"), [2, 2], "not understood");
    is(v("off_topic"), [2, 2], "off topic");
    is(v("exam_missing"), [5, 9], "an exam the library lacks, both sides");
    is([v("exam_missing:neet"), v("exam_missing:ssc_mts"), v("exam_missing:other"), v("exam_missing:cat")], [[2, 2], [2, 2], [1, 1], [0, 4]], "by exam: the phone's and the function's counts, and a part seen only in the last seven days");
    is(view.rows.find((r) => r.id === "exam_missing:gate"), undefined, "an exam with no count is not listed");
    is(view.rows.filter((r) => r.id.startsWith("exam_missing:")).map((r) => r.label), ["NEET", "SSC MTS", "CAT", "Another exam"], "named, in the known order, the rest last");
    is(v("topic_missing"), [3, 3], "a topic the library lacks");
    is(v("cannot_do"), [5, 5], "something the builder cannot do");
    is(view.rows.filter((r) => r.id.startsWith("cannot_do:")).map((r) => [r.label, r.values[0]]), [["Difficulty", 2], ["Marks", 2], ["Something else", 1]], "by kind");
    is(v("failures"), [3, 7], "failures");
    is(view.rows.filter((r) => r.id.startsWith("fail:")).map((r) => [r.label, r.values]), [["Google refused: no free allowance left, or busy", [1, 5]], ["Any other error", [2, 2]]], "failures by kind, only those that happened");
    is(v("stopped"), [5, 5], "stopped by our own limits, the server's refusals for them and the phone's held back");
    is([t("site_limit_reached"), v("site_limit_reached")], [["No", "2 days"], [0, 2]], "the site's limit: not today, two of the days");
    is(v("speed"), [3, 6], "speed in all");
    is(view.rows.filter((r) => r.id.startsWith("speed:")).map((r) => [r.label, r.values]), [["Under 1 second", [1, 1]], ["1 to 2.5 seconds", [0, 0]], ["2.5 to 6 seconds", [2, 2]], ["Over 6 seconds", [0, 3]]], "all four speeds, zeros too");
    is([v("tests"), t("tests")], [[3, 100005], ["3", "1,00,005"]], "tests begun");
    is([v("tests:ask_ai"), v("tests:ask")], [[2, 5], [1, 100000]], "with Gemini, without");
    // The notes.
    is(row("fail:google_refused")?.note, C.adminNoteGoogleRefused, "the Google note beside a count that is not zero");
    is(view.rows.filter((r) => r.note).map((r) => r.id), ["phone", "fail:google_refused"], "no other note");
    is(view.ownKeyRefused, false, "own key not refused today");
    is(view.heaviest, [{ email: "a@x.in", calls: 4 }], "heaviest passed on");
  });
  safe("quiet", () => {
    const view = M.askStatsView(mkStats());
    is(view.rows.filter((r) => r.note).map((r) => r.id), ["phone"], "at zero: only the phone's note, which is always true");
    is(view.rows.filter((r) => r.kind === "sub").map((r) => r.id), ["speed:under_1s", "speed:1_to_2_5s", "speed:2_5_to_6s", "speed:over_6s", "tests:ask_ai", "tests:ask"], "at zero only the parts that always show");
    is(view.rows.every((r) => r.values[0] === 0 && r.values[1] === 0), true, "all zero");
    is(view.rows.find((r) => r.id === "site_limit_reached").text, ["No", "0 days"], "the site's limit at zero");
    const verifying = M.askStatsView(mkStats({ last7: { "fail:needs_verifying": 2 } }));
    is(verifying.rows.filter((r) => r.note && r.id !== "phone").map((r) => [r.id, r.note]), [["fail:needs_verifying", C.adminNoteNeedsVerifying]], "the verifying note, from the last seven days alone, and only it");
    is(M.askStatsView(mkStats({ today: { own_key_unusable: 3 } })).ownKeyRefused, true, "the own key refused today");
    is(M.askStatsView(mkStats({ last7: { own_key_unusable: 3 } })).ownKeyRefused, false, "an own key refused on an earlier day is not today's note");
    is(M.askStatsView(mkStats({ days: [{ day: "2026-12-10", calls: 500, site_limit_reached: true }] })).rows.find((r) => r.id === "site_limit_reached").text, ["Yes", "1 day"], "the site's limit reached today");
  });
  return bad;
}

await step("the rules hold for the real admin.ts", async () => {
  const bad = rules(A);
  assert(bad.length === 0, bad.join("\n     → "));
});

await step(`each of ${MUTANTS.length} rewrites of admin.ts is caught by the rules (every rule bites)`, async () => {
  const survivors = [];
  MUTANTS.forEach((m, i) => {
    const bad = rules(bundle.entries[`Mut${i}`]);
    if (bad.length === 0) survivors.push(m[0]);
  });
  assert(survivors.length === 0, `not caught: ${survivors.join("; ")}`);
});

await step("the ranges and every word of the admin deck are the ones the card was built against", async () => {
  eq(T.ASK_LIMIT_RANGES, { per_student: [0, 100], per_day: [0, 5000] }, "types.ts");
  eq([T.ASK_CHECK_REST_MS, T.ASK_FUNCTION_VERSION, T.ASK_FUNCTION], [30000, "2026-12-10.ask-1", "custom-test-ask"], "the Check's rest, the version and the function");
  const names = Object.keys(C).filter((k) => k.startsWith("admin"));
  assert(names.length >= 55, `the deck's admin lines (${names.length})`);
});

// ─── the card, on the real SQL ──────────────────────────────────────────────

const SEEDED = { enabled: true, sharing: true, max_questions: 100, max_minutes: 300, max_tests_per_day: 20, max_saved: 100 };
const ASK_DEFAULT = { mode: "off", per_day: 500, per_student: 20 };
const seen = []; // every state's text, for the banned-word scan
const row = async () => (await world.sql("select value from public.app_settings where key = 'custom_tests'"))[0]?.value ?? null;
const sorted = (o) => (o && typeof o === "object" && !Array.isArray(o) ? Object.fromEntries(Object.entries(o).sort(([x], [y]) => x.localeCompare(y))) : o);
const askPart = async () => sorted((await row()).ask);
const restOf = (v) => { const { ask, ...rest } = v; return Object.fromEntries(Object.entries(rest).sort(([x], [y]) => x.localeCompare(y))); };
const named = (client, name) => client.calls.filter((c) => c.name === name);

async function resetAsk() {
  world.functions.reset();
  await world.sql("delete from public.ct_ask_tally");
  await world.sql("delete from public.ct_ask_usage");
  await world.sql("delete from public.ct_ask_testers");
  await world.sql("update public.ct_ask_state set last_ok_at = null, last_ok_model = null, last_fail_at = null, last_fail_class = null");
  await world.resetCustomTests();
  await world.setSettings(SEEDED);
  await world.setAsk(ASK_DEFAULT);
}

const card = () => ui.document.querySelector('section[aria-label="Create custom test with AI"]');
const firstCard = () => ui.document.querySelector('section[aria-label="Custom tests"]');
const buttonIn = (root, name) => [...root.querySelectorAll("button")].find((b) => b.textContent.trim() === name || b.getAttribute("aria-label") === name);
const radio = (mode) => card().querySelector(`input[type="radio"][value="${mode}"]`);
const limit = (key) => card().querySelector(`input[name="${key}"]`);
const save = () => [...card().querySelectorAll("button")].find((b) => /^Save$|^Saving/.test(b.textContent.trim()));
const testerInput = () => card().querySelector('input[type="email"]');
const cardText = () => (card()?.textContent ?? "").replace(/\s+/g, " ").trim();
const figureRow = (id) => {
  const tr = card().querySelector(`tr[data-row="${id}"]`);
  return tr ? [...tr.querySelectorAll("th,td")].map((c) => c.textContent.trim()) : null;
};
const hasNote = (id) => !!card().querySelector(`tr[data-note="${id}"]`);
const noteText = (id) => card().querySelector(`tr[data-note="${id}"]`)?.textContent.trim() ?? null;
const spaced = (el) => {
  const walker = ui.document.createTreeWalker(el, 4);
  const parts = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) parts.push(n.textContent);
  return parts.join(" ").replace(/\s+/g, " ").trim();
};
function snap() {
  const root = card() ?? ui.container;
  // The card's own words and the toasts' (sonner injects a style sheet into the page: that is not ours).
  seen.push(spaced(root), ...[...ui.document.querySelectorAll("[data-sonner-toast]")].map((t) => spaced(t)));
  for (const el of root.querySelectorAll("[aria-label],[placeholder]")) seen.push(el.getAttribute("aria-label") ?? "", el.getAttribute("placeholder") ?? "");
}

function mount(user = "admin", entry = "AskOnly", client) {
  ui = mountScreen(bundle, { supabase: client ?? world.supabase(user), url: "/admin", routes: { "/admin": entry }, width: 360 });
  return ui;
}
const loaded = () => ui.waitFor(() => card() && radio("off") && save(), { label: "the card's controls", timeout: 15000 });

// ─── [3] the card ───────────────────────────────────────────────────────────

console.log("\n[3] the card: the seeded settings, each control saved and read back");
await resetAsk();

await step("the seeded settings are shown, with their ranges and words; Save is off until something differs; nothing is sent", async () => {
  const client = world.supabase("admin");
  mount("admin", "AskOnly", client);
  await loaded();
  eq([radio("off").checked, radio("testers").checked, radio("on").checked], [true, false, false], "Off is chosen");
  eq([limit("per_student").value, limit("per_day").value], ["20", "500"], "the two limits");
  const text = cardText();
  for (const line of [C.adminTitle, C.adminSwitchLabel, "Off", "Testers only", "On", C.adminSwitchHelp, C.adminTestersLabel, C.adminTestersHelp, C.adminPerStudent, C.adminPerSite, C.adminCountsAgain, "0–100 messages.", "0–5000 messages.", C.adminCheck, C.adminStatsNote, C.adminToday, C.adminLastSeven, `${C.adminCheckLastGood}: None yet`, X.noTesters]) {
    assert(text.includes(line), `the card says "${line}"`);
  }
  assert(save().disabled, "Save is off with nothing changed");
  ui.type(limit("per_student"), "21");
  await ui.waitFor(() => !save().disabled, { label: "Save turns on after a change" });
  ui.type(limit("per_student"), "20");
  await ui.waitFor(() => save().disabled, { label: "and off again when the change is undone" });
  eq(named(client, "admin_ct_ask_settings_set").length, 0, "no save was sent");
  eq(named(client, "admin_ct_ask_stats").length, 1, "one read");
  snap();
});

await step("settings the admin set before are what the card shows: testers mode, 7 and 70, one tester", async () => {
  await world.setAsk({ mode: "testers", per_student: 7, per_day: 70 });
  await world.setAskTester("studentB", true);
  mount();
  await loaded();
  eq([radio("testers").checked, limit("per_student").value, limit("per_day").value], [true, "7", "70"], "as the row holds them");
  assert(cardText().includes("bilal@example.in"), "the tester");
  assert(!!buttonIn(card(), X.removeLabel("bilal@example.in")), "Remove for the tester");
  await resetAsk();
});

await step("each control saved and read back from the row; only the changed ask setting is sent; the first card's settings are untouched", async () => {
  const before = restOf(await row());
  const client = world.supabase("admin");
  mount("admin", "AskOnly", client);
  await loaded();
  // The switch.
  ui.click(radio("testers"));
  await ui.waitFor(() => !save().disabled, { label: "Save on" });
  ui.click(save());
  await ui.waitFor(() => ui.text().includes(X.saved) && save().disabled && save().textContent.trim() === "Save", { label: "saved, and Save off again: the saved value is the new baseline" });
  eq(await askPart(), { mode: "testers", per_day: 500, per_student: 20 }, "the row holds the switch");
  eq(radio("testers").checked, true, "the card keeps it");
  // A limit.
  ui.type(limit("per_student"), "30");
  await ui.waitFor(() => !save().disabled, { label: "Save on" });
  ui.click(save());
  await ui.waitFor(async () => (await askPart()).per_student === 30 && save().disabled && save().textContent.trim() === "Save", { label: "the student limit saved" });
  // The other limit and the switch together.
  ui.click(radio("on"));
  ui.type(limit("per_day"), "900");
  await ui.waitFor(() => !save().disabled, { label: "Save on" });
  ui.click(save());
  await ui.waitFor(async () => (await askPart()).per_day === 900 && save().disabled && save().textContent.trim() === "Save", { label: "both saved" });
  eq(await askPart(), { mode: "on", per_day: 900, per_student: 30 }, "the row holds all three");
  eq(named(client, "admin_ct_ask_settings_set").map((c) => c.args.p_settings), [{ mode: "testers" }, { per_student: 30 }, { mode: "on", per_day: 900 }], "each save sent only what changed, and only ask keys");
  eq(restOf(await row()), before, "the first card's settings are untouched");
  // The setting is what a student's own status reads.
  eq((await world.call("studentA", "ct_ask_status", {})).mode, "on", "the database says it to a student");
});

await step("every bound, saved through the card: 0 and 100, 0 and 5000, and the row holds them", async () => {
  await resetAsk();
  mount();
  await loaded();
  for (const [key, vals] of [["per_student", [0, 100, 20]], ["per_day", [0, 5000, 500]]]) {
    for (const v of vals) {
      ui.type(limit(key), String(v));
      if (v !== (key === "per_student" ? 20 : 500) || (await askPart())[key] !== v) {
        await ui.waitFor(() => !save().disabled, { label: `Save on for ${key} = ${v}` });
        ui.click(save());
      }
      await ui.waitFor(async () => (await askPart())[key] === v && save().disabled && save().textContent.trim() === "Save", { label: `${key} = ${v} saved` });
    }
  }
  eq(await askPart(), ASK_DEFAULT, "back where it began");
});

await step("a limit out of range or not a number never leaves the page: the sentence names the range, the typing stays, nothing is written", async () => {
  await resetAsk();
  const client = world.supabase("admin");
  mount("admin", "AskOnly", client);
  await loaded();
  const bad = [
    ["per_student", "101", "Messages per student per day must be a whole number from 0 to 100."],
    ["per_student", "-1", "Messages per student per day must be a whole number from 0 to 100."],
    ["per_student", "1.5", "Messages per student per day must be a whole number from 0 to 100."],
    ["per_student", "abc", "Messages per student per day must be a whole number from 0 to 100."],
    ["per_student", "", "Messages per student per day must be a whole number from 0 to 100."],
    ["per_student", "1e1", "Messages per student per day must be a whole number from 0 to 100."],
    ["per_day", "5001", "Messages per day for the site must be a whole number from 0 to 5000."],
    ["per_day", "-5", "Messages per day for the site must be a whole number from 0 to 5000."],
    ["per_day", "12.5", "Messages per day for the site must be a whole number from 0 to 5000."],
    ["per_day", "many", "Messages per day for the site must be a whole number from 0 to 5000."],
    ["per_day", "  ", "Messages per day for the site must be a whole number from 0 to 5000."],
  ];
  for (const [key, typed, sentence] of bad) {
    ui.type(limit(key), typed);
    await ui.waitFor(() => !save().disabled, { label: `Save on for ${key} = ${JSON.stringify(typed)}` });
    ui.click(save());
    await ui.waitFor(() => cardText().includes(sentence), { label: `${key} = ${JSON.stringify(typed)} refused` });
    eq(limit(key).value, typed, "the typing is kept");
    assert(!save().disabled, "Save stays on to try again");
    eq(named(client, "admin_ct_ask_settings_set").length, 0, `${key} = ${JSON.stringify(typed)}: no call was made`);
    eq(await askPart(), ASK_DEFAULT, "nothing was written");
    // The next edit clears the sentence.
    ui.type(limit(key), key === "per_student" ? "20" : "500");
    await ui.waitFor(() => !cardText().includes("must be a whole number"), { label: "the sentence goes on the next edit" });
  }
  // A good value after a refusal goes through.
  ui.type(limit("per_day"), "abc");
  ui.click(save());
  await ui.waitFor(() => cardText().includes("must be a whole number"), { label: "refused again" });
  ui.type(limit("per_day"), "600");
  ui.click(save());
  await ui.waitFor(async () => (await askPart()).per_day === 600, { label: "the good value saved" });
  eq(named(client, "admin_ct_ask_settings_set").length, 1, "one call in all");
  snap();
});

await step("the other way round: saving the Custom tests card keeps the ask part, and the ask card keeps the first card's settings", async () => {
  await resetAsk();
  await world.setAsk({ mode: "testers", per_student: 9, per_day: 90 });
  await world.setAskTester("studentA", true);
  const client = world.supabase("admin");
  mount("admin", "Both", client);
  await loaded();
  await ui.waitFor(() => firstCard() && firstCard().querySelector('input[name="max_questions"]'), { label: "the first card", timeout: 15000 });
  const q = firstCard().querySelector('input[name="max_questions"]');
  ui.type(q, "150");
  const firstSave = () => buttonIn(firstCard(), "Save");
  await ui.waitFor(() => !firstSave().disabled, { label: "the first card's Save on" });
  ui.click(firstSave());
  await ui.waitFor(async () => (await row()).max_questions === 150, { label: "the first card saved" });
  eq(await askPart(), { mode: "testers", per_day: 90, per_student: 9 }, "the ask part is as it was");
  eq((await world.sql("select count(*)::int as n from public.ct_ask_testers"))[0].n, 1, "and its tester list");
  eq(named(client, "admin_custom_test_settings_set").map((c) => Object.keys(c.args.p_settings)), [["max_questions"]], "the first card sent no ask key");
  eq(named(client, "admin_ct_ask_settings_set").length, 0, "and the ask card sent nothing");
  eq([radio("testers").checked, limit("per_student").value, limit("per_day").value], [true, "9", "90"], "the ask card still shows its own");
  // And the ask card's save leaves the first card's row alone.
  ui.click(radio("off"));
  await ui.waitFor(() => !save().disabled, { label: "the ask Save on" });
  ui.click(save());
  await ui.waitFor(async () => (await askPart()).mode === "off", { label: "the ask card saved" });
  const after = await row();
  eq([after.max_questions, after.max_minutes, after.enabled, after.sharing, after.max_tests_per_day, after.max_saved], [150, 300, true, true, 20, 100], "the first card's settings are untouched");
});

await step("another admin changed the other limit while this card was open: Save keeps their change and shows it", async () => {
  await resetAsk();
  mount();
  await loaded();
  await world.setAsk({ per_day: 77 });
  ui.type(limit("per_student"), "40");
  await ui.waitFor(() => !save().disabled, { label: "Save on" });
  ui.click(save());
  await ui.waitFor(() => limit("per_day").value === "77" && save().disabled && save().textContent.trim() === "Save", { label: "the card shows the other admin's change" });
  eq(await askPart(), { mode: "off", per_day: 77, per_student: 40 }, "both are in the row");
});

await step("a refusal from the database is shown as its own sentence and the typing is kept", async () => {
  await resetAsk();
  mount("admin", "AskOnly");
  await loaded();
  // The row deleted by hand: the setter's own sentence.
  const kept = await row();
  await world.sql("delete from public.app_settings where key = 'custom_tests'");
  try {
    ui.click(radio("on"));
    await ui.waitFor(() => !save().disabled, { label: "Save on" });
    ui.click(save());
    await ui.waitFor(() => cardText().includes("The custom_tests settings row is missing"), { label: "the database's sentence" });
    eq(radio("on").checked, true, "the choice is kept");
  } finally {
    await world.sql("insert into public.app_settings (key, value) values ('custom_tests', $1::jsonb) on conflict (key) do update set value = excluded.value", [JSON.stringify(kept)]);
  }
  // A network failure on save.
  const client = world.supabase("admin");
  mount("admin", "AskOnly", client);
  await loaded();
  client.failNext("admin_ct_ask_settings_set");
  ui.click(radio("testers"));
  await ui.waitFor(() => !save().disabled, { label: "Save on" });
  ui.click(save());
  await ui.waitFor(() => cardText().includes(X.saveNetwork), { label: "the network sentence" });
  assert(!save().disabled && radio("testers").checked, "the change is kept, Save can be pressed again");
  ui.click(save());
  await ui.waitFor(async () => (await askPart()).mode === "testers", { label: "saved on the second press" });
});

// ─── [4] testers ────────────────────────────────────────────────────────────

console.log("\n[4] testers");

await step("a tester added by e-mail typed in another case; Enter adds too; a second add makes no second entry; removed again", async () => {
  await resetAsk();
  const client = world.supabase("admin");
  mount("admin", "AskOnly", client);
  await loaded();
  ui.type(testerInput(), "  ASHA@Example.IN ");
  await ui.waitFor(() => !buttonIn(card(), X.add).disabled, { label: "Add on" });
  ui.click(buttonIn(card(), X.add));
  await ui.waitFor(() => cardText().includes("asha@example.in") && !cardText().includes(X.noTesters), { label: "the tester listed under the address the account has" });
  eq(testerInput().value, "", "the box is emptied");
  eq(named(client, "admin_ct_ask_tester_set").map((c) => c.args), [{ p_email: "ASHA@Example.IN", p_on: true }], "the typed address, trimmed, as typed");
  eq((await world.sql("select u.email from public.ct_ask_testers t join auth.users u on u.id = t.user_id")).map((r) => r.email), ["asha@example.in"], "the row");
  // Enter adds a second one.
  ui.type(testerInput(), "bilal@example.in");
  ui.press("Enter", testerInput());
  await ui.waitFor(() => cardText().includes("bilal@example.in"), { label: "Enter added Bilal" });
  // The same again: no second entry.
  ui.type(testerInput(), "Bilal@example.IN");
  ui.click(buttonIn(card(), X.add));
  await ui.waitFor(() => named(client, "admin_ct_ask_tester_set").length === 3 && testerInput().value === "", { label: "the third add answered" });
  eq([...card().querySelectorAll("ul li")].map((li) => li.textContent.trim()), ["asha@example.in", "bilal@example.in"], "two entries, in order of address");
  // Remove one.
  ui.click(buttonIn(card(), X.removeLabel("asha@example.in")));
  await ui.waitFor(() => !cardText().includes("asha@example.in"), { label: "Asha removed" });
  eq((await world.sql("select u.email from public.ct_ask_testers t join auth.users u on u.id = t.user_id")).map((r) => r.email), ["bilal@example.in"], "the row after the removal");
  ui.click(buttonIn(card(), X.removeLabel("bilal@example.in")));
  await ui.waitFor(() => cardText().includes(X.noTesters), { label: "none left" });
  eq((await world.sql("select count(*)::int as n from public.ct_ask_testers"))[0].n, 0, "the table is empty");
  eq(named(client, "admin_ct_ask_settings_set").length, 0, "adding and removing never touch Save");
});

await step("a creator's e-mail and the admin's own are refused in plain words, an unknown e-mail too; nothing is added and the typing stays", async () => {
  await resetAsk();
  mount();
  await loaded();
  const admin = world.users.admin.email;
  for (const [typed, sentence] of [["chitra@example.in", X.testerNotStudent], ["CHITRA@example.in", X.testerNotStudent], [admin, X.testerNotStudent], ["nobody@example.in", X.testerNotFound], ["not an address", X.testerNotFound]]) {
    ui.type(testerInput(), typed);
    ui.click(buttonIn(card(), X.add));
    await ui.waitFor(() => cardText().includes(sentence), { label: `${typed} refused: ${sentence}` });
    eq(testerInput().value, typed, "the typing is kept");
    eq((await world.sql("select count(*)::int as n from public.ct_ask_testers"))[0].n, 0, `${typed}: nobody was added`);
    ui.type(testerInput(), "");
    await ui.waitFor(() => !cardText().includes(sentence), { label: "the sentence goes when the box is edited" });
  }
  assert(buttonIn(card(), X.add).disabled, "Add is off with an empty box");
  assert(!/\bI\b|please|!/i.test(`${X.testerNotStudent} ${X.testerNotFound}`), "plain words");
  snap();
});

await step("a failed tester call says so and keeps the typing; the list is the database's after each change", async () => {
  await resetAsk();
  const client = world.supabase("admin");
  mount("admin", "AskOnly", client);
  await loaded();
  client.failNext("admin_ct_ask_tester_set");
  ui.type(testerInput(), "asha@example.in");
  ui.click(buttonIn(card(), X.add));
  await ui.waitFor(() => cardText().includes(X.testerFailed), { label: "the failure said" });
  eq(testerInput().value, "asha@example.in", "the typing stays");
  ui.click(buttonIn(card(), X.add));
  await ui.waitFor(() => cardText().includes("asha@example.in") && !cardText().includes(X.testerFailed), { label: "the second press adds" });
});

await step("end to end: a tester sees the status the window reads, a student who is not one does not; adding a tester is not part of Save", async () => {
  await resetAsk();
  mount();
  await loaded();
  ui.click(radio("testers"));
  await ui.waitFor(() => !save().disabled, { label: "Save on" });
  ui.click(save());
  await ui.waitFor(async () => (await askPart()).mode === "testers", { label: "testers mode saved" });
  ui.type(testerInput(), "bilal@example.in");
  ui.click(buttonIn(card(), X.add));
  await ui.waitFor(() => cardText().includes("bilal@example.in"), { label: "Bilal listed" });
  eq(await world.call("studentB", "ct_ask_status", {}).then((s) => [s.mode, s.on_for_me]), ["testers", true], "the tester");
  eq(await world.call("studentA", "ct_ask_status", {}).then((s) => [s.mode, s.on_for_me]), ["testers", false], "the other student");
});

// ─── [5] Check ──────────────────────────────────────────────────────────────

console.log("\n[5] Check");

const keyOf = (slot, over = {}) => ({ slot, present: false, answered: false, status: null, model_version: null, ...over });
const GOOD = () => ({
  version: T.ASK_FUNCTION_VERSION, model: "gemini-3.5-flash-lite", model_ignored: false, form: "responseFormat",
  keys: [keyOf("own"), keyOf("primary", { present: true, answered: true, status: 200, model_version: "gemini-3.5-flash-lite-001" }),
    keyOf("fallback", { present: true, answered: true, status: 200, model_version: "gemini-3.5-flash-lite-002" }), keyOf("fallback2"), keyOf("fallback3")],
});
const checkButton = () => buttonIn(card(), C.adminCheck) ?? buttonIn(card(), C.adminChecking);
const clickCheck = () => ui.click(checkButton());
const dl = () => { const el = card()?.querySelector("[data-check]"); return el ? spaced(el) : ""; };

// The rest of ASK_CHECK_REST_MS is a timer; hold it and fire it by hand.
const realSetTimeout = globalThis.setTimeout;
let rests = [];
function holdRestTimer() {
  rests = [];
  globalThis.setTimeout = (fn, ms, ...rest) => {
    if (ms === T.ASK_CHECK_REST_MS) { rests.push({ fn, ms }); return 9e9 + rests.length; }
    return realSetTimeout(fn, ms, ...rest);
  };
}
const releaseRestTimer = () => { globalThis.setTimeout = realSetTimeout; };

await step("a good reply: the version and that it is the site's, the model, the form, each key, the last good reply; the function got { check: true } from the admin", async () => {
  await resetAsk();
  await world.serviceClient().rpc("ct_ask__finish", { p_day: null, p_keys: ["ok"], p_model: "gemini-3.5-flash-lite", p_ms: 900, p_tokens_in: 1, p_tokens_out: 1 });
  world.functions.handle(T.ASK_FUNCTION, () => fnJson(GOOD()));
  holdRestTimer();
  try {
    mount();
    await loaded();
    assert(/Last good reply: \d{1,2} \w{3} \d{4}, \d{1,2}:\d{2}\s?[ap]m · gemini-3\.5-flash-lite/i.test(cardText()), `the last good reply, time and model: ${cardText().slice(0, 600)}`);
    clickCheck();
    await ui.waitFor(() => dl().includes("Function version"), { label: "the result" });
    const text = dl();
    assert(text.includes(`${T.ASK_FUNCTION_VERSION} · ${C.adminCheckVersionSame}`), `the version is the site's: ${text}`);
    assert(!text.includes(C.adminCheckVersionDiffers), "not flagged as different");
    assert(text.includes("Model gemini-3.5-flash-lite") && text.includes("Request form responseFormat"), "the model and the form");
    assert(!text.includes(C.adminCheckModelIgnored), "the model was not ignored: no line about it");
    const k = (slot) => card().querySelector(`li[data-key="${slot}"]`).textContent.replace(/\s+/g, " ").trim();
    eq(k("own"), `CT_ASK_API_KEY${C.adminKeyMissing}`, "the own key is not set");
    eq(k("primary"), `GEMINI_API_KEY${C.adminKeyPresent} · ${C.adminKeyAnswered} · gemini-3.5-flash-lite-001`, "primary answered, with the model version");
    eq(k("fallback"), `GEMINI_API_KEY_FALLBACK${C.adminKeyPresent} · ${C.adminKeyAnswered} · gemini-3.5-flash-lite-002`, "fallback answered");
    eq([k("fallback2"), k("fallback3")], [`GEMINI_API_KEY_FALLBACK2${C.adminKeyMissing}`, `GEMINI_API_KEY_FALLBACK3${C.adminKeyMissing}`], "the others are not set");
    assert(!cardText().includes(C.adminNoteOwnKeyRefused), "no note about the own key");
    eq(world.functions.calls.filter((c) => c.name === T.ASK_FUNCTION).map((c) => [c.body, c.userKey]), [[{ check: true }, "admin"]], "one call, the admin's, { check: true }");
    snap();
  } finally { releaseRestTimer(); }
});

await step("a version that differs is said so beside the site's; a model value that was ignored says so", async () => {
  world.functions.reset();
  world.functions.handle(T.ASK_FUNCTION, () => fnJson({ ...GOOD(), version: "2026-12-09.ask-0", model_ignored: true, form: "responseJsonSchema" }));
  holdRestTimer();
  try {
    mount();
    await loaded();
    clickCheck();
    await ui.waitFor(() => dl().includes("Function version"), { label: "the result" });
    const text = dl();
    assert(text.includes(`2026-12-09.ask-0 · ${C.adminCheckVersionDiffers} (${X.siteVersion(T.ASK_FUNCTION_VERSION)})`), `the difference: ${text}`);
    assert(!text.includes(C.adminCheckVersionSame), "not called the same");
    assert(text.includes(C.adminCheckModelIgnored), "the ignored model value");
    assert(text.includes("Request form responseJsonSchema"), "the other form");
  } finally { releaseRestTimer(); }
});

await step("a key missing, a key that did not answer (with Google's status), a key that did; the own key refused shows its note", async () => {
  world.functions.reset();
  world.functions.handle(T.ASK_FUNCTION, () => fnJson({
    ...GOOD(),
    keys: [keyOf("own", { present: true, answered: false, status: 403 }), keyOf("primary", { present: true, answered: false, status: 429 }),
      keyOf("fallback", { present: true, answered: true, status: 200, model_version: "m-9" }), keyOf("fallback2"), keyOf("fallback3", { present: true, answered: false, status: null })],
  }));
  holdRestTimer();
  try {
    mount();
    await loaded();
    assert(!cardText().includes(C.adminNoteOwnKeyRefused), "no own-key note before a Check");
    clickCheck();
    await ui.waitFor(() => dl().includes("Function version"), { label: "the result" });
    const k = (slot) => card().querySelector(`li[data-key="${slot}"]`).textContent.replace(/\s+/g, " ").trim();
    eq(k("own"), `CT_ASK_API_KEY${C.adminKeyPresent} · ${C.adminKeyNoAnswer} · status 403`, "own: there, no answer, 403");
    eq(k("primary"), `GEMINI_API_KEY${C.adminKeyPresent} · ${C.adminKeyNoAnswer} · status 429`, "primary: no answer, 429");
    eq(k("fallback"), `GEMINI_API_KEY_FALLBACK${C.adminKeyPresent} · ${C.adminKeyAnswered} · m-9`, "fallback answered");
    eq(k("fallback2"), `GEMINI_API_KEY_FALLBACK2${C.adminKeyMissing}`, "fallback2 not set");
    eq(k("fallback3"), `GEMINI_API_KEY_FALLBACK3${C.adminKeyPresent} · ${C.adminKeyNoAnswer}`, "fallback3: no answer and no status (the network)");
    assert(cardText().includes(C.adminNoteOwnKeyRefused), "the own key is there and silent: its note appears");
    snap();
  } finally { releaseRestTimer(); }
});

await step("403 (not the admin), 401, 404, 500, a reply that is no reply and a network failure: each in its own plain words, the card stays", async () => {
  const cases = [
    ["403", () => fnJson({ ok: false, code: "off" }, 403), X.checkNotAdmin],
    ["401", () => new Response(null, { status: 401 }), X.checkSignedOut],
    ["404", () => new Response("Not Found", { status: 404 }), X.checkNotDeployed],
    ["500", () => fnJson({ ok: false, code: "ai_failed" }, 500), X.checkFailed],
    ["502", () => fnJson({ ok: false, code: "ai_failed" }, 502), X.checkFailed],
    ["a 200 with text", () => new Response("hello", { status: 200 }), X.checkFailed],
    ["a 200 that is not a Check", () => fnJson({ ok: true }), X.checkFailed],
    ["a network failure", () => fnNetworkFailure(), X.checkNetwork],
    ["a handler that throws", () => { throw new Error("boom"); }, X.checkNetwork],
  ];
  for (const [what, make, words] of cases) {
    world.functions.reset();
    world.functions.handle(T.ASK_FUNCTION, make);
    holdRestTimer();
    try {
      mount();
      await loaded();
      clickCheck();
      await ui.waitFor(() => cardText().includes(words), { label: `${what}: "${words}"` });
      assert(!card().querySelector("[data-check]"), `${what}: no result is shown`);
      assert(!/boom|Failed to fetch|FunctionsHttpError|non-2xx/.test(cardText()), `${what}: none of the technical words`);
      assert(!!limit("per_student") && !!save(), `${what}: the controls stay`);
      snap();
    } finally {
      releaseRestTimer();
      ui.unmount();
      ui = null;
    }
  }
});

await step("Checking... while it waits; the rest of ASK_CHECK_REST_MS between two Checks: a second press is no call, the timer is exactly that long, and after it the button is back", async () => {
  world.functions.reset();
  let release;
  const gate = new Promise((r) => { release = r; });
  world.functions.handle(T.ASK_FUNCTION, async () => { await gate; return fnJson(GOOD()); });
  holdRestTimer();
  try {
    mount();
    await loaded();
    clickCheck();
    await ui.waitFor(() => checkButton().textContent.trim() === C.adminChecking && checkButton().disabled, { label: "Checking... and off" });
    clickCheck();
    eq(world.functions.calls.length, 1, "pressing again while it waits is no second call");
    release();
    await ui.waitFor(() => dl().includes("Function version"), { label: "the result" });
    eq(rests.map((r) => r.ms), [T.ASK_CHECK_REST_MS, ], "one rest, exactly ASK_CHECK_REST_MS (30 s)");
    assert(checkButton().disabled && checkButton().textContent.trim() === C.adminCheck, "resting: the button is back to Check but off");
    assert(cardText().includes(X.checkRest), "and says why");
    clickCheck();
    ui.click(checkButton());
    await ui.sleep(60);
    eq(world.functions.calls.length, 1, "pressed twice during the rest: still one call");
    // The rest ends.
    rests[0].fn();
    await ui.waitFor(() => !checkButton().disabled && !cardText().includes(X.checkRest), { label: "the rest is over" });
    clickCheck();
    await ui.waitFor(() => world.functions.calls.length === 2, { label: "the second Check goes" });
    await ui.waitFor(() => rests.length === 2 && rests[1].ms === T.ASK_CHECK_REST_MS, { label: "and rests again" });
  } finally { releaseRestTimer(); }
});

await step("a failed Check rests too, and a good one afterwards replaces the failure", async () => {
  world.functions.reset();
  let n = 0;
  world.functions.handle(T.ASK_FUNCTION, () => (++n === 1 ? fnNetworkFailure() : fnJson(GOOD())));
  holdRestTimer();
  try {
    mount();
    await loaded();
    clickCheck();
    await ui.waitFor(() => cardText().includes(X.checkNetwork), { label: "the failure" });
    assert(checkButton().disabled, "a failed Check rests as well: Google is not asked again at once");
    rests[0].fn();
    await ui.waitFor(() => !checkButton().disabled, { label: "rest over" });
    clickCheck();
    await ui.waitFor(() => dl().includes("Function version") && !cardText().includes(X.checkNetwork), { label: "the good result replaces the failure" });
  } finally { releaseRestTimer(); }
});

// ─── [6] the figures ────────────────────────────────────────────────────────

console.log("\n[6] the figures: real traffic, zero, the thousands, the three notes");

const dayAgo = async (k) => (await world.sql("select (public.custom_test__day() - $1::int)::text as d", [k]))[0].d;

await step("after real traffic: every figure of Today and Last 7 days is what was sent, grouped as plan 16 lists them", async () => {
  await resetAsk();
  await world.setAsk({ mode: "on", per_student: 20, per_day: 500 });
  const svc = world.serviceClient();
  const begin = async (user) => { const r = await world.call(user, "ct_ask_begin", {}); assert(r.ok, `begin ${user}: ${JSON.stringify(r)}`); };
  const finish = async (keys, ms, model = "gemini-3.5-flash-lite", ti = null, to = null) => {
    const r = await svc.rpc("ct_ask__finish", { p_day: null, p_keys: keys, p_model: model, p_ms: ms, p_tokens_in: ti, p_tokens_out: to });
    assert(r.error == null && r.data?.ok, `finish ${keys}: ${JSON.stringify(r)}`);
  };
  // Six messages the function took: A four, B two. Each is one outcome and what went with it.
  await begin("studentA"); await finish(["ok", "not_found", "unsupported:difficulty"], 800, "gemini-3.5-flash-lite", 1200, 100);
  await begin("studentA"); await finish(["unclear"], 3000, "gemini-3.5-flash-lite", 1500, 50);
  await begin("studentA"); await finish(["fail:google_refused", "slot:primary:refused"], 7000, null);
  await begin("studentB"); await finish(["off_topic", "exam_missing:other"], 2000);
  await begin("studentB"); await finish(["fail:needs_verifying"], 500, null);
  await begin("studentA"); await finish(["ok", "own_key_unusable"], 1500);
  await finish(["refused:daily_limit"], null, null);
  // The phone's counts, sent when the window closed.
  assert((await world.call("studentA", "ct_ask_note", { p_keys: ["phone:phone_only", "phone:phone_only", "phone:not_understood", "phone:exam_missing:neet", "phone:unsupported:marks", "phone:held_back"] })).ok, "A's note");
  assert((await world.call("studentB", "ct_ask_note", { p_keys: ["phone:off_topic", "phone:exam_missing:neet", "phone:personal"] })).ok, "B's note");
  // Tests begun from the window: one without Gemini, one with, one not from the window.
  for (const quick of ["ask", "ask-ai", "quick10"]) assert((await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 5, quick }) })).ok, `a test made with ${quick}`);
  // An earlier day inside the window, and one just outside it.
  const d3 = await dayAgo(3);
  const d7 = await dayAgo(7);
  await world.sql("insert into public.ct_ask_tally (day, key, n) values ($1::date, 'ok', 10), ($1::date, 'fail:google_refused', 4), ($1::date, 'refused:site_limit', 1), ($1::date, 'calls', 14), ($2::date, 'ok', 999), ($2::date, 'calls', 999)", [d3, d7]);

  mount();
  await loaded();
  const f = (id) => figureRow(id)?.slice(1);
  eq(f("students"), ["2", "2"], "students: Asha and Bilal");
  eq(f("phone"), ["5", "5"], "read on the phone alone: 2 + 1 + 1 off topic + 1 personal");
  eq(noteText("phone"), C.adminPhoneCounts, "the phone's note");
  eq(f("gemini"), ["4", "14"], "read by Gemini: 2 ok + 1 unclear + 1 off topic; last 7 adds the 10 ok");
  eq(f("understood"), ["4", "14"], "understood: 2 on the phone + 2 ok; last 7: 2 + 12");
  eq(f("not_understood"), ["2", "2"], "not understood: 1 + 1");
  eq(f("off_topic"), ["2", "2"], "off topic: 1 + 1");
  eq(f("exam_missing"), ["3", "3"], "an exam the library lacks: NEET twice and one other");
  eq([f("exam_missing:neet"), f("exam_missing:other")], [["2", "2"], ["1", "1"]], "by exam");
  eq(f("topic_missing"), ["1", "1"], "a topic the library lacks");
  eq(f("cannot_do"), ["2", "2"], "something it cannot do: difficulty (Gemini) and marks (phone)");
  eq([f("cannot_do:difficulty"), f("cannot_do:marks")], [["1", "1"], ["1", "1"]], "by kind");
  eq(f("failures"), ["2", "6"], "failures: 1 + 1; last 7 adds 4");
  eq([f("fail:google_refused"), f("fail:needs_verifying")], [["1", "5"], ["1", "1"]], "by kind");
  eq(f("stopped"), ["2", "3"], "stopped: one refused daily limit and one held back; last 7 adds the site-limit refusal of three days ago");
  eq(f("site_limit_reached"), ["No", "1 day"], "the site's limit: not today, once in the week");
  eq(f("speed"), ["6", "6"], "six replies timed");
  eq(["speed:under_1s", "speed:1_to_2_5s", "speed:2_5_to_6s", "speed:over_6s"].map((id) => f(id)[0]), ["2", "2", "1", "1"], "800 and 500 under a second, 2000 and 1500 up to 2.5, 3000, 7000");
  eq(f("tests"), ["2", "2"], "tests begun from the window");
  eq([f("tests:ask_ai"), f("tests:ask")], [["1", "1"], ["1", "1"]], "with Gemini, without");
  eq([...card().querySelectorAll("[data-heaviest] li")].map((li) => spaced(li)), ["asha@example.in 4", "bilal@example.in 2"], "the heaviest today, most first");
  assert(hasNote("fail:google_refused") && noteText("fail:google_refused") === C.adminNoteGoogleRefused, "the Google note");
  assert(hasNote("fail:needs_verifying") && noteText("fail:needs_verifying") === C.adminNoteNeedsVerifying, "the verifying note");
  assert(cardText().includes(C.adminNoteOwnKeyRefused), "the own key was refused today: its note");
  assert(!figureRow("exam_missing:gate") && !figureRow("fail:other"), "parts with no count are not listed");
  snap();
});

await step("at zero: every figure 0, the site's limit No, no heaviest list, none of the three notes", async () => {
  await resetAsk();
  mount();
  await loaded();
  const view = [...card().querySelectorAll("tr[data-row]")].map((tr) => [tr.dataset.row, ...[...tr.querySelectorAll("td")].map((c) => c.textContent.trim())]);
  for (const [id, a, b] of view) {
    if (id === "site_limit_reached") eq([a, b], ["No", "0 days"], "the site's limit");
    else eq([id, a, b], [id, "0", "0"], `${id} at zero`);
  }
  assert(view.length >= 15, `the rows are there (${view.length})`);
  assert(!card().querySelector("[data-heaviest]"), "no heaviest list");
  assert(!card().querySelector("tr[data-note]:not([data-note='phone'])"), "no note but the phone's, which always applies");
  for (const note of [C.adminNoteGoogleRefused, C.adminNoteNeedsVerifying, C.adminNoteOwnKeyRefused]) assert(!cardText().includes(note), "no note about a problem that has not happened");
  snap();
});

await step("in the thousands: Indian grouping, 12,34,567 and 1,23,456 and 13,58,023", async () => {
  await resetAsk();
  await world.sql("insert into public.ct_ask_tally (day, key, n) values (public.custom_test__day(), 'phone:phone_only', 1234567), (public.custom_test__day(), 'ok', 123456), (public.custom_test__day(), 'calls', 123456)");
  mount();
  await loaded();
  eq(figureRow("phone").slice(1), ["12,34,567", "12,34,567"], "the phone's");
  eq(figureRow("gemini").slice(1), ["1,23,456", "1,23,456"], "Gemini's");
  eq(figureRow("understood").slice(1), ["13,58,023", "13,58,023"], "understood");
  snap();
});

await step("each of the three notes appears only when it applies", async () => {
  const notes = () => [C.adminNoteGoogleRefused, C.adminNoteNeedsVerifying, C.adminNoteOwnKeyRefused].map((n) => cardText().includes(n));
  const inTally = async (rows) => {
    await resetAsk();
    for (const [dayBack, key, n] of rows) await world.sql("insert into public.ct_ask_tally (day, key, n) values ((public.custom_test__day() - $1::int), $2, $3)", [dayBack, key, n]);
  };
  // Nothing.
  await inTally([[0, "ok", 5], [0, "fail:other", 1], [0, "fail:google_error", 2]]);
  mount(); await loaded();
  eq(notes(), [false, false, false], "failures that are neither: no note");
  ui.unmount(); ui = null;
  // Google refused, today.
  await inTally([[0, "fail:google_refused", 1]]);
  mount(); await loaded();
  eq(notes(), [true, false, false], "Google refused: its note alone");
  eq(card().querySelector("tr[data-note='fail:google_refused']").previousElementSibling.dataset.row, "fail:google_refused", "beside its count");
  ui.unmount(); ui = null;
  // Google refused, three days ago only: the week's count is not zero.
  await inTally([[3, "fail:google_refused", 2]]);
  mount(); await loaded();
  eq(notes(), [true, false, false], "Google refused only earlier in the week: still its note");
  ui.unmount(); ui = null;
  // A key that needs verifying.
  await inTally([[0, "fail:needs_verifying", 1]]);
  mount(); await loaded();
  eq(notes(), [false, true, false], "a key that needs verifying: its note alone");
  eq(card().querySelector("tr[data-note='fail:needs_verifying']").previousElementSibling.dataset.row, "fail:needs_verifying", "beside its count");
  ui.unmount(); ui = null;
  // The own key refused, today.
  await inTally([[0, "own_key_unusable", 1]]);
  mount(); await loaded();
  eq(notes(), [false, false, true], "the window's own key refused today: its note alone");
  ui.unmount(); ui = null;
  // The own key refused three days ago: not today's.
  await inTally([[3, "own_key_unusable", 4]]);
  mount(); await loaded();
  eq(notes(), [false, false, false], "refused on an earlier day: no note");
  ui.unmount(); ui = null;
  // The own key refused, said by a Check: the same note; a Check that is fine: none.
  await inTally([]);
  world.functions.reset();
  world.functions.handle(T.ASK_FUNCTION, () => fnJson({ ...GOOD(), keys: [keyOf("own", { present: true, answered: false, status: 400 }), ...GOOD().keys.slice(1)] }));
  holdRestTimer();
  try {
    mount(); await loaded();
    eq(notes(), [false, false, false], "before the Check");
    clickCheck();
    await ui.waitFor(() => dl().includes("Function version"), { label: "the result" });
    eq(notes(), [false, false, true], "the Check says the own key does not answer");
    ui.unmount(); ui = null;
    world.functions.reset();
    world.functions.handle(T.ASK_FUNCTION, () => fnJson(GOOD()));
    mount(); await loaded();
    clickCheck();
    await ui.waitFor(() => dl().includes("Function version"), { label: "the good result" });
    eq(notes(), [false, false, false], "a Check that finds nothing wrong: no note");
  } finally { releaseRestTimer(); }
});

// ─── [7] states ─────────────────────────────────────────────────────────────

console.log("\n[7] not an admin, the SQL missing, a failed read, the words");

await step("not an admin: the database's sentence, no controls, no Check, no figures; nothing written", async () => {
  await resetAsk();
  for (const who of ["creator", "studentA"]) {
    mount(who);
    await ui.waitFor(() => ui.text().includes("Access Denied: Admin privileges required."), { label: `${who} refused`, timeout: 15000 });
    assert(!card().querySelector("input,table") && !buttonIn(card(), C.adminCheck) && !buttonIn(card(), X.tryAgain), `${who}: nothing to press`);
    snap();
    ui.unmount(); ui = null;
  }
  // A forged call is refused by the database itself, too.
  for (const [name, args] of [["admin_ct_ask_settings_set", { p_settings: { mode: "on" } }], ["admin_ct_ask_tester_set", { p_email: "asha@example.in", p_on: true }], ["admin_ct_ask_stats", {}]]) {
    const r = await world.supabase("studentA").rpc(name, args);
    assert(r.error && /access denied/i.test(r.error.message), `${name} as a student: ${JSON.stringify(r.error)}`);
  }
  eq(await askPart(), ASK_DEFAULT, "nothing was written");
});

await step("the SQL not pasted (a world with the first file only): one calm line naming the file, no controls, no Check, no Try again", async () => {
  const bare = await createWorld({ firstFileOnly: true });
  assert(bare, "a world with the first file only");
  try {
    const client = bare.supabase("admin");
    mount("admin", "AskOnly", client);
    await ui.waitFor(() => cardText().includes("needs 20261210000000_custom_tests_ask.sql"), { label: "the one line", timeout: 15000 });
    eq(cardText(), `${C.adminTitle} needs 20261210000000_custom_tests_ask.sql`, "one line");
    eq(card().querySelectorAll("input,button,table,[role=alert]").length, 0, "no controls");
    eq(card().querySelector("code")?.textContent, "20261210000000_custom_tests_ask.sql", "the file named as code");
    eq(named(client, "admin_ct_ask_stats").map((c) => c.error?.code), ["PGRST202"], "the function is not there");
    snap();
  } finally {
    ui?.unmount(); ui = null;
    await bare.close();
  }
  // The same, however the database says it.
  for (const error of [{ code: "42883", message: "function does not exist", details: "", hint: "" }, { code: "PGRST202", message: "Could not find the function public.admin_ct_ask_stats", details: "", hint: "" }]) {
    const client = world.supabase("admin");
    client.failNext("admin_ct_ask_stats", error);
    mount("admin", "AskOnly", client);
    await ui.waitFor(() => cardText().includes("needs 20261210000000_custom_tests_ask.sql"), { label: `the line for ${error.code}`, timeout: 15000 });
    ui.unmount(); ui = null;
  }
});

await step("a read that failed says only that and offers Try again; none of the technical words; Try again reads once more", async () => {
  await resetAsk();
  for (const error of [undefined, { code: "XX000", message: "internal error: kaboom 0xDEADBEEF", details: "secret detail", hint: "" }, { code: "PGRST301", message: "JWT expired", details: "", hint: "" }]) {
    const client = world.supabase("admin");
    client.failNext("admin_ct_ask_stats", error);
    mount("admin", "AskOnly", client);
    await ui.waitFor(() => cardText().includes(X.loadFailed), { label: "the failed line", timeout: 15000 });
    eq(cardText(), `${X.loadFailed}${X.tryAgain}`, "only that, and Try again");
    assert(!/kaboom|DEADBEEF|secret|JWT|Failed to fetch|migration|\.sql/i.test(cardText()), "none of the technical words");
    eq(card().querySelectorAll("input").length, 0, "no controls");
    ui.click(buttonIn(card(), X.tryAgain));
    await loaded();
    eq(named(client, "admin_ct_ask_stats").length, 2, "read again");
    snap();
    ui.unmount(); ui = null;
  }
});

await step("a reply that is not what the card reads is a failed read, not a crash", async () => {
  for (const data of [{ ok: false }, { ok: true }, "text", []]) {
    const client = world.supabase("admin");
    const real = client.rpc.bind(client);
    client.rpc = async (name, args) => (name === "admin_ct_ask_stats" ? { data, error: null } : real(name, args));
    mount("admin", "AskOnly", client);
    await ui.waitFor(() => cardText().includes(X.loadFailed), { label: `a failed read for ${JSON.stringify(data)}`, timeout: 15000 });
    ui.unmount(); ui = null;
  }
});

await step("the banned-word scan over every state the card showed and every line of the admin deck: no \"I\", no \"please\", no exclamation mark, never \"real exam papers\"; no target or review date", async () => {
  assert(seen.length >= 20, `states were collected (${seen.length})`);
  const deck = [...Object.entries(C).filter(([k]) => k.startsWith("admin")).map(([, v]) => (typeof v === "function" ? v("20261210000000_custom_tests_ask.sql") : v)), ...Object.values(X).flatMap((v) => (typeof v === "function" ? [v("a@b.in", 3)] : typeof v === "object" ? Object.values(v) : [v]))];
  for (const text of [...seen, ...deck.map(String)]) {
    for (const [re, name] of [[/\bI\b/, 'the word "I"'], [/\bplease\b/i, '"please"'], [/!/, "an exclamation mark"], [/real exam papers/i, '"real exam papers"'], [/\btarget\b|\breview date\b/i, "a target or a review date"]]) {
      { const hit = re.exec(text); if (hit) throw new Error(`${name} in: …${text.slice(Math.max(0, hit.index - 60), hit.index + 60)}…`); }
    }
  }
  assert(/^Create custom test with AI$/.test(C.adminTitle), "the title is the ruled line");
});

await step("information only: no figure carries a button or a link that acts; the only buttons are the switch, tester, Save and Check ones", async () => {
  await resetAsk();
  mount();
  await loaded();
  const table = card().querySelector("table");
  eq(table.querySelectorAll("button,a,input,[role=button]").length, 0, "the figures are only figures");
  const names = [...card().querySelectorAll("button")].map((b) => b.textContent.trim() || b.getAttribute("aria-label"));
  assert(names.every((n) => [X.add, C.adminCheck, X.save, X.discard].includes(n) || n.startsWith("Remove ")), `buttons: ${names.join(", ")}`);
});

// ─── [8] (review) a hostile second pass ─────────────────────────────────────
//
// Cases the first pass did not try. Each one that found a defect names it:
//   own key busy     a Check with the own key at 429 said "The window's own key is refused. The
//                    shared keys are in use." — untrue: only 400/401/403/404 move the walk on
//                    (contract 4.5, call.ts); a 429 ends it there
//   Check is newer   a Check showing the own key answering still carried the morning's note
//   not allowed      the 403 line lacked the words the runbook (contract 12.3) tells the owner to find
//   backticks        a save or tester call meeting the missing SQL showed `…sql` with raw backticks
//   capitals         "state PSC", "bank exam", "railway exam" began figure rows in lower case

console.log("\n[8] (review) a hostile second pass");

await step("(review) Check: an own key that is busy (429) or answered gets no note; a refused one with a shared key does; a Check made since outranks the morning's tally", async () => {
  await resetAsk();
  const shared = GOOD().keys.slice(1);
  const run = async (own) => {
    world.functions.reset();
    world.functions.handle(T.ASK_FUNCTION, () => fnJson({ ...GOOD(), keys: [keyOf("own", own), ...shared] }));
    holdRestTimer();
    try {
      mount(); await loaded();
      const before = cardText().includes(C.adminNoteOwnKeyRefused);
      clickCheck();
      await ui.waitFor(() => dl().includes("Function version"), { label: "the result" });
      return [before, cardText().includes(C.adminNoteOwnKeyRefused)];
    } finally { releaseRestTimer(); ui.unmount(); ui = null; }
  };
  eq(await run({ present: true, answered: false, status: 429 }), [false, false], "own key 429: busy, not refused, the shared keys are not in use");
  eq(await run({ present: true, answered: false, status: null }), [false, false], "own key silent with no status: no note");
  eq(await run({ present: true, answered: false, status: 401 }), [false, true], "own key 401: refused");
  // The morning's tally says refused; the admin fixed the key; a Check now says it answers.
  await world.sql("insert into public.ct_ask_tally (day, key, n) values (public.custom_test__day(), 'own_key_unusable', 3)");
  eq(await run({ present: true, answered: true, status: 200, model_version: "m-1" }), [true, false], "the note from today's tally, gone once a Check shows the own key answering");
  eq(await run({ present: false }), [true, false], "a Check with the own key removed: no note (nothing is refused)");
});

await step("(review) the 403 Check line carries the runbook's words \"not allowed\"", async () => {
  world.functions.reset();
  world.functions.handle(T.ASK_FUNCTION, () => fnJson({ ok: false, code: "off" }, 403));
  holdRestTimer();
  try {
    mount(); await loaded();
    clickCheck();
    await ui.waitFor(() => /not allowed/i.test(cardText()), { label: "not allowed" });
    assert(cardText().includes(X.checkNotAdmin), "the whole line");
    snap();
  } finally { releaseRestTimer(); }
});

await step("(review) the SQL taken away after the card loaded: Save and Add name the file as code, never with raw backticks", async () => {
  await resetAsk();
  const missing = { code: "PGRST202", message: "Could not find the function public.admin_ct_ask_settings_set", details: "", hint: "" };
  const client = world.supabase("admin");
  mount("admin", "AskOnly", client);
  await loaded();
  client.failNext("admin_ct_ask_settings_set", missing);
  ui.click(radio("on"));
  await ui.waitFor(() => !save().disabled, { label: "Save on" });
  ui.click(save());
  await ui.waitFor(() => cardText().includes("needs 20261210000000_custom_tests_ask.sql"), { label: "the save line" });
  assert(!cardText().includes("`"), `no raw backtick: ${cardText().slice(0, 400)}`);
  assert([...card().querySelectorAll("code")].some((c) => c.textContent === "20261210000000_custom_tests_ask.sql"), "the file as code");
  eq(await askPart(), ASK_DEFAULT, "nothing written");
  client.failNext("admin_ct_ask_tester_set", { ...missing, message: "Could not find the function public.admin_ct_ask_tester_set" });
  ui.type(testerInput(), "asha@example.in");
  ui.click(buttonIn(card(), X.add));
  await ui.waitFor(() => named(client, "admin_ct_ask_tester_set").length === 1 && !buttonIn(card(), X.add).disabled, { label: "the tester call answered" });
  assert(!cardText().includes("`"), "no raw backtick under the testers either");
  eq((await world.sql("select count(*)::int as n from public.ct_ask_testers"))[0].n, 0, "nobody added");
  snap();
});

await step("(review) admin rights lost mid-visit: Save shows the database's sentence, keeps the choice, writes nothing", async () => {
  await resetAsk();
  const client = world.supabase("admin");
  mount("admin", "AskOnly", client);
  await loaded();
  client.failNext("admin_ct_ask_settings_set", { code: "P0001", message: "Access Denied: Admin privileges required.", details: "", hint: "" });
  ui.click(radio("testers"));
  ui.click(save());
  await ui.waitFor(() => cardText().includes("Access Denied: Admin privileges required."), { label: "the database's sentence" });
  eq(radio("testers").checked, true, "the choice kept");
  eq(await askPart(), ASK_DEFAULT, "nothing written");
});

await step("(review) a slow read: placeholders only (no controls, no failure line, no figures); Try again while a slow read runs is one read, not two", async () => {
  await resetAsk();
  const client = world.supabase("admin");
  const held = client.hold("admin_ct_ask_stats");
  mount("admin", "AskOnly", client);
  await ui.waitFor(() => card()?.getAttribute("aria-busy") === "true", { label: "the placeholders", timeout: 15000 });
  await ui.sleep(150);
  eq(card().querySelectorAll("input,button,table").length, 0, "nothing to press while it reads");
  assert(!cardText().includes(X.loadFailed), "a slow read is not a failed one");
  held.release();
  await loaded();
  ui.unmount(); ui = null;
  // A failed read, then Try again pressed twice while the second read is slow.
  const client2 = world.supabase("admin");
  client2.failNext("admin_ct_ask_stats");
  mount("admin", "AskOnly", client2);
  await ui.waitFor(() => buttonIn(card(), X.tryAgain), { label: "Try again", timeout: 15000 });
  const held2 = client2.hold("admin_ct_ask_stats");
  ui.click(buttonIn(card(), X.tryAgain));
  await ui.waitFor(() => buttonIn(card(), X.tryAgain).disabled, { label: "Try again off while it reads" });
  ui.click(buttonIn(card(), X.tryAgain));
  held2.release();
  await loaded();
  eq(named(client2, "admin_ct_ask_stats").length, 2, "the first read and one more");
});

await step("(review) Save pressed twice while the first is on its way: one call; Discard puts back the row's values and sends nothing", async () => {
  await resetAsk();
  const client = world.supabase("admin");
  mount("admin", "AskOnly", client);
  await loaded();
  ui.type(limit("per_day"), "4999");
  await ui.waitFor(() => !save().disabled, { label: "Save on" });
  const held = client.hold("admin_ct_ask_settings_set");
  ui.click(save());
  ui.click(save());
  ui.press("Enter", limit("per_day"));
  await ui.waitFor(() => save().textContent.trim() === X.saving, { label: "Saving…" });
  assert(limit("per_day").disabled && radio("on").disabled, "the controls wait while it saves");
  held.release();
  await ui.waitFor(async () => (await askPart()).per_day === 4999 && save().textContent.trim() === "Save", { label: "saved" });
  eq(named(client, "admin_ct_ask_settings_set").length, 1, "one call for three presses");
  // Discard.
  ui.click(radio("on"));
  ui.type(limit("per_student"), "abc");
  await ui.waitFor(() => !!buttonIn(card(), X.discard), { label: "Discard shows" });
  ui.click(buttonIn(card(), X.discard));
  await ui.waitFor(() => radio("off").checked && limit("per_student").value === "20" && limit("per_day").value === "4999" && save().disabled, { label: "the row's values back" });
  assert(!buttonIn(card(), X.discard), "Discard goes with nothing to discard");
  eq(named(client, "admin_ct_ask_settings_set").length, 1, "Discard sent nothing");
});

await step("(review) e-mails: a pasted address with a tab and a line break is trimmed; a tester whose account stopped being a student can still be removed; a trailing dot is no account", async () => {
  await resetAsk();
  const client = world.supabase("admin");
  mount("admin", "AskOnly", client);
  await loaded();
  ui.type(testerInput(), "\tasha@example.in\n");
  ui.click(buttonIn(card(), X.add));
  await ui.waitFor(() => !!buttonIn(card(), X.removeLabel("asha@example.in")), { label: "added" });
  eq(named(client, "admin_ct_ask_tester_set")[0].args.p_email, "asha@example.in", "sent trimmed");
  ui.type(testerInput(), "bilal@example.in.");
  ui.click(buttonIn(card(), X.add));
  await ui.waitFor(() => cardText().includes(X.testerNotFound), { label: "a trailing dot is no account" });
  ui.unmount(); ui = null;
  // Asha's account becomes a creator's: adding is refused, removing is not.
  await world.sql("update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || '{\"user_type\":\"creator\"}'::jsonb where lower(email) = 'asha@example.in'");
  try {
    mount("admin", "AskOnly", client);
    await loaded();
    ui.click(buttonIn(card(), X.removeLabel("asha@example.in")));
    await ui.waitFor(() => cardText().includes(X.noTesters), { label: "removed" });
    eq((await world.sql("select count(*)::int as n from public.ct_ask_testers"))[0].n, 0, "the row is gone");
  } finally {
    await world.sql("update auth.users set raw_user_meta_data = raw_user_meta_data || '{\"user_type\":\"student\"}'::jsonb where lower(email) = 'asha@example.in'");
  }
});

await step("(review) the site's limit is true to the SQL: a limit of 0 reads as reached today; a refusal on each of the seven days reads \"7 days\"", async () => {
  await resetAsk();
  await world.setAsk({ per_day: 0 });
  mount(); await loaded();
  eq(figureRow("site_limit_reached").slice(1), ["Yes", "1 day"], "limit 0: nothing can pass today");
  ui.unmount(); ui = null;
  await world.setAsk({ per_day: 500 });
  for (let k = 0; k <= 7; k++) await world.sql("insert into public.ct_ask_tally (day, key, n) values ((public.custom_test__day() - $1::int), 'refused:site_limit', 1)", [k]);
  mount(); await loaded();
  eq(figureRow("site_limit_reached").slice(1), ["Yes", "7 days"], "today and the six before it; the eighth day back is outside");
  eq(figureRow("stopped").slice(1), ["1", "7"], "stopped: one a day, the eighth day back not counted");
  snap();
});

await resetAsk();
await world.close();
console.log(`\n  ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
