/**
 * exam-languages-db.test.mjs — admin_set_exam_languages, EXECUTED.
 *
 * 20261224000000_exam_languages.sql is pasted by hand, so this runs the real
 * file in PGlite (helpers/pgliteHarness.mjs) on top of the migration that
 * creates app_settings, twice over (the file says it is safe to re-run).
 *
 *   [1] the paste    applies twice, announces itself, leaves no row behind
 *   [2] who          the admin may; a signed-in creator, a signed-out visitor
 *                    and a caller with no e-mail claim may not — and none of
 *                    them can write the row directly either
 *   [3] what         exactly what the client sends is stored and returned;
 *                    every refusal the function makes, in its own words;
 *                    nothing but the known keys ever reaches the public row
 *   [4] the client   what src/lib/examLanguages.js builds for a real "add,
 *                    add, remove, add back" is accepted and reads back the same
 *
 * Prints SKIP and exits 0 without PGlite:  npm i --no-save @electric-sql/pglite
 * Run: node src/__tests__/exam-languages-db.test.mjs
 */

import { resolve } from "path";
import { pathToFileURL } from "url";
import { ROOT, createHarness } from "./helpers/pgliteHarness.mjs";

const APP_SETTINGS = "20260918000000_app_settings_paper_year_max.sql";
const EXAM_LANGUAGES = "20261224000000_exam_languages.sql";

const L = await import(pathToFileURL(resolve(ROOT, "src/lib/examLanguages.js")).href);

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}\n     → ${e?.message ?? e}`);
    failed++;
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m || "assertion failed");
};
const stable = (v) =>
  JSON.stringify(v, (_k, val) =>
    val && typeof val === "object" && !Array.isArray(val)
      ? Object.fromEntries(Object.keys(val).sort().map((k) => [k, val[k]]))
      : val,
  );
const eq = (a, b, m) => {
  if (stable(a) !== stable(b)) throw new Error(`${m || "mismatch"}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
};
/** Resolves to the error message a call fails with; throws if it succeeds. */
const refusal = async (fn) => {
  try {
    await fn();
  } catch (e) {
    return String(e?.message ?? e);
  }
  throw new Error("the call was allowed");
};

const h = await createHarness({ migrations: [APP_SETTINGS, EXAM_LANGUAGES], times: 2 });

const row = () => h.one("select value, updated_by from public.app_settings where key = 'exam_languages'");
// The harness serialises a jsonb argument itself, as supabase-js does.
const set = (languages) => h.rpc("admin_set_exam_languages", { p_languages: languages });
const MAI = { code: "mai", label: "Maithili", nativeLabel: "मैथिली", typing: "hi", dir: "ltr" };

// ─── [1] the paste ───────────────────────────────────────────────────────────

console.log("\n[1] the paste");

await test("the file applies twice and says what it did", async () => {
  const said = h.notices.filter((n) => /Exam languages live/.test(String(n)));
  eq(said.length, 2, "its closing self-check passed on both runs");
});

await test("it seeds nothing: no row means nothing added", async () => {
  eq(await row(), undefined);
});

// ─── [2] who ─────────────────────────────────────────────────────────────────

console.log("\n[2] who may call it");

// No `grant`: that flag sets a question-topics column this test does not load.
const creator = await h.createUser({ email: "creator@example.in" });

await test("a signed-out visitor is refused before the function runs", async () => {
  const msg = await refusal(() => h.asAnon(() => set([MAI])));
  assert(/permission denied/i.test(msg), msg);
  eq(await row(), undefined, "nothing written");
});

await test("a signed-in creator is refused by the gate", async () => {
  const msg = await refusal(() => h.asUser(creator, "creator@example.in", () => set([MAI])));
  assert(/Access Denied/.test(msg), msg);
  eq(await row(), undefined, "nothing written");
});

await test("a signed-in caller with no e-mail claim is refused (NULL NOT IN would have let them through)", async () => {
  const msg = await refusal(() => h.asUser(creator, null, () => set([MAI])));
  assert(/Access Denied/.test(msg), msg);
});

await test("a look-alike address is refused", async () => {
  for (const email of ["Admin@mocksetu.in ", "admin@mocksetu.in.evil.example", "abarnwal3008@mocksetu.in"]) {
    const msg = await refusal(() => h.asUser(creator, email, () => set([MAI])));
    assert(/Access Denied/.test(msg), `${email}: ${msg}`);
  }
  eq(await row(), undefined, "nothing written");
});

await test("nobody can write the row past the function", async () => {
  const insert = "insert into public.app_settings (key, value) values ('exam_languages', '{\"languages\":[]}'::jsonb)";
  for (const [who, run] of [
    ["signed out", (fn) => h.asAnon(fn)],
    ["a creator", (fn) => h.asUser(creator, "creator@example.in", fn)],
    ["the admin, directly", (fn) => h.asAdmin(fn)],
  ]) {
    const msg = await refusal(() => run(() => h.exec(insert)));
    assert(/permission denied|row-level security/i.test(msg), `${who}: ${msg}`);
  }
  eq(await row(), undefined);
});

// ─── [3] what ────────────────────────────────────────────────────────────────

console.log("\n[3] what it stores");

await test("the admin's list is stored, returned, and signed with who set it", async () => {
  const returned = await h.asAdmin(() => set([MAI, { code: "fr", label: "French", nativeLabel: "", typing: null, dir: "ltr" }]));
  const want = { languages: [MAI, { code: "fr", label: "French", nativeLabel: "", typing: null, dir: "ltr" }] };
  eq(returned, want, "what it returns");
  const stored = await row();
  eq(stored.value, want, "what the row holds");
  assert(stored.updated_by, "updated_by is the admin");
});

await test("everyone can read the row — signed out too — because every picker needs it", async () => {
  const seen = await h.asAnon(() => h.value("select value from public.app_settings where key = 'exam_languages'"));
  eq(seen.languages.map((l) => l.code), ["mai", "fr"]);
});

await test("values are tidied; a key it does not know never reaches the public row", async () => {
  const returned = await h.asAdmin(() =>
    set([
      { code: "  MAI ", label: "  Maithili   Language ", nativeLabel: " मैथिली ", typing: "hi", dir: "ltr", note: "<script>alert(1)</script>", flag: "x" },
      { code: "sd", label: "Sindhi", typing: "ur", dir: "rtl", off: true },
      { code: "x-tulu", label: "Tulu" },
    ]),
  );
  eq(returned.languages, [
    { code: "mai", label: "Maithili Language", nativeLabel: "मैथिली", typing: "hi", dir: "ltr" },
    { code: "sd", label: "Sindhi", nativeLabel: "", typing: "ur", dir: "rtl", off: true },
    // No direction sent, none invented: see the next test.
    { code: "x-tulu", label: "Tulu", nativeLabel: "", typing: null, dir: null },
  ]);
  const text = JSON.stringify((await row()).value);
  assert(!/script|note|flag/.test(text), "only the known keys were kept");
});

await test("a direction that was not sent is left for the client to take from the typing engine", async () => {
  const returned = await h.asAdmin(() =>
    set([
      { code: "x-bal", label: "Balochi", typing: "ur" },
      { code: "x-kod", label: "Kodava", typing: "kn" },
      { code: "x-none", label: "Plain" },
      { code: "x-said", label: "Said", typing: "ur", dir: "ltr" },
    ]),
  );
  eq(returned.languages.map((l) => l.dir), [null, null, null, "ltr"], "stored as sent, never guessed");
  // Both sides now agree: the function used to store "ltr" where the client
  // would have read "typed like Urdu" as right to left.
  eq(L.normalizeAddedLanguages(returned).map((l) => l.dir), ["rtl", "ltr", "ltr", "ltr"]);
  eq(L.normalizeAddedLanguages((await row()).value).map((l) => l.dir), ["rtl", "ltr", "ltr", "ltr"], "and from the stored row");
});

await test("a name is forty characters by the function's count and the client's alike", async () => {
  // Two UTF-16 units a letter: eighty to String.length, forty to char_length.
  const forty = "𑄌".repeat(40);
  const ok = await h.asAdmin(() => set([{ code: "x-ccp", label: forty, nativeLabel: forty }]));
  eq(ok.languages[0].label, forty);
  eq(L.resolveLanguageName(forty, []).status, "new", "the client lets the same name through");
  const msg = await refusal(() => h.asAdmin(() => set([{ code: "x-ccp", label: forty + "𑄌" }])));
  assert(/40 characters/.test(msg), msg);
  eq(L.resolveLanguageName(forty + "𑄌", []).status, "invalid", "and stops the same name the function stops");
});

await test("an empty list is allowed: that is how the last added language is removed for good", async () => {
  eq(await h.asAdmin(() => set([])), { languages: [] });
  eq((await row()).value, { languages: [] });
});

await test("each refusal, in the function's own words, and none of them changes the row", async () => {
  await h.asAdmin(() => set([MAI]));
  const cases = [
    [null, /A list of languages is required/],
    [{ languages: [] }, /A list of languages is required/],
    ["text", /A list of languages is required/],
    [["mai"], /must be an object/],
    [[{ code: "hi", label: "Hindi again" }], /already built in/],
    [[{ code: "TA", label: "Tamil again" }], /already built in/],
    [[{ code: "a", label: "Too short" }], /not valid/],
    [[{ code: "1x", label: "Starts with a digit" }], /not valid/],
    [[{ code: "x_under", label: "Underscore" }], /not valid/],
    [[{ code: "x-" + "a".repeat(15), label: "Too long a code" }], /not valid/],
    [[{ label: "No code" }], /not valid/],
    [[{ code: "fr", label: "French" }, { code: "FR", label: "French again" }], /listed twice/],
    [[{ code: "fr", label: "   " }], /needs a name/],
    [[{ code: "fr" }], /needs a name/],
    [[{ code: "fr", label: "a".repeat(41) }], /40 characters/],
    [[{ code: "fr", label: "French", nativeLabel: "é".repeat(41) }], /40 characters/],
    [[{ code: "fr", label: "French", typing: "hindi" }], /Typing help/],
    [[{ code: "fr", label: "French", typing: "h1" }], /Typing help/],
    [[{ code: "fr", label: "French", dir: "up" }], /Direction must be/],
    [Array.from({ length: 61 }, (_, i) => ({ code: `x-l${i}`, label: `L${i}` })), /At most 60/],
  ];
  for (const [value, want] of cases) {
    const msg = await refusal(() => h.asAdmin(() => set(value)));
    assert(want.test(msg), `${JSON.stringify(value)?.slice(0, 70)}: said "${msg}"`);
  }
  eq((await row()).value, { languages: [MAI] }, "the row is as it was");
});

await test("the client's limits are the function's", async () => {
  // Sixty is accepted; the sixty-first was refused above.
  const sixty = Array.from({ length: L.EXAM_LANGUAGES_MAX_ADDED }, (_, i) => ({ code: `x-l${i}`, label: `L${i}` }));
  eq((await h.asAdmin(() => set(sixty))).languages.length, 60);
  // A name and a code at the client's own limits.
  const edge = [{ code: "x" + "a".repeat(15), label: "N".repeat(L.EXAM_LANGUAGE_NAME_MAX), nativeLabel: "न".repeat(L.EXAM_LANGUAGE_NAME_MAX) }];
  assert(L.EXAM_LANGUAGE_CODE_RE.test(edge[0].code), "the longest code the client allows");
  eq((await h.asAdmin(() => set(edge))).languages[0].code, edge[0].code);
});

// ─── [4] the client's own lists ──────────────────────────────────────────────

console.log("\n[4] what the admin card sends");

await test("add, add, remove, add back — each list the client builds is accepted and reads back the same", async () => {
  let stored = [];
  const step = async (next) => {
    const returned = await h.asAdmin(() => set(next));
    eq(returned.languages, next, "stored as sent");
    // …and the client reads exactly that back (its own cleaning changes nothing).
    eq(L.normalizeAddedLanguages(returned).map(({ flag, ...rest }) => rest), next, "read back as stored");
    stored = next;
  };
  await step(L.withLanguageAdded(stored, L.resolveLanguageName("Manipuri", stored).language));
  await step(L.withLanguageAdded(stored, L.resolveLanguageName("Kodava", stored).language, "kn"));
  await step(L.withLanguageAdded(stored, L.resolveLanguageName("Sindhi", stored).language));
  await step(L.withLanguageAdded(stored, L.resolveLanguageName("ᱥᱟᱱᱛᱟᱲᱤ ᱵᱷᱟᱥᱟ", stored).language));
  await step(L.withLanguageRemoved(stored, "mni"));
  eq(stored[0].off, true);
  await step(L.withLanguageAdded(stored, L.resolveLanguageName("manipuri", stored).language));
  eq(stored.map((l) => [l.code, l.typing, l.dir, !!l.off]).slice(0, 3), [
    ["mni", "bn", "ltr", false],
    ["x-kodava", "kn", "ltr", false],
    ["sd", "ur", "rtl", false],
  ]);
});

await test("every language in the admin catalogue is one the function accepts", async () => {
  let stored = [];
  for (const known of L.KNOWN_EXAM_LANGUAGES) {
    const r = L.resolveLanguageName(known.label, stored);
    assert(r.status === "known", `${known.label}: ${r.status}`);
    stored = L.withLanguageAdded(stored, r.language);
  }
  assert(stored.length <= L.EXAM_LANGUAGES_MAX_ADDED, "the whole catalogue fits under the cap");
  eq((await h.asAdmin(() => set(stored))).languages, stored);
});

await h.close();

console.log(`\n${failed === 0 ? "✅" : "❌"} ${passed} passed, ${failed} failed\n`);
process.exit(failed === 0 ? 0 : 1);
