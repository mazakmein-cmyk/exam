/**
 * exam-languages.test.mjs — the site's one language list, the typing help
 * that hangs off it, and the admin's "add a language by name".
 *
 *   [1] the list     sixteen built in, English and Hindi first, every code
 *                    storable, only Urdu right to left, each with a typing
 *                    engine that exists; the SQL's built-in codes are the
 *                    bundle's; the admin catalogue never shadows a built-in
 *   [2] form text    which language a create dialog's text is stored under
 *   [3] added        the row's value cleaned (junk, shadows, duplicates, the
 *                    cap), the store and its subscribers, a removed language
 *                    still named but no longer offered
 *   [4] by name      what the admin card does with a typed name: built in,
 *                    recognised, new (x- code), already added, removed, junk
 *   [5] offline      the letter-by-letter fallback: Hindi exactly as it was
 *                    before other languages existed (pinned outputs), every
 *                    other script made only of its own letters, never an
 *                    unassigned code point, nothing for a script with no table
 *   [6] the engine   getTransliterationSuggestions with the network scripted:
 *                    each language asks for its own engine, a language without
 *                    typing help asks for nothing, the Hindi dictionary answers
 *                    Hindi only, a failed request falls back in the right script
 *   [7] wiring       no screen keeps its own language list; the pickers load
 *                    the added languages only while open; the admin card goes
 *                    through examLanguageSettings; the AI import's languages
 *                    are the function's
 *
 * Run: node src/__tests__/exam-languages.test.mjs
 * [6] needs esbuild (a dev dependency); without it that part says so and is skipped.
 */

import { readFileSync, readdirSync, statSync } from "fs";
import { createRequire } from "module";
import { dirname, resolve, relative } from "path";
import { fileURLToPath, pathToFileURL } from "url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (path) => readFileSync(resolve(ROOT, path), "utf8").replace(/\r\n/g, "\n");
const load = (path) => import(pathToFileURL(resolve(ROOT, path)).href);

const L = await load("src/lib/examLanguages.js");
const O = await load("src/lib/offlineTyping.js");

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
/** JSON with object keys in one order, so two objects that hold the same things compare equal. */
const stable = (v) =>
  JSON.stringify(v, (_k, val) =>
    val && typeof val === "object" && !Array.isArray(val)
      ? Object.fromEntries(Object.keys(val).sort().map((k) => [k, val[k]]))
      : val,
  );
const eq = (a, b, m) => {
  if (stable(a) !== stable(b)) {
    throw new Error(`${m || "mismatch"}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
  }
};

const SQL_FILE = "supabase/migrations/20261224000000_exam_languages.sql";

// ─── [1] the list ────────────────────────────────────────────────────────────

console.log("\n[1] the list");

await test("sixteen languages are built in: English and Hindi first, then fourteen more", () => {
  const codes = L.BUILT_IN_EXAM_LANGUAGES.map((l) => l.code);
  eq(codes.slice(0, 2), ["en", "hi"], "the two the site always had stay first");
  eq(codes.length, 16, "sixteen in all");
  eq(new Set(codes).size, codes.length, "no code twice");
  for (const wanted of ["as", "bn", "gu", "kn", "kok", "ml", "mr", "ne", "or", "pa", "sa", "ta", "te", "ur"]) {
    assert(codes.includes(wanted), `${wanted} is built in`);
  }
  eq(L.BUILT_IN_EXAM_LANGUAGE_CODES, codes, "the exported codes are the list's");
});

await test("every built-in language has an English name, its own-script name and a storable code", () => {
  // The shape custom tests accept for a language (20261204000000) — a code that
  // failed it could be picked for an exam and then refused by a custom test.
  const customTestsShape = /^[A-Za-z][A-Za-z0-9_-]{0,15}$/;
  for (const l of L.BUILT_IN_EXAM_LANGUAGES) {
    assert(l.label && /^[A-Z][A-Za-z ]+$/.test(l.label), `${l.code}: an English name`);
    assert(l.nativeLabel && l.nativeLabel.trim() === l.nativeLabel, `${l.code}: a name in its own script`);
    assert(L.EXAM_LANGUAGE_CODE_RE.test(l.code) && customTestsShape.test(l.code), `${l.code}: a storable code`);
    assert(l.builtIn === true, `${l.code}: marked built in`);
    assert(l.flag, `${l.code}: something to show in the picker`);
  }
  const labels = L.BUILT_IN_EXAM_LANGUAGES.map((l) => l.label);
  eq(new Set(labels).size, labels.length, "no name twice");
});

await test("each language's own-script name is written in that script", () => {
  const script = { hi: "Devanagari", mr: "Devanagari", ne: "Devanagari", sa: "Devanagari", kok: "Devanagari", bn: "Bengali", as: "Bengali", gu: "Gujarati", pa: "Gurmukhi", or: "Oriya", ta: "Tamil", te: "Telugu", kn: "Kannada", ml: "Malayalam", ur: "Arabic" };
  for (const l of L.BUILT_IN_EXAM_LANGUAGES) {
    if (l.code === "en") continue;
    assert(script[l.code], `${l.code}: this test knows its script`);
    const re = new RegExp(`^[\\p{Script=${script[l.code]}}\\p{M}\\s]+$`, "u");
    assert(re.test(l.nativeLabel), `${l.code}: "${l.nativeLabel}" is not all ${script[l.code]}`);
  }
});

await test("only Urdu is right to left, and a left-to-right language adds no dir attribute at all", () => {
  eq(L.BUILT_IN_EXAM_LANGUAGES.filter((l) => l.dir === "rtl").map((l) => l.code), ["ur"]);
  eq(L.examLanguageDirAttr("ur"), "rtl");
  for (const code of ["en", "hi", "ta", "bn", "zz", "", null, undefined]) {
    eq(L.examLanguageDirAttr(code), undefined, `${code}: nothing to add`);
  }
  eq(L.examLanguageDir("ur"), "rtl");
  eq(L.examLanguageDir("zz"), "ltr", "an unknown code reads left to right");
});

await test("every language but English has typing help, through an engine that exists and writes its direction", () => {
  eq(L.typingEngineFor("en"), null, "English is typed as it is");
  eq(L.hasTypingHelp("en"), false);
  for (const l of L.BUILT_IN_EXAM_LANGUAGES) {
    if (l.code === "en") continue;
    const engine = L.typingEngineFor(l.code);
    assert(engine, `${l.code}: an engine`);
    assert(/^[a-z]{2,3}-t-i0-und$/.test(engine.itc), `${l.code}: an input-tools code`);
    eq(engine.dir, l.dir, `${l.code}: the engine writes the language's direction`);
    assert(L.hasTypingHelp(l.code), `${l.code}: hasTypingHelp`);
  }
  eq(L.typingEngineFor("kok").code, "mr", "Konkani is typed through Marathi's engine");
  eq(L.typingEngineFor("hi").itc, "hi-t-i0-und", "Hindi asks for exactly what it always did");
  for (const code of ["zz", "", null, undefined, "HI"]) eq(L.typingEngineFor(code), null, `${code}: no engine`);
});

await test("names: a known code by its name, an unknown one in capitals as every screen did before", () => {
  eq(L.examLanguageLabel("en"), "English");
  eq(L.examLanguageLabel("hi"), "Hindi");
  eq(L.examLanguageLabel("ta"), "Tamil");
  eq(L.examLanguageLabel("zz"), "ZZ");
  eq(L.examLanguageNativeLabel("hi"), "हिंदी", "Hindi's own-script name is spelled as it always was here");
  eq(L.examLanguage("zz"), undefined);
  assert(L.isBuiltInExamLanguage("ur") && !L.isBuiltInExamLanguage("mni"));
});

await test("the SQL refuses exactly the bundle's built-in codes", () => {
  const sql = read(SQL_FILE);
  const block = sql.match(/v_built_in constant text\[\] := ARRAY\[([\s\S]*?)\];/);
  assert(block, "the v_built_in array");
  const inSql = [...block[1].matchAll(/'([a-z-]+)'/g)].map((m) => m[1]);
  eq([...inSql].sort(), [...L.BUILT_IN_EXAM_LANGUAGE_CODES].sort(), "one list, kept in step by this test");
});

await test("the admin catalogue: no code twice, none shadows a built-in, every typing engine real", () => {
  const codes = L.KNOWN_EXAM_LANGUAGES.map((l) => l.code);
  eq(new Set(codes).size, codes.length, "no code twice");
  for (const l of L.KNOWN_EXAM_LANGUAGES) {
    assert(!L.BUILT_IN_EXAM_LANGUAGE_CODES.includes(l.code), `${l.code} is already built in`);
    assert(L.EXAM_LANGUAGE_CODE_RE.test(l.code), `${l.code}: a storable code`);
    assert(l.label && l.label.length <= L.EXAM_LANGUAGE_NAME_MAX, `${l.code}: a name that fits`);
    assert((l.nativeLabel ?? "").length <= L.EXAM_LANGUAGE_NAME_MAX, `${l.code}: an own-script name that fits`);
    if (l.typing !== null) {
      const engine = L.TYPING_ENGINES[l.typing];
      assert(engine, `${l.code}: typing "${l.typing}" is not an engine`);
      eq(engine.dir, l.dir, `${l.code}: typed in its own direction`);
    }
    // The SQL's shape for the stored typing value.
    assert(l.typing === null || /^[a-z]{2,3}$/.test(l.typing), `${l.code}: a typing value the SQL accepts`);
  }
});

// ─── [2] form text ───────────────────────────────────────────────────────────

console.log("\n[2] which language a create dialog's text belongs to");

await test("English when English is ticked or nothing is; otherwise the primary language", () => {
  eq(L.formTextLanguage(["en", "hi"], "hi"), "en", "English + Hindi stays as it always was");
  eq(L.formTextLanguage(["en"], "en"), "en");
  eq(L.formTextLanguage(["hi"], "hi"), "hi", "Hindi only stays as it always was");
  eq(L.formTextLanguage([], "en"), "en");
  eq(L.formTextLanguage(["ta"], "ta"), "ta", "a Tamil-only exam's text is Tamil, not English");
  eq(L.formTextLanguage(["ta", "te"], "te"), "te");
  eq(L.formTextLanguage(["ta", "te"], "hi"), "ta", "a primary that is not ticked falls to the first ticked");
  eq(L.formTextLanguage(null, null), "en");
});

// ─── [3] added languages ─────────────────────────────────────────────────────

console.log("\n[3] the languages an admin added");

await test("the stored value is cleaned: junk, built-in shadows and duplicates dropped, direction from the engine", () => {
  const out = L.normalizeAddedLanguages({
    languages: [
      { code: "mai", label: "  Maithili  ", nativeLabel: "मैथिली", typing: "hi" },
      { code: "hi", label: "Not Hindi" },
      { code: "MAI", label: "Again" },
      { code: "sd", label: "Sindhi", typing: "ur" },
      { code: "x-tulu", label: "Tulu", typing: "nope", dir: "rtl", extra: "<script>" },
      { code: "1bad", label: "Bad" },
      { code: "ok", label: "" },
      null,
      "text",
      { code: "fr", label: "French", off: true },
    ],
  });
  eq(out.map((l) => l.code), ["mai", "sd", "x-tulu", "fr"]);
  eq(out[0], { code: "mai", label: "Maithili", nativeLabel: "मैथिली", flag: "🌐", dir: "ltr", typing: "hi" });
  eq(out[1].dir, "rtl", "typed like Urdu, so right to left");
  eq(out[2].typing, null, "an engine this build does not know is no typing help");
  eq(out[2].dir, "rtl", "a stored direction is kept");
  assert(!("extra" in out[2]), "nothing but the known keys survives");
  eq(out[3].off, true);
  eq(L.normalizeAddedLanguages(null), []);
  eq(L.normalizeAddedLanguages("junk"), []);
  eq(L.normalizeAddedLanguages([{ code: "fr", label: "French" }]).length, 1, "a bare array is read too");
  const many = Array.from({ length: 90 }, (_, i) => ({ code: `x-l${i}`, label: `L${i}` }));
  eq(L.normalizeAddedLanguages(many).length, L.EXAM_LANGUAGES_MAX_ADDED, "capped");
});

await test("an added language is offered and named; a removed one is named but not offered; subscribers hear both", () => {
  L.__resetExamLanguages();
  let calls = 0;
  const off = L.subscribeExamLanguages(() => calls++);
  const before = L.examLanguagesVersion();
  L.setAddedExamLanguages({ languages: [{ code: "mai", label: "Maithili", nativeLabel: "मैथिली", typing: "hi" }, { code: "fr", label: "French", off: true }] });
  assert(L.examLanguagesVersion() !== before && calls === 1, "the store told its subscriber once");
  const list = L.examLanguageList().map((l) => l.code);
  eq(list.slice(0, 16), L.BUILT_IN_EXAM_LANGUAGE_CODES, "built in first, in their order");
  eq(list.slice(16), ["mai"], "the added one after; the removed one not offered");
  eq(L.examLanguageLabel("mai"), "Maithili");
  eq(L.examLanguageLabel("fr"), "French", "an exam already in a removed language keeps its name");
  eq(L.typingEngineFor("mai").code, "hi", "and it is typed like Hindi");
  assert(L.isKnownExamLanguage("mai") && !L.isBuiltInExamLanguage("mai"));
  // A screen showing an exam written in the removed language still finds it by code;
  // a picker (no exam) and an exam that does not use it do not get it.
  eq(L.examLanguagesFor(["en", "fr"]).map((l) => l.code).slice(16), ["mai", "fr"]);
  eq(L.examLanguagesFor(["en", "hi"]).map((l) => l.code).slice(16), ["mai"]);
  eq(L.examLanguagesFor(null).map((l) => l.code).slice(16), ["mai"]);
  eq(L.examLanguagesFor([]).length, 17);
  off();
  L.__resetExamLanguages();
  eq(calls, 1, "an unsubscribed screen hears nothing more");
  eq(L.examLanguageList().length, 16);
  eq(L.examLanguageLabel("mai"), "MAI");
});

await test("an added entry can never rename or switch off a built-in language", () => {
  L.setAddedExamLanguages([{ code: "hi", label: "Hacked", typing: null, off: true }, { code: "ta", label: "Nope" }]);
  eq(L.examLanguageLabel("hi"), "Hindi");
  eq(L.examLanguageLabel("ta"), "Tamil");
  assert(L.hasTypingHelp("hi"));
  eq(L.examLanguageList().length, 16);
  L.__resetExamLanguages();
});

// ─── [4] adding by name ──────────────────────────────────────────────────────

console.log("\n[4] the admin types a name");

await test("nothing typed, and things that are not a name", () => {
  eq(L.resolveLanguageName("", []).status, "empty");
  eq(L.resolveLanguageName("   ", []).status, "empty");
  eq(L.resolveLanguageName("123", []).status, "invalid");
  eq(L.resolveLanguageName("!!!", []).status, "invalid");
  eq(L.resolveLanguageName("a".repeat(41), []).status, "invalid");
  assert(L.resolveLanguageName("a".repeat(41), []).message.includes("40"), "says the limit");
});

await test("a built-in language is recognised however it is typed", () => {
  for (const typed of ["Tamil", "tamil", "  TAMIL ", "தமிழ்", "Tamil language", "ta"]) {
    const r = L.resolveLanguageName(typed, []);
    eq([r.status, r.language?.code], ["built-in", "ta"], typed);
  }
  eq(L.resolveLanguageName("Oriya", []).language?.code, "or", "the older name of Odia");
  eq(L.resolveLanguageName("Bangla", []).language?.code, "bn");
});

await test("a language the site recognises fills in its code, own-script name and typing", () => {
  const mni = L.resolveLanguageName("manipuri", []);
  eq([mni.status, mni.language.code, mni.language.typing, mni.language.dir], ["known", "mni", "bn", "ltr"]);
  assert(mni.language.nativeLabel, "its own-script name");
  assert(!("aliases" in mni.language), "the catalogue's other names are not stored");
  const sd = L.resolveLanguageName("Sindhi", []);
  eq([sd.status, sd.language.code, sd.language.typing, sd.language.dir], ["known", "sd", "ur", "rtl"]);
  const fr = L.resolveLanguageName("French", []);
  eq([fr.status, fr.language.code, fr.language.typing], ["known", "fr", null]);
});

await test("a name nobody has catalogued is added as typed, under a private x- code", () => {
  const r = L.resolveLanguageName("klingon", []);
  eq(r.status, "new");
  eq(r.language, { code: "x-klingon", label: "Klingon", nativeLabel: "", flag: "🌐", dir: "ltr", typing: null });
  assert(L.EXAM_LANGUAGE_CODE_RE.test(r.language.code), "storable");
  const long = L.resolveLanguageName("Some Very Long Language Name Indeed", []);
  assert(L.EXAM_LANGUAGE_CODE_RE.test(long.language.code), `"${long.language.code}" is storable`);
  // Typed in a script with no ASCII to build a code from.
  const own = L.resolveLanguageName("ᱥᱟᱱᱛᱟᱲᱤ ᱵᱷᱟᱥᱟ", []);
  eq(own.status, "new");
  assert(L.EXAM_LANGUAGE_CODE_RE.test(own.language.code), `"${own.language.code}" is storable`);
  eq(own.language.nativeLabel, own.language.label, "a name in its own script is its own-script name");
  eq(L.resolveLanguageName("ᱥᱟᱱᱛᱟᱲᱤ ᱵᱷᱟᱥᱟ", []).language.code, own.language.code, "and the code is the same every time");
});

await test("added, removed, added back: the whole round trip, and only six keys are ever stored", () => {
  let stored = [];
  const mni = L.resolveLanguageName("Manipuri", stored).language;
  stored = L.withLanguageAdded(stored, mni);
  eq(stored, [{ code: "mni", label: "Manipuri", nativeLabel: mni.nativeLabel, typing: "bn", dir: "ltr" }], "no flag, nothing derived");
  eq(Object.keys(stored[0]).sort(), ["code", "dir", "label", "nativeLabel", "typing"], "five keys, and off when removed");
  eq(L.resolveLanguageName("manipuri", stored).status, "added");
  eq(L.resolveLanguageName("mni", stored).status, "added", "by its code too");

  const tulu = L.resolveLanguageName("Kodava", stored);
  eq(tulu.status, "new");
  stored = L.withLanguageAdded(stored, tulu.language, "kn");
  eq(stored[1], { code: "x-kodava", label: "Kodava", nativeLabel: "", typing: "kn", dir: "ltr" }, "the admin's 'typed like Kannada'");

  const rtl = L.resolveLanguageName("Balochi", stored);
  stored = L.withLanguageAdded(stored, rtl.language, "ur");
  eq(stored[2].dir, "rtl", "typed like Urdu is written like Urdu");
  stored = L.withLanguageAdded(stored, L.resolveLanguageName("Zzz", stored).language, "not-an-engine");
  eq(stored[3].typing, null, "an engine that does not exist is no typing help");

  stored = L.withLanguageRemoved(stored, "mni");
  eq(stored[0].off, true);
  eq(stored.length, 4, "removed is kept, marked off");
  const back = L.resolveLanguageName("Manipuri", stored);
  eq(back.status, "restore");
  stored = L.withLanguageAdded(stored, back.language);
  eq(stored[0], { code: "mni", label: "Manipuri", nativeLabel: mni.nativeLabel, typing: "bn", dir: "ltr" }, "back in its place, on");
  eq(stored.length, 4, "not added a second time");

  // What the client sends must be what the client reads back.
  eq(L.normalizeAddedLanguages({ languages: stored }).map(({ flag, ...rest }) => rest), stored);
});

await test("two unknown names that shorten to the same code get different codes", () => {
  let stored = [];
  const a = L.resolveLanguageName("Tribal Language One", stored).language;
  stored = L.withLanguageAdded(stored, a);
  const b = L.resolveLanguageName("Tribal Language Two", stored).language;
  assert(a.code !== b.code, `both got ${a.code}`);
  assert(L.EXAM_LANGUAGE_CODE_RE.test(b.code), `"${b.code}" is storable`);
});

await test("a name is measured in characters, the way the SQL measures it", () => {
  // Chakma letters are two UTF-16 units each: forty of them are forty
  // characters to the SQL's char_length and eighty to String.length.
  const forty = "𑄌".repeat(40);
  eq(forty.length, 80, "the trap this pins");
  eq(L.resolveLanguageName(forty, []).status, "new", "forty characters is a name");
  eq(L.resolveLanguageName(forty + "𑄌", []).status, "invalid", "forty-one is not");
  const kept = L.normalizeAddedLanguages([{ code: "x-a", label: "𑄌".repeat(45), nativeLabel: "𑄌".repeat(45) }])[0];
  eq([[...kept.label].length, [...kept.nativeLabel].length], [40, 40], "a stored name is cut at forty characters, never mid-letter");
  assert(!/[\uD800-\uDBFF]$/.test(kept.label), "no half letter left at the end");
});

await test("a language written right to left is stored right to left, typing help or none", () => {
  for (const typed of ["Hebrew", "עברית", "Pashto", "پښتو"]) {
    const r = L.resolveLanguageName(typed, []);
    eq([r.status, r.language.dir, r.language.typing], ["known", "rtl", null], typed);
    eq(L.withLanguageAdded([], r.language)[0].dir, "rtl", `${typed}, stored`);
  }
  // Not in the catalogue, but its name says which way it runs.
  const dv = L.resolveLanguageName("ދިވެހި", []);
  eq([dv.status, dv.language.dir], ["new", "rtl"]);
  eq(L.withLanguageAdded([], dv.language, null)[0].dir, "rtl", "with no typing help");
  eq(L.resolveLanguageName("Klingon", []).language.dir, "ltr");
  eq(L.resolveLanguageName("ᱥᱟᱱᱛᱟᱲᱤ", []).language.dir, "ltr");
});

await test("a wrong 'typed like' choice is undone by removing the language and adding it again", () => {
  let stored = L.withLanguageAdded([], L.resolveLanguageName("Kodava", []).language, "ur");
  eq([stored[0].typing, stored[0].dir], ["ur", "rtl"], "the mistake");
  stored = L.withLanguageRemoved(stored, "x-kodava");
  const back = L.resolveLanguageName("kodava", stored);
  eq([back.status, back.language.code, back.language.typing], ["restore", "x-kodava", "ur"], "the card can show what was chosen");
  eq(L.withLanguageAdded(stored, back.language, "kn"), [{ code: "x-kodava", label: "Kodava", nativeLabel: "", typing: "kn", dir: "ltr" }], "chosen again");
  eq(L.withLanguageAdded(stored, back.language, null)[0], { code: "x-kodava", label: "Kodava", nativeLabel: "", typing: null, dir: "ltr" }, "'None' does not keep Urdu's direction");
  eq(L.withLanguageAdded(stored, back.language)[0].dir, "rtl", "Add back, untouched, keeps what it had");
});

await test("two tabs: a name worked out against the list as it is now never takes another language's code", () => {
  // Tab B loaded an empty list and works out a code for its name…
  const stale = L.resolveLanguageName("Tribal Language Two", []).language;
  // …while tab A stored a different name that shortens to the same code.
  const fresh = L.withLanguageAdded([], L.resolveLanguageName("Tribal Language One", []).language);
  eq(stale.code, fresh[0].code, "the collision the card must not act on");
  eq(L.withLanguageAdded(fresh, stale).length, 1, "adding the stale answer overwrites tab A's language");
  // What the card does instead: resolve again against the fresh list.
  const now = L.resolveLanguageName("Tribal Language Two", fresh);
  const both = L.withLanguageAdded(fresh, now.language);
  eq(both.map((l) => l.label), ["Tribal Language One", "Tribal Language Two"], "both kept");
  assert(both[0].code !== both[1].code, "under different codes");
  // The same name from both tabs is one language, not two.
  eq(L.resolveLanguageName("tribal language one", fresh).status, "added");

  const card = read("src/components/admin/ExamLanguagesSettings.tsx").replace(/\/\*[\s\S]*?\*\//g, "");
  assert(card.includes("const now = resolveLanguageName(typed, current);"), "the card resolves inside the save, against the fresh list");
  assert(/const typed = name;/.test(card), "with the name as it was when Add was pressed");
  assert(card.includes("current.find((x) => x.code === l.code) ?? l"), "Add back uses the stored entry, not the card's older copy");
  assert(card.includes("{asksTyping && (") && /const restoresOwn = resolved\.status === "restore" && !!resolved\.language\?\.code\.startsWith\("x-"\);/.test(card), "a removed own-named language is asked its typing help again");
});

await test("the one line that says how a language is typed", () => {
  eq(L.typingHelpLine({ label: "Maithili", typing: "hi" }), "Typing help works like Hindi");
  eq(L.typingHelpLine({ label: "Sinhala", typing: "si" }), "Typing help in its own script");
  eq(L.typingHelpLine({ label: "French", typing: null }), "Typed on its own keyboard");
  eq(L.typingHelpLine({ label: "Odd", typing: "zz" }), "Typed on its own keyboard");
});

// ─── [5] the offline spelling ────────────────────────────────────────────────

console.log("\n[5] the offline fallback, letter by letter");

// What the Hindi table produced before any other language existed, recorded
// from the file as it was (a byte-for-byte differential over 30,035 words was
// run when the table moved to offlineTyping.js; these are its witnesses).
const HINDI_AS_IT_WAS = {
  namaste: "नमस्ते", bharat: "भरत", pariksha: "पऋक्श", vidyalaya: "विद्यलय", prashn: "प्रश्न", vigyan: "विज्ञन",
  krishna: "कृश्न", zindagi: "ज़िन्दगि", kitab: "कितब", kshatriya: "क्शत्रिय", gyan: "ज्ञन", om: "ॐ", aum: "ॐ",
  sanskrit: "सन्स्कृत", "main hoon": "मैन हून", "a.b": "अ।ब", "123": "१२३", "hello, world!": "हेल्लो, वोर्ल्द!",
  RRi: "RRइ", "~N": "~ण", x: "क्ष", q: "क़",
};

await test("Hindi is spelled exactly as it was", () => {
  for (const [typed, want] of Object.entries(HINDI_AS_IT_WAS)) {
    eq(O.transliterateITRANS(typed), want, typed);
    eq(O.offlineTransliterate(typed, L.TYPING_ENGINES.hi), want, `${typed} through the engine`);
  }
});

const SCRIPT_NAME = { Deva: "Devanagari", Beng: "Bengali", Guru: "Gurmukhi", Gujr: "Gujarati", Orya: "Oriya", Taml: "Tamil", Telu: "Telugu", Knda: "Kannada", Mlym: "Malayalam", Arab: "Arabic" };
const WORDS = ["namaste", "bharat", "vidyalaya", "prashn", "uttar", "ganit", "vigyan", "kitab", "zindagi", "krishna", "shri", "fal", "qalam", "ghar", "dhyan", "jal", "khel", "path", "thal", "chhaya"];

await test("every script with a table spells ordinary words in its own letters only", () => {
  for (const code of L.TYPING_ENGINE_CODES) {
    const engine = L.TYPING_ENGINES[code];
    if (!O.OFFLINE_SCRIPTS.includes(engine.script) || (engine.script === "Arab" && code !== "ur")) continue;
    const own = new RegExp(`^[\\p{Script=${SCRIPT_NAME[engine.script]}}]+$`, "u");
    for (const word of WORDS) {
      const out = O.offlineTransliterate(word, engine);
      assert(out, `${code}: nothing for "${word}"`);
      assert(own.test(out), `${code}: "${word}" → "${out}" is not all ${SCRIPT_NAME[engine.script]}`);
    }
  }
});

await test("40,000 made-up words: never an unassigned code point, never another script's letter", () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const letters = "aaaaeeiioouubcdfghjklmnpqrstvwxyzTDNSGAIUMHR";
  const corpus = [];
  for (let i = 0; i < 40000; i++) {
    let w = "";
    const n = 1 + Math.floor(rnd() * 9);
    for (let j = 0; j < n; j++) w += letters[Math.floor(rnd() * letters.length)];
    corpus.push(w);
  }
  for (const code of L.TYPING_ENGINE_CODES) {
    const engine = L.TYPING_ENGINES[code];
    if (!SCRIPT_NAME[engine.script] || (engine.script === "Arab" && code !== "ur")) continue;
    // Its own script, and marks and punctuation shared by scripts. Only Hindi
    // may hold a Latin letter: a typed letter its table has no sound for stays
    // as typed, as it always has. No language added since lets one through.
    const latin = code === "hi" ? "\\p{Script=Latin}" : "";
    const allowed = new RegExp(`^[\\p{Script=${SCRIPT_NAME[engine.script]}}${latin}\\p{Script=Common}\\p{Script=Inherited}]*$`, "u");
    for (const word of corpus) {
      const out = O.offlineTransliterate(word, engine);
      assert(out !== "", `${code}: nothing for "${word}"`);
      assert(!/\p{Cn}/u.test(out), `${code}: "${word}" → "${out}" holds a code point Unicode has not assigned`);
      assert(allowed.test(out), `${code}: "${word}" → "${out}" holds another script's letter`);
    }
  }
});

await test("Assamese is Bengali with its own ra and wa; Sanskrit closes a consonant; Tamil folds the sounds it has no letter for", () => {
  eq(O.offlineTransliterate("ram", L.TYPING_ENGINES.bn), "রম");
  eq(O.offlineTransliterate("ram", L.TYPING_ENGINES.as), "ৰম");
  eq(O.offlineTransliterate("vidya", L.TYPING_ENGINES.as)[0], "ৱ");
  eq(O.offlineTransliterate("tat", L.TYPING_ENGINES.sa), "तत्");
  eq(O.offlineTransliterate("tat", L.TYPING_ENGINES.hi), "तत");
  // k / kh / g / gh are one Tamil letter.
  const ta = L.TYPING_ENGINES.ta;
  eq(O.offlineTransliterate("ka", ta), O.offlineTransliterate("ga", ta));
  eq(O.offlineTransliterate("kha", ta), O.offlineTransliterate("gha", ta));
  eq(O.offlineTransliterate("namaste", L.TYPING_ENGINES.ur), "نمستے");
});

const OFFLINE_ENGINES = L.TYPING_ENGINE_CODES.map((code) => L.TYPING_ENGINES[code]).filter(
  (engine) => SCRIPT_NAME[engine.script] && (engine.script !== "Arab" || engine.code === "ur"),
);

await test("an English letter never ends up inside a word in another script", () => {
  // Capitals a phone's keyboard adds by itself, a c on its own, shouted words.
  const typed = ["Bharat", "Chennai", "Kolkata", "cat", "city", "Kshatriya", "MOCK", "Jal", "Zindagi", "Physics", "Q", "OM", "Exam", "Vidya", "Lakshmi", "Xylem", "WYE"];
  for (const engine of OFFLINE_ENGINES) {
    if (engine.code === "hi") continue;
    for (const word of typed) {
      const out = O.offlineTransliterate(word, engine);
      assert(!/[A-Za-z]/.test(out), `${engine.code}: "${word}" → "${out}"`);
      assert(out !== "", `${engine.code}: nothing for "${word}"`);
    }
    eq(O.offlineTransliterate("Bharat", engine), O.offlineTransliterate("bharat", engine), `${engine.code}: Bharat is bharat`);
    eq(O.offlineTransliterate("cat", engine), O.offlineTransliterate("kat", engine), `${engine.code}: a lone c is k`);
    // The capitals the table DOES use keep their own sound: T is not t.
    assert(O.offlineTransliterate("Tamatar", engine) !== "", engine.code);
  }
  const mr = L.TYPING_ENGINES.mr;
  assert(O.offlineTransliterate("paTh", mr) !== O.offlineTransliterate("path", mr), "retroflex T still differs from t");
  // Hindi's own answers are not touched (they are pinned above, letter for letter).
  eq(O.offlineTransliterate("Bharat", L.TYPING_ENGINES.hi), O.transliterateITRANS("Bharat"));
});

await test("om is the Om sign only when it is the whole word", () => {
  for (const engine of OFFLINE_ENGINES) {
    if (engine.code === "hi" || engine.code === "ur") continue;
    const sign = O.offlineTransliterate("om", engine);
    eq(O.offlineTransliterate("aum", engine), sign, `${engine.code}: aum`);
    for (const word of ["tom", "common", "kaumudi", "somvar", "komal", "naumi"]) {
      const out = O.offlineTransliterate(word, engine);
      assert(!out.includes(sign), `${engine.code}: "${word}" → "${out}" holds the Om sign`);
      assert(!/[\u0950\u0AD0\u0BD0]/.test(out), `${engine.code}: "${word}" → "${out}"`);
    }
  }
  eq(O.offlineTransliterate("om", L.TYPING_ENGINES.mr), "ॐ");
  eq(O.offlineTransliterate("tom", L.TYPING_ENGINES.mr), "तोम");
  eq(O.offlineTransliterate("kaumudi", L.TYPING_ENGINES.mr), "कौमुदि");
  eq(O.offlineTransliterate("tom", L.TYPING_ENGINES.hi), "तॐ", "Hindi is left as it has always answered");
});

await test("a word ending in q, z or f closes like any other consonant, dot below or not", () => {
  const closes = (word, code, mark) => {
    const out = O.offlineTransliterate(word, L.TYPING_ENGINES[code]);
    assert(out.endsWith(mark), `${code}: "${word}" → "${out}" does not end in its vowel-killer`);
  };
  for (const word of ["haq", "raz", "saf", "tat"]) {
    closes(word, "sa", "\u094D");
    closes(word, "kn", "\u0CCD");
    closes(word, "ta", "\u0BCD");
    closes(word, "te", "\u0C4D");
  }
  // A word ending in a vowel is not closed.
  assert(!O.offlineTransliterate("haqa", L.TYPING_ENGINES.kn).endsWith("\u0CCD"), "haqa");
});

await test("a script with no table offers nothing rather than something wrong", () => {
  for (const code of ["si", "ar", "fa", "ru"]) eq(O.offlineTransliterate("salam", L.TYPING_ENGINES[code]), "", code);
  eq(O.offlineTransliterate("salam", null), "");
  eq(O.offlineTransliterate("", L.TYPING_ENGINES.hi), "");
});

// ─── [6] the engine, with the network scripted ───────────────────────────────

console.log("\n[6] getTransliterationSuggestions");

let T = null;
try {
  const require = createRequire(resolve(ROOT, "package.json"));
  const { build } = require("esbuild");
  const bundled = await build({
    // One bundle holding the engine AND the list it reads, so a language added
    // through `T.setAddedExamLanguages` is the one the engine sees.
    stdin: {
      contents: `export * from "@/lib/transliteration"; export { setAddedExamLanguages, __resetExamLanguages } from "@/lib/examLanguages.js";`,
      resolveDir: ROOT,
      loader: "ts",
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    alias: { "@": resolve(ROOT, "src") },
    logLevel: "silent",
  });
  T = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString("base64")}`);
} catch (e) {
  console.log(`  ⏭  ${String(e?.message ?? e).split("\n")[0]} — skipping [6] (it needs esbuild)`);
}

if (T) {
  const realFetch = globalThis.fetch;
  /** Run one request with the network answering `mode`; returns what was offered and what was asked. */
  const ask = async (word, lang, mode = "ok") => {
    const calls = [];
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      if (mode === "down") throw new Error("offline");
      if (mode === "500") return { ok: false, status: 500 };
      if (mode === "junk") return { ok: true, json: async () => ["FAILED_TO_PARSE"] };
      return { ok: true, json: async () => ["SUCCESS", [[word, ["one", "two", "three", "four", "five", "six"]]]] };
    };
    try {
      T.clearTransliterationCache();
      const out = await T.getTransliterationSuggestions(word, lang, 5);
      return { out, calls };
    } finally {
      globalThis.fetch = realFetch;
    }
  };

  await test("each built-in language asks Google for its own engine, once, and offers at most five", async () => {
    for (const l of L.BUILT_IN_EXAM_LANGUAGES) {
      if (l.code === "en") continue;
      const { out, calls } = await ask("zzword", l.code);
      eq(calls.length, 1, `${l.code}: one request`);
      const url = new URL(calls[0]);
      eq(url.origin + url.pathname, "https://inputtools.google.com/request", `${l.code}: the same service Hindi uses`);
      eq(url.searchParams.get("itc"), L.typingEngineFor(l.code).itc, `${l.code}: its own engine`);
      eq(url.searchParams.get("text"), "zzword");
      eq(out, ["one", "two", "three", "four", "five"], `${l.code}: five offered`);
    }
  });

  await test("a language with no typing help asks for nothing and offers nothing", async () => {
    for (const lang of ["en", "zz", "x-klingon", ""]) {
      const { out, calls } = await ask("hello", lang);
      eq([out, calls.length], [[], 0], lang || "(empty)");
    }
    const blank = await ask("   ", "hi");
    eq([blank.out, blank.calls.length], [[], 0], "nothing typed");
  });

  await test("the Hindi dictionary answers Hindi, with no request — and no other language", async () => {
    const hi = await ask("main", "hi", "down");
    eq([hi.out, hi.calls.length], [["मैं", "मैन"], 0], "Hindi's common word, as before");
    for (const lang of ["ta", "bn", "mr", "ur", "kok"]) {
      const r = await ask("main", lang, "down");
      eq(r.calls.length, 1, `${lang}: asked its own engine`);
      assert(!r.out.includes("मैं"), `${lang}: was handed Hindi's dictionary word`);
    }
  });

  await test("when the request fails the fallback is in the language's own script, not Hindi's", async () => {
    const want = { hi: "Devanagari", mr: "Devanagari", kok: "Devanagari", bn: "Bengali", as: "Bengali", gu: "Gujarati", pa: "Gurmukhi", or: "Oriya", ta: "Tamil", te: "Telugu", kn: "Kannada", ml: "Malayalam", ur: "Arabic" };
    for (const mode of ["down", "500", "junk"]) {
      for (const [lang, script] of Object.entries(want)) {
        const { out } = await ask("vidyalaya", lang, mode);
        eq(out.length, 1, `${lang} / ${mode}: one fallback spelling`);
        assert(new RegExp(`^[\\p{Script=${script}}]+$`, "u").test(out[0]), `${lang} / ${mode}: "${out[0]}" is not ${script}`);
      }
    }
    eq((await ask("vidyalaya", "hi", "down")).out, ["विद्यलय"], "Hindi's fallback is what it always was");
  });

  await test("an added language typed like another uses that engine; one with no engine stays silent", async () => {
    T.__resetExamLanguages();
    const before = await ask("namaste", "mai");
    eq([before.out, before.calls.length], [[], 0], "unknown until it is added");
    T.setAddedExamLanguages({
      languages: [
        { code: "mai", label: "Maithili", typing: "hi" },
        { code: "sd", label: "Sindhi", typing: "ur" },
        { code: "fr", label: "French", typing: null },
        { code: "x-old", label: "Old", typing: "bn", off: true },
      ],
    });
    try {
      const mai = await ask("namaste", "mai");
      eq(new URL(mai.calls[0]).searchParams.get("itc"), "hi-t-i0-und", "Maithili asks Hindi's engine");
      const sd = await ask("salam", "sd", "down");
      assert(/^[\p{Script=Arabic}]+$/u.test(sd.out[0]), `Sindhi's fallback "${sd.out[0]}" is not in the Arabic script`);
      const fr = await ask("bonjour", "fr");
      eq([fr.out, fr.calls.length], [[], 0], "French is typed on its own keyboard");
      const old = await ask("namaste", "x-old");
      eq(new URL(old.calls[0]).searchParams.get("itc"), "bn-t-i0-und", "a removed language keeps its typing help for exams already in it");
      // The Hindi dictionary is Hindi's alone, even for a language typed like Hindi.
      const word = await ask("main", "mai", "down");
      eq(word.out, ["मैन"], "Maithili gets the letter-by-letter spelling, not Hindi's dictionary word");
    } finally {
      T.__resetExamLanguages();
    }
  });

  await test("a second ask for the same word and language is answered from memory", async () => {
    const calls = [];
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      return { ok: true, json: async () => ["SUCCESS", [["shabd", ["शब्द"]]]] };
    };
    try {
      T.clearTransliterationCache();
      eq(await T.getTransliterationSuggestions("shabd", "hi", 5), ["शब्द"]);
      eq(await T.getTransliterationSuggestions("shabd", "hi", 5), ["शब्द"]);
      eq(calls.length, 1, "one request");
      await T.getTransliterationSuggestions("shabd", "mr", 5);
      eq(calls.length, 2, "another language is another answer");
    } finally {
      globalThis.fetch = realFetch;
    }
  });
}

// ─── [7] wiring ──────────────────────────────────────────────────────────────

console.log("\n[7] wiring");

const walk = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    const full = resolve(dir, name);
    if (statSync(full).isDirectory()) {
      if (name !== "__tests__" && name !== "node_modules") walk(full, out);
    } else if (/\.(tsx?|jsx?)$/.test(name)) out.push(full);
  }
  return out;
};
const SRC_FILES = walk(resolve(ROOT, "src")).map((f) => relative(ROOT, f).replace(/\\/g, "/"));

await test("no screen keeps a language list of its own", () => {
  const offenders = [];
  for (const file of SRC_FILES) {
    if (file === "src/lib/examLanguages.js") continue;
    const text = read(file);
    if (/code:\s*["']hi["'],\s*label:\s*["']Hindi["']/.test(text)) offenders.push(`${file} (a { code, label } list)`);
    if (/\ben:\s*["']English["'],\s*hi:\s*["']Hindi["']/.test(text)) offenders.push(`${file} (an en/hi name map)`);
    if (/hi:\s*\{\s*label:\s*["']Hindi["']/.test(text)) offenders.push(`${file} (an en/hi record)`);
  }
  eq(offenders, [], "these would not know Tamil");
});

await test("the pickers ask for the added languages only while their dialog is open", () => {
  for (const file of ["src/components/CreateExamDialog.tsx", "src/components/CreateLiveExamDialog.tsx"]) {
    assert(read(file).includes("useExamLanguages(null, { all: open })"), file);
  }
  const hook = read("src/hooks/use-exam-languages.ts");
  assert(/if \(all \|\| unknown\) void loadAddedExamLanguages\(\);/.test(hook), "the hook reads the row only for a picker or an unknown code");
  assert(hook.includes("!isKnownExamLanguage(c)"), "and 'unknown' means a code the bundle cannot name");
  assert(hook.includes("examLanguagesFor(wanted ? wanted.split(\",\") : null)"), "a screen showing an exam keeps that exam's removed languages named");
});

await test("the suggestion keyboard handler cannot be replaced by a caller's own onKeyDown", () => {
  for (const file of ["src/components/TransliterateInput.tsx", "src/components/TransliterateTextarea.tsx"]) {
    const text = read(file);
    const rest = text.indexOf("{...rest}");
    const key = text.indexOf("onKeyDown={handleKeyDown}");
    assert(rest > 0 && key > rest, `${file}: onKeyDown must come after {...rest}`);
    assert(text.includes("dir={examLanguageDirAttr(lang)}"), `${file}: the box takes the language's direction`);
  }
});

await test("the admin card is in the Settings tab once, and reaches the database only through examLanguageSettings", () => {
  const page = read("src/pages/AdminDashboard.tsx");
  assert(page.includes('import ExamLanguagesSettings from "@/components/admin/ExamLanguagesSettings";'), "the import");
  eq(page.split("<ExamLanguagesSettings").length - 1, 1, "mounted once");
  const settings = page.slice(page.indexOf('<TabsContent value="settings"'));
  const at = settings.indexOf("<ExamLanguagesSettings />");
  assert(at > 0 && at < settings.indexOf("</TabsContent>"), "inside the Settings tab");

  const card = read("src/components/admin/ExamLanguagesSettings.tsx").replace(/\/\*[\s\S]*?\*\//g, "");
  assert(!/\.rpc\s*\(/.test(card) && !/integrations\/supabase/.test(card) && !/\bfetch\s*\(/.test(card), "the card calls nothing itself");
  assert(card.includes("resolveLanguageName(name, languages)"), "the preview and Add use the same rule");

  const lib = read("src/lib/examLanguageSettings.ts");
  assert(/\("admin_set_exam_languages",\s*\{\s*p_languages: languages,?\s*\}\)/.test(lib), "the rpc and its argument name");
  const sql = read(SQL_FILE);
  assert(/FUNCTION public\.admin_set_exam_languages\(p_languages jsonb\)/.test(sql), "the SQL's signature");
  assert(lib.includes(`EXAM_LANGUAGES_MIGRATION = "20261224000000_exam_languages.sql"`), "the file the card names is the file");
  assert(lib.includes("EXAM_LANGUAGES_SETTING_KEY") && sql.includes(`'${L.EXAM_LANGUAGES_SETTING_KEY}'`), "one settings key on both sides");
});

await test("the SQL gate names the one admin address, stops a signed-out caller first, and is closed to anon", () => {
  const sql = read(SQL_FILE);
  assert(/IF auth\.jwt\(\) ->> 'email' IS NULL\s+OR auth\.jwt\(\) ->> 'email' NOT IN \('admin@mocksetu\.in'\) THEN/.test(sql), "IS NULL first, then the address");
  assert(!/abarnwal/.test(sql), "the retired address is not named");
  // Every role named, then the one grant handed back: the house form
  // (revokes-name-the-roles.test.mjs refuses a new file that names fewer).
  assert(/REVOKE EXECUTE ON FUNCTION public\.admin_set_exam_languages\(jsonb\) FROM PUBLIC, anon, authenticated;/.test(sql), "revoked from PUBLIC, anon and authenticated");
  assert(sql.indexOf("FROM PUBLIC, anon, authenticated;") < sql.indexOf("TO authenticated;"), "the grant comes after the revoke, or signed-in callers would lose it");
  assert(/GRANT EXECUTE ON FUNCTION public\.admin_set_exam_languages\(jsonb\) TO authenticated;/.test(sql), "granted to signed-in callers");
  assert(/SECURITY DEFINER\s+SET search_path = public/.test(sql), "a pinned search_path");
});

await test("Import with AI offers exactly the languages its function reads", () => {
  const dialog = read("src/components/AiPdfImportDialog.tsx");
  const fn = read("supabase/functions/ai-pdf-import/index.ts");
  assert(dialog.includes('const AI_IMPORT_LANGUAGES = ["en", "hi"];'), "the dialog's list");
  assert(
    fn.includes('if (language !== "en" && language !== "hi") return fail(400, "bad_request", "Language must be en or hi.");'),
    "the function reads English and Hindi — when it learns another, widen AI_IMPORT_LANGUAGES with it",
  );
  assert(dialog.includes("disabled={!readable}"), "a language it cannot read cannot be picked");
  assert(/const canStart = !!pdfFile && !loadingStatus && languageReadable;/.test(dialog), "and cannot be started");
});

await test("question text takes its direction from its own first letter on the screens a student reads", () => {
  const sites = {
    "src/pages/ExamSimulator.tsx": 5,
    "src/pages/ExamReview.tsx": 4,
    "src/components/exam/AllQuestionsDialog.tsx": 3,
    "src/components/QuestionPreviewDialog.tsx": 3,
    "src/components/live/LiveQuestionBody.tsx": 3,
    "src/components/live/LiveOption.tsx": 1,
    "src/components/customTests/kit/QuestionBody.tsx": 2,
    "src/components/customTests/kit/OptionContent.tsx": 1,
    "src/components/exam/InstructionText.tsx": 1,
  };
  for (const [file, want] of Object.entries(sites)) {
    const n = (read(file).match(/\bdir="auto"/g) ?? []).length;
    assert(n >= want, `${file}: ${n} of ${want} blocks carry dir="auto"`);
  }
  assert(/\[dir\] \.katex \{\s*direction: ltr;\s*unicode-bidi: isolate;\s*\}/.test(read("src/index.css")), "a formula stays left to right inside a right-to-left question");
});

console.log(`\n${failed === 0 ? "✅" : "❌"} ${passed} passed, ${failed} failed\n`);
process.exit(failed === 0 ? 0 : 1);
