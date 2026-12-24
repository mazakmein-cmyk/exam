/**
 * examLanguages.js — every language an exam can be written and sat in.
 *
 * Pure logic only (no supabase, no React) so it can be exercised directly in
 * node — same split as paperType.js / paperTypeSettings.ts. The database read
 * and the admin write live in src/lib/examLanguageSettings.ts; the React hook
 * is src/hooks/use-exam-languages.ts.
 *
 * Until this file existed the list was copied into twelve places, each saying
 * "English, Hindi". Three rules carry the whole feature:
 *
 *  1. THE CODE IS WHAT IS STORED. `exams.supported_languages`,
 *     `sections.language` and every URL carry the code ("ta"), never the name.
 *     A code is never renamed and never reused for another language.
 *
 *  2. BUILT-IN LANGUAGES NEED NOTHING FROM THE DATABASE. They are in the
 *     bundle, so a student opening a Hindi or Tamil paper makes no extra
 *     request to learn what "ta" is called.
 *
 *  3. ADDED LANGUAGES ARE DATA. An admin adds one by name (Settings → Exam
 *     languages); it is kept in the `exam_languages` row of app_settings and
 *     fetched only by a screen that needs it — a language picker, or a page
 *     that met a code it does not know. An unknown code is never an error:
 *     it shows as its code until the list arrives.
 *
 * TYPING HELP. A language names a typing ENGINE, not a keyboard: the creator
 * types the word in English letters ("namaste") and picks it in the language's
 * own script — exactly what Hindi has always done. Several languages can share
 * an engine (Konkani is typed through Marathi's: same script, and no service
 * offers a Konkani one). `typing: null` means the language is typed on its own
 * keyboard, like English.
 */

/**
 * @typedef {Object} TypingEngine
 * @property {string} code     Stable key, stored on an added language.
 * @property {string} itc      Google Input Tools method name.
 * @property {string} script   ISO 15924 script the engine writes.
 * @property {"ltr"|"rtl"} dir
 * @property {string} label    What an admin reads in "Types like …".
 */

/**
 * The typing engines the suggestion service answers for. Each was checked
 * against the live service on 2026-12-24 — a code it does not know answers
 * INVALID_INPUT_METHOD_NAME (Konkani, Manipuri, Maithili, Sindhi, Kashmiri,
 * Dogri, Bodo and Santali all do), which is why those borrow a neighbour.
 *
 * @type {Record<string, TypingEngine>}
 */
export const TYPING_ENGINES = {
  hi: { code: "hi", itc: "hi-t-i0-und", script: "Deva", dir: "ltr", label: "Hindi" },
  mr: { code: "mr", itc: "mr-t-i0-und", script: "Deva", dir: "ltr", label: "Marathi" },
  ne: { code: "ne", itc: "ne-t-i0-und", script: "Deva", dir: "ltr", label: "Nepali" },
  sa: { code: "sa", itc: "sa-t-i0-und", script: "Deva", dir: "ltr", label: "Sanskrit" },
  bn: { code: "bn", itc: "bn-t-i0-und", script: "Beng", dir: "ltr", label: "Bengali" },
  as: { code: "as", itc: "as-t-i0-und", script: "Beng", dir: "ltr", label: "Assamese" },
  gu: { code: "gu", itc: "gu-t-i0-und", script: "Gujr", dir: "ltr", label: "Gujarati" },
  pa: { code: "pa", itc: "pa-t-i0-und", script: "Guru", dir: "ltr", label: "Punjabi" },
  or: { code: "or", itc: "or-t-i0-und", script: "Orya", dir: "ltr", label: "Odia" },
  ta: { code: "ta", itc: "ta-t-i0-und", script: "Taml", dir: "ltr", label: "Tamil" },
  te: { code: "te", itc: "te-t-i0-und", script: "Telu", dir: "ltr", label: "Telugu" },
  kn: { code: "kn", itc: "kn-t-i0-und", script: "Knda", dir: "ltr", label: "Kannada" },
  ml: { code: "ml", itc: "ml-t-i0-und", script: "Mlym", dir: "ltr", label: "Malayalam" },
  ur: { code: "ur", itc: "ur-t-i0-und", script: "Arab", dir: "rtl", label: "Urdu" },
  si: { code: "si", itc: "si-t-i0-und", script: "Sinh", dir: "ltr", label: "Sinhala" },
  ar: { code: "ar", itc: "ar-t-i0-und", script: "Arab", dir: "rtl", label: "Arabic" },
  fa: { code: "fa", itc: "fa-t-i0-und", script: "Arab", dir: "rtl", label: "Persian" },
  ru: { code: "ru", itc: "ru-t-i0-und", script: "Cyrl", dir: "ltr", label: "Russian" },
};

/** The engines an admin can pick in "Types like …", in the order offered. */
export const TYPING_ENGINE_CODES = Object.keys(TYPING_ENGINES);

/**
 * @typedef {Object} ExamLanguage
 * @property {string} code                Stored on exams, sections and URLs.
 * @property {string} label               The name in English.
 * @property {string} nativeLabel         The name in its own script ("" when unknown).
 * @property {string} flag                Decoration in two pickers; 🌐 when there is none.
 * @property {"ltr"|"rtl"} dir
 * @property {string|null} typing         A TYPING_ENGINES key, or null for "own keyboard".
 * @property {boolean} [builtIn]
 * @property {boolean} [off]              An added language the admin removed: hidden from
 *                                        pickers, still named on exams that use it.
 * @property {string[]} [aliases]         Other names an admin might type.
 */

const IN = "🇮🇳";

/**
 * Built in: English and Hindi first (what every list here used to hold), then
 * the rest in alphabetical order, which is how every exam notification prints
 * them and so where a creator looks.
 *
 *   JEE Main / NEET (13)    English, Hindi, Assamese, Bengali, Gujarati,
 *                           Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil,
 *                           Telugu, Urdu
 *   SSC / RRB / IBPS (15)   those, and Konkani and Manipuri
 *   CTET language papers    add Nepali and Sanskrit
 *
 * Manipuri is the one left out: no typing engine exists for it, and the exam
 * bodies do not agree on its script. An admin can add it by name.
 *
 * @type {ExamLanguage[]}
 */
export const BUILT_IN_EXAM_LANGUAGES = [
  { code: "en", label: "English", nativeLabel: "English", flag: "🇬🇧", dir: "ltr", typing: null, builtIn: true },
  { code: "hi", label: "Hindi", nativeLabel: "हिंदी", flag: IN, dir: "ltr", typing: "hi", builtIn: true, aliases: ["हिन्दी"] },
  { code: "as", label: "Assamese", nativeLabel: "অসমীয়া", flag: IN, dir: "ltr", typing: "as", builtIn: true, aliases: ["asamiya", "axomiya"] },
  { code: "bn", label: "Bengali", nativeLabel: "বাংলা", flag: IN, dir: "ltr", typing: "bn", builtIn: true, aliases: ["bangla"] },
  { code: "gu", label: "Gujarati", nativeLabel: "ગુજરાતી", flag: IN, dir: "ltr", typing: "gu", builtIn: true },
  { code: "kn", label: "Kannada", nativeLabel: "ಕನ್ನಡ", flag: IN, dir: "ltr", typing: "kn", builtIn: true },
  { code: "kok", label: "Konkani", nativeLabel: "कोंकणी", flag: IN, dir: "ltr", typing: "mr", builtIn: true },
  { code: "ml", label: "Malayalam", nativeLabel: "മലയാളം", flag: IN, dir: "ltr", typing: "ml", builtIn: true },
  { code: "mr", label: "Marathi", nativeLabel: "मराठी", flag: IN, dir: "ltr", typing: "mr", builtIn: true },
  { code: "ne", label: "Nepali", nativeLabel: "नेपाली", flag: IN, dir: "ltr", typing: "ne", builtIn: true },
  { code: "or", label: "Odia", nativeLabel: "ଓଡ଼ିଆ", flag: IN, dir: "ltr", typing: "or", builtIn: true, aliases: ["oriya"] },
  { code: "pa", label: "Punjabi", nativeLabel: "ਪੰਜਾਬੀ", flag: IN, dir: "ltr", typing: "pa", builtIn: true, aliases: ["panjabi"] },
  { code: "sa", label: "Sanskrit", nativeLabel: "संस्कृतम्", flag: IN, dir: "ltr", typing: "sa", builtIn: true, aliases: ["संस्कृत"] },
  { code: "ta", label: "Tamil", nativeLabel: "தமிழ்", flag: IN, dir: "ltr", typing: "ta", builtIn: true },
  { code: "te", label: "Telugu", nativeLabel: "తెలుగు", flag: IN, dir: "ltr", typing: "te", builtIn: true },
  { code: "ur", label: "Urdu", nativeLabel: "اردو", flag: IN, dir: "rtl", typing: "ur", builtIn: true },
];

/** Just the codes — for validation, and what the admin SQL refuses to shadow. */
export const BUILT_IN_EXAM_LANGUAGE_CODES = BUILT_IN_EXAM_LANGUAGES.map((l) => l.code);

/**
 * Names an admin can type and have recognised: the code, the native name and
 * the typing help fill in by themselves. Nothing here is offered to anyone
 * until an admin adds it — this is a dictionary, not a list of languages the
 * site has.
 *
 * Where a language has no engine of its own it names the neighbour that
 * writes its script: the Devanagari ones go through Hindi's, Manipuri (as SSC
 * and UPSC print it) through Bengali's, Kashmiri and Sindhi through Urdu's.
 *
 * @type {ExamLanguage[]}
 */
export const KNOWN_EXAM_LANGUAGES = [
  { code: "mni", label: "Manipuri", nativeLabel: "মণিপুরী", flag: IN, dir: "ltr", typing: "bn", aliases: ["meitei", "meetei", "meiteilon", "manipuri meitei"] },
  { code: "mai", label: "Maithili", nativeLabel: "मैथिली", flag: IN, dir: "ltr", typing: "hi" },
  { code: "doi", label: "Dogri", nativeLabel: "डोगरी", flag: IN, dir: "ltr", typing: "hi" },
  { code: "brx", label: "Bodo", nativeLabel: "बड़ो", flag: IN, dir: "ltr", typing: "hi", aliases: ["boro"] },
  { code: "sat", label: "Santali", nativeLabel: "संताली", flag: IN, dir: "ltr", typing: "hi", aliases: ["santhali"] },
  { code: "ks", label: "Kashmiri", nativeLabel: "کٲشُر", flag: IN, dir: "rtl", typing: "ur" },
  { code: "sd", label: "Sindhi", nativeLabel: "سنڌي", flag: IN, dir: "rtl", typing: "ur" },
  { code: "bho", label: "Bhojpuri", nativeLabel: "भोजपुरी", flag: IN, dir: "ltr", typing: "hi" },
  { code: "raj", label: "Rajasthani", nativeLabel: "राजस्थानी", flag: IN, dir: "ltr", typing: "hi" },
  { code: "mwr", label: "Marwari", nativeLabel: "मारवाड़ी", flag: IN, dir: "ltr", typing: "hi" },
  { code: "hne", label: "Chhattisgarhi", nativeLabel: "छत्तीसगढ़ी", flag: IN, dir: "ltr", typing: "hi", aliases: ["chattisgarhi"] },
  { code: "bgc", label: "Haryanvi", nativeLabel: "हरियाणवी", flag: IN, dir: "ltr", typing: "hi", aliases: ["haryanavi"] },
  { code: "mag", label: "Magahi", nativeLabel: "मगही", flag: IN, dir: "ltr", typing: "hi", aliases: ["magadhi"] },
  { code: "awa", label: "Awadhi", nativeLabel: "अवधी", flag: IN, dir: "ltr", typing: "hi" },
  { code: "anp", label: "Angika", nativeLabel: "अंगिका", flag: IN, dir: "ltr", typing: "hi" },
  { code: "bns", label: "Bundeli", nativeLabel: "बुंदेली", flag: IN, dir: "ltr", typing: "hi" },
  { code: "gbm", label: "Garhwali", nativeLabel: "गढ़वाली", flag: IN, dir: "ltr", typing: "hi" },
  { code: "kfy", label: "Kumaoni", nativeLabel: "कुमाऊँनी", flag: IN, dir: "ltr", typing: "hi", aliases: ["kumauni"] },
  { code: "sck", label: "Nagpuri", nativeLabel: "नागपुरी", flag: IN, dir: "ltr", typing: "hi", aliases: ["sadri"] },
  { code: "kru", label: "Kurukh", nativeLabel: "कुड़ुख़", flag: IN, dir: "ltr", typing: "hi", aliases: ["oraon"] },
  { code: "hoc", label: "Ho", nativeLabel: "हो", flag: IN, dir: "ltr", typing: "hi" },
  { code: "unr", label: "Mundari", nativeLabel: "मुंडारी", flag: IN, dir: "ltr", typing: "hi" },
  { code: "pi", label: "Pali", nativeLabel: "पालि", flag: IN, dir: "ltr", typing: "hi" },
  { code: "pra", label: "Prakrit", nativeLabel: "प्राकृत", flag: IN, dir: "ltr", typing: "hi" },
  { code: "tcy", label: "Tulu", nativeLabel: "ತುಳು", flag: IN, dir: "ltr", typing: "kn" },
  { code: "kha", label: "Khasi", nativeLabel: "", flag: IN, dir: "ltr", typing: null },
  { code: "grt", label: "Garo", nativeLabel: "", flag: IN, dir: "ltr", typing: null },
  { code: "lus", label: "Mizo", nativeLabel: "Mizo ṭawng", flag: IN, dir: "ltr", typing: null, aliases: ["lushai"] },
  { code: "trp", label: "Kokborok", nativeLabel: "", flag: IN, dir: "ltr", typing: null, aliases: ["tripuri"] },
  { code: "bo", label: "Tibetan", nativeLabel: "བོད་སྐད་", flag: "🌐", dir: "ltr", typing: null, aliases: ["bhutia", "bodhi"] },
  { code: "si", label: "Sinhala", nativeLabel: "සිංහල", flag: "🌐", dir: "ltr", typing: "si", aliases: ["sinhalese"] },
  { code: "ar", label: "Arabic", nativeLabel: "العربية", flag: "🌐", dir: "rtl", typing: "ar" },
  { code: "fa", label: "Persian", nativeLabel: "فارسی", flag: "🌐", dir: "rtl", typing: "fa", aliases: ["farsi"] },
  { code: "ps", label: "Pashto", nativeLabel: "پښتو", flag: "🌐", dir: "rtl", typing: null, aliases: ["pushto", "pakhto"] },
  { code: "he", label: "Hebrew", nativeLabel: "עברית", flag: "🌐", dir: "rtl", typing: null },
  { code: "ru", label: "Russian", nativeLabel: "Русский", flag: "🌐", dir: "ltr", typing: "ru" },
  { code: "fr", label: "French", nativeLabel: "Français", flag: "🌐", dir: "ltr", typing: null },
  { code: "de", label: "German", nativeLabel: "Deutsch", flag: "🌐", dir: "ltr", typing: null },
  { code: "es", label: "Spanish", nativeLabel: "Español", flag: "🌐", dir: "ltr", typing: null },
];

/** The app_settings key the added languages are kept under. */
export const EXAM_LANGUAGES_SETTING_KEY = "exam_languages";

/** Limits the admin SQL enforces too (20261224000000_exam_languages.sql). */
export const EXAM_LANGUAGE_CODE_RE = /^[a-z][a-z0-9-]{1,15}$/;
export const EXAM_LANGUAGE_NAME_MAX = 40;
export const EXAM_LANGUAGES_MAX_ADDED = 60;

const BUILT_IN_BY_CODE = new Map(BUILT_IN_EXAM_LANGUAGES.map((l) => [l.code, l]));

/* ------------------------------------------------------------------ */
/* Added languages — a small store the hook subscribes to              */
/* ------------------------------------------------------------------ */

/** @type {ExamLanguage[]} */
let added = [];
/** @type {Map<string, ExamLanguage>} */
let addedByCode = new Map();
let version = 0;
/** @type {Set<() => void>} */
const listeners = new Set();

/**
 * How long a name is, counted the way the SQL counts it (char_length): in
 * characters, not in the two-unit pairs JavaScript keeps some scripts in. A
 * name in Chakma or Ol Chiki is not twice as long as it looks.
 */
const charCount = (text) => [...text].length;

const cleanText = (value, max) => {
  if (typeof value !== "string") return "";
  const tidy = value.normalize("NFC").replace(/\s+/g, " ").trim();
  return charCount(tidy) > max ? [...tidy].slice(0, max).join("").trim() : tidy;
};

/** Scripts written right to left: a name typed in one says which way its text runs. */
const RTL_SCRIPT = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}]/u;

/**
 * Whatever the `exam_languages` row holds, as a clean list. Tolerant on
 * purpose: the row is world-readable data that an older or newer build may
 * have written, so anything that is not a usable language is dropped rather
 * than thrown on — a bad entry must never take the picker down with it.
 *
 * A built-in code is dropped too: the bundle's own entry always wins, so an
 * added row can never rename Hindi or switch off its typing help.
 *
 * @param {unknown} value  `{ languages: [...] }`, or the bare array.
 * @returns {ExamLanguage[]}
 */
export function normalizeAddedLanguages(value) {
  const list = Array.isArray(value)
    ? value
    : value && typeof value === "object" && Array.isArray(/** @type {any} */ (value).languages)
      ? /** @type {any} */ (value).languages
      : [];
  /** @type {ExamLanguage[]} */
  const out = [];
  const seen = new Set();
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const code = typeof raw.code === "string" ? raw.code.trim().toLowerCase() : "";
    if (!EXAM_LANGUAGE_CODE_RE.test(code) || BUILT_IN_BY_CODE.has(code) || seen.has(code)) continue;
    const label = cleanText(raw.label, EXAM_LANGUAGE_NAME_MAX);
    if (!label) continue;
    const typing = typeof raw.typing === "string" && TYPING_ENGINES[raw.typing] ? raw.typing : null;
    // A direction that was not stored follows the typing engine.
    const dir = raw.dir === "rtl" || raw.dir === "ltr" ? raw.dir : typing ? TYPING_ENGINES[typing].dir : "ltr";
    seen.add(code);
    out.push({
      code,
      label,
      nativeLabel: cleanText(raw.nativeLabel, EXAM_LANGUAGE_NAME_MAX),
      flag: "🌐",
      dir,
      typing,
      ...(raw.off === true ? { off: true } : {}),
    });
    if (out.length >= EXAM_LANGUAGES_MAX_ADDED) break;
  }
  return out;
}

/**
 * Replace the added languages (what the settings row holds) and tell every
 * subscribed screen. Called with the row's value by examLanguageSettings.ts.
 *
 * @param {unknown} value
 */
export function setAddedExamLanguages(value) {
  added = normalizeAddedLanguages(value);
  addedByCode = new Map(added.map((l) => [l.code, l]));
  version++;
  for (const fn of [...listeners]) fn();
}

/** @param {() => void} fn */
export function subscribeExamLanguages(fn) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Changes whenever the added languages do — the hook's snapshot. */
export function examLanguagesVersion() {
  return version;
}

/** The added languages as stored, removed ones included (the admin card's own list). */
export function addedExamLanguages() {
  return added;
}

/* ------------------------------------------------------------------ */
/* Lookups                                                             */
/* ------------------------------------------------------------------ */

/**
 * Everything a creator can pick: the built-in languages, then the added ones
 * that have not been removed.
 *
 * @returns {ExamLanguage[]}
 */
export function examLanguageList() {
  return [...BUILT_IN_EXAM_LANGUAGES, ...added.filter((l) => !l.off)];
}

/**
 * The list for a screen that SHOWS one exam's languages: everything pickable,
 * and also any removed language this exam is written in — so the screen's own
 * lookup by code still finds its name. Without it an exam in a language the
 * admin later removed would show a bare code where its name was.
 *
 * @param {ReadonlyArray<string|null|undefined>|null|undefined} codes  The exam's language codes.
 * @returns {ExamLanguage[]}
 */
export function examLanguagesFor(codes) {
  const list = examLanguageList();
  if (!codes || codes.length === 0) return list;
  const kept = added.filter((l) => l.off && codes.includes(l.code));
  return kept.length ? [...list, ...kept] : list;
}

/**
 * One language by code, or undefined. A removed added language still answers:
 * an exam written in it must keep its name.
 *
 * @param {string|null|undefined} code
 * @returns {ExamLanguage|undefined}
 */
export function examLanguage(code) {
  if (typeof code !== "string") return undefined;
  return BUILT_IN_BY_CODE.get(code) ?? addedByCode.get(code);
}

/** True when the bundle or the loaded list can name this code. */
export function isKnownExamLanguage(code) {
  return examLanguage(code) !== undefined;
}

/** True for a code that ships in the bundle (no database read can change it). */
export function isBuiltInExamLanguage(code) {
  return typeof code === "string" && BUILT_IN_BY_CODE.has(code);
}

/**
 * The name to show for a code. An unknown code shows as itself, upper-cased —
 * "TA" reads as a language where "ta" reads as a typo.
 *
 * @param {string|null|undefined} code
 * @returns {string}
 */
export function examLanguageLabel(code) {
  if (!code) return "";
  return examLanguage(code)?.label ?? String(code).toUpperCase();
}

/**
 * The name in the language's own script, falling back to the English name.
 * What a Hindi instruction calls the paper's languages.
 */
export function examLanguageNativeLabel(code) {
  const info = examLanguage(code);
  return info ? info.nativeLabel || info.label : code ? String(code).toUpperCase() : "";
}

/**
 * Reading direction of a language's text. Unknown codes read left to right,
 * which is what every screen did before directions existed.
 *
 * @param {string|null|undefined} code
 * @returns {"ltr"|"rtl"}
 */
export function examLanguageDir(code) {
  return examLanguage(code)?.dir === "rtl" ? "rtl" : "ltr";
}

/**
 * The `dir` attribute for text in a language: "rtl" or nothing at all. It is
 * deliberately not "ltr" for the rest — an element with no dir keeps
 * inheriting, so every left-to-right screen renders exactly as it always has.
 *
 * @param {string|null|undefined} code
 * @returns {"rtl"|undefined}
 */
export function examLanguageDirAttr(code) {
  return examLanguageDir(code) === "rtl" ? "rtl" : undefined;
}

/**
 * The typing engine behind a language, or null when it is typed on its own
 * keyboard (English), is unknown, or has no typing help.
 *
 * @param {string|null|undefined} code
 * @returns {TypingEngine|null}
 */
export function typingEngineFor(code) {
  const key = examLanguage(code)?.typing;
  return key && TYPING_ENGINES[key] ? TYPING_ENGINES[key] : null;
}

/** True when typing in this language offers suggestions in its script. */
export function hasTypingHelp(code) {
  return typingEngineFor(code) !== null;
}

/**
 * Which language a create-exam form's text boxes are written in.
 *
 * The form has no per-language tabs — it writes one translation — so it is
 * English whenever English is one of the exam's languages, and otherwise the
 * exam's primary language. That is the old "English unless the exam is
 * Hindi-only" rule with the word Hindi taken out: English-only, Hindi-only
 * and English + Hindi exams resolve exactly as they always did.
 *
 * @param {readonly string[]} selected  The ticked language codes.
 * @param {string} primary              The chosen primary language.
 * @returns {string}
 */
export function formTextLanguage(selected, primary) {
  const list = Array.isArray(selected) ? selected : [];
  if (list.includes("en") || list.length === 0) return "en";
  return list.includes(primary) ? primary : list[0];
}

/* ------------------------------------------------------------------ */
/* Adding a language by name (the admin card)                          */
/* ------------------------------------------------------------------ */

/** Lower case, accents and punctuation off, one space between words. */
const nameKey = (value) =>
  cleanText(value, 200)
    .normalize("NFD")
    .replace(/\p{M}+/gu, (marks, offset, whole) =>
      // Combining marks spell Indic words (matras, virama) — only strip the
      // ones riding on a Latin letter ("Français" → "francais").
      /[a-z]/i.test(whole[offset - 1] ?? "") ? "" : marks,
    )
    .normalize("NFC")
    .toLowerCase()
    .replace(/[()[\]{}.,;:!?'"`’‘“”/\\_-]+/g, " ")
    .replace(/\blanguage\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const namesOf = (lang) => [lang.label, lang.nativeLabel, lang.code, ...(lang.aliases ?? [])].filter(Boolean).map(nameKey);

const findByName = (list, key) => list.find((lang) => namesOf(lang).includes(key));

/**
 * A code for a language nobody has catalogued. "x-" marks it as ours (BCP 47
 * keeps x- for private use), so it can never collide with a real language's
 * code that is added later.
 */
function inventCode(label, taken) {
  const ascii = label
    .normalize("NFD")
    .replace(/[^\x20-\x7e]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  let stem = ascii;
  if (!stem) {
    // Typed in its own script: nothing ASCII to build on, so a short stable
    // fingerprint of the name stands in.
    let h = 2166136261;
    for (const ch of label) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
    stem = `l${h.toString(36)}`;
  }
  stem = stem.slice(0, 12).replace(/-+$/, "");
  let code = `x-${stem}`;
  for (let n = 2; taken.has(code); n++) code = `x-${stem.slice(0, 10)}${n}`;
  return code;
}

/**
 * What happens if an admin adds this name. Never throws.
 *
 *   { status: "empty" }                       nothing typed yet
 *   { status: "invalid", message }            cannot be a language name
 *   { status: "built-in", language }          already ships with the site
 *   { status: "added", language }             already added and on
 *   { status: "restore", language }           was removed — adding brings it back
 *   { status: "known", language }             recognised: everything fills in
 *   { status: "new", language }               not recognised: added by name,
 *                                             typed on its own keyboard unless
 *                                             the admin picks "Types like …"
 *
 * @param {string} typed
 * @param {ExamLanguage[]} [current]  The added languages as stored (default: the loaded ones).
 */
export function resolveLanguageName(typed, current = added) {
  const label = cleanText(typed, 200);
  if (!label) return { status: "empty" };
  if (!/\p{L}/u.test(label)) return { status: "invalid", message: "A language name needs letters." };
  if (charCount(label) > EXAM_LANGUAGE_NAME_MAX) {
    return { status: "invalid", message: `Keep the name to ${EXAM_LANGUAGE_NAME_MAX} characters or fewer.` };
  }
  const key = nameKey(label);
  if (!key) return { status: "invalid", message: "A language name needs letters." };

  const builtIn = findByName(BUILT_IN_EXAM_LANGUAGES, key);
  if (builtIn) return { status: "built-in", language: builtIn };

  const existing = findByName(current, key);
  if (existing) return { status: existing.off ? "restore" : "added", language: existing };

  const known = findByName(KNOWN_EXAM_LANGUAGES, key);
  if (known) {
    // The catalogue's code may already be held by a removed or renamed entry.
    const held = current.find((l) => l.code === known.code);
    if (held) return { status: held.off ? "restore" : "added", language: held };
    const { aliases: _aliases, ...language } = known;
    return { status: "known", language: { ...language, flag: "🌐" } };
  }

  const taken = new Set([
    ...BUILT_IN_EXAM_LANGUAGE_CODES,
    ...KNOWN_EXAM_LANGUAGES.map((l) => l.code),
    ...current.map((l) => l.code),
  ]);
  const display = /^[a-z]/.test(label) ? label[0].toUpperCase() + label.slice(1) : label;
  return {
    status: "new",
    language: {
      code: inventCode(display, taken),
      label: display,
      // A name typed in its own script is its own native name.
      nativeLabel: /^[\x20-\x7e]+$/.test(display) ? "" : display,
      flag: "🌐",
      // Nothing is known about it but its name — and a name written right to
      // left (עברית, پښتو) is a language written right to left.
      dir: RTL_SCRIPT.test(display) ? "rtl" : "ltr",
      typing: null,
    },
  };
}

/**
 * The list to store after adding `language`: appended, or switched back on in
 * place if it was removed earlier. `typing` overrides the engine (the admin's
 * "Types like …" choice) and the direction follows it.
 *
 * @param {ExamLanguage[]} current
 * @param {ExamLanguage} language
 * @param {string|null} [typing]
 */
export function withLanguageAdded(current, language, typing = language.typing) {
  const engine = typing && TYPING_ENGINES[typing] ? typing : null;
  // With no engine, a language the admin named themselves (an "x-" code) runs
  // the way its name is written — never the way an engine it USED to borrow
  // ran, or "typed like Urdu" chosen by mistake could not be undone.
  const ownName = language.code.startsWith("x-");
  const plainDir = ownName
    ? RTL_SCRIPT.test(`${language.label}${language.nativeLabel || ""}`) ? "rtl" : "ltr"
    : language.dir === "rtl" ? "rtl" : "ltr";
  const entry = {
    code: language.code,
    label: language.label,
    nativeLabel: language.nativeLabel || "",
    typing: engine,
    dir: engine ? TYPING_ENGINES[engine].dir : plainDir,
  };
  const at = current.findIndex((l) => l.code === language.code);
  const next = current.map(toStored);
  if (at >= 0) next[at] = entry;
  else next.push(entry);
  return next;
}

/**
 * The list to store after removing a language. It is kept, marked off: an
 * exam already written in it keeps its name and its typing help, and it simply
 * stops being offered for new exams.
 *
 * @param {ExamLanguage[]} current
 * @param {string} code
 */
export function withLanguageRemoved(current, code) {
  return current.map((l) => (l.code === code ? { ...toStored(l), off: true } : toStored(l)));
}

/** Only what the settings row keeps — never the flag or anything derived. */
function toStored(l) {
  return {
    code: l.code,
    label: l.label,
    nativeLabel: l.nativeLabel || "",
    typing: l.typing ?? null,
    dir: l.dir === "rtl" ? "rtl" : "ltr",
    ...(l.off ? { off: true } : {}),
  };
}

/** One line saying how a language is typed — the admin card and its preview. */
export function typingHelpLine(language) {
  const engine = language?.typing ? TYPING_ENGINES[language.typing] : null;
  if (!engine) return "Typed on its own keyboard";
  return engine.label === language.label ? "Typing help in its own script" : `Typing help works like ${engine.label}`;
}

/** Test seam — forget the added languages. */
export function __resetExamLanguages() {
  setAddedExamLanguages([]);
}
