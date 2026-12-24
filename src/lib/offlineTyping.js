/**
 * offlineTyping.js — typing help when the suggestion service cannot be reached.
 *
 * The service (src/lib/transliteration.ts) does the real work: it knows words.
 * This file is what a creator gets on a bad connection — a letter-by-letter
 * spelling of what they typed, in the right SCRIPT, so the box never silently
 * stops helping. It was Hindi-only (and lived in transliteration.ts); every
 * language with typing help now has it.
 *
 * Pure logic, no imports, so it runs directly in node.
 *
 * HOW THE OTHER SCRIPTS ARE MADE. Unicode lays the nine major Indian scripts
 * out in parallel blocks: the letter at Devanagari's क (U+0915) is ka in every
 * one of them, 128 code points apart. So a word is spelled in Devanagari by
 * the original table below, then moved block to block, and each script lists
 * only where it differs — the letters it does not have (Tamil has one k for
 * क ख ग घ), and the ones it writes another way. Nothing here invents a letter:
 * the test walks a few thousand words through every script and checks each
 * character is one that script really contains.
 *
 * Urdu is not laid out that way and has its own small table.
 */

// ============================================
// DEVANAGARI (Hindi, Marathi, Nepali, Sanskrit, Konkani …)
// Moved here unchanged from transliteration.ts — its output for Hindi is
// byte-identical, and exam-languages.test.mjs holds it to that.
// ============================================

// Vowel mappings (independent forms)
const VOWELS = {
  'a': 'अ', 'aa': 'आ', 'A': 'आ',
  'i': 'इ', 'ee': 'ई', 'ii': 'ई', 'I': 'ई',
  'u': 'उ', 'oo': 'ऊ', 'uu': 'ऊ', 'U': 'ऊ',
  'e': 'ए', 'ai': 'ऐ',
  'o': 'ओ', 'au': 'औ', 'ou': 'औ',
  'an': 'अं', 'am': 'अं',
  'ah': 'अः',
  'ri': 'ऋ',
};

// Vowel diacritics (used after consonants)
const VOWEL_MARKS = {
  'a': '', 'aa': 'ा', 'A': 'ा',
  'i': 'ि', 'ee': 'ी', 'ii': 'ी', 'I': 'ी',
  'u': 'ु', 'oo': 'ू', 'uu': 'ू', 'U': 'ू',
  'e': 'े', 'ai': 'ै',
  'o': 'ो', 'au': 'ौ', 'ou': 'ौ',
  'ri': 'ृ',
};

// Consonant mappings
const CONSONANTS = {
  'k': 'क', 'kh': 'ख', 'g': 'ग', 'gh': 'घ', 'ng': 'ङ',
  'ch': 'च', 'chh': 'छ', 'j': 'ज', 'jh': 'झ',
  'T': 'ट', 'Th': 'ठ', 'D': 'ड', 'Dh': 'ढ', 'N': 'ण',
  't': 'त', 'th': 'थ', 'd': 'द', 'dh': 'ध', 'n': 'न',
  'p': 'प', 'ph': 'फ', 'f': 'फ', 'b': 'ब', 'bh': 'भ', 'm': 'म',
  'y': 'य', 'r': 'र', 'l': 'ल', 'v': 'व', 'w': 'व',
  'sh': 'श', 'Sh': 'ष', 'shh': 'ष', 's': 'स', 'h': 'ह',
  'x': 'क्ष', 'tr': 'त्र', 'gy': 'ज्ञ', 'gn': 'ज्ञ',
  'q': 'क़', 'kh_': 'ख़', 'G': 'ग़', 'z': 'ज़',
};

// Special characters
const SPECIAL = {
  'om': 'ॐ', 'aum': 'ॐ',
  '.': '।', '..': '॥',
  '0': '०', '1': '१', '2': '२', '3': '३', '4': '४',
  '5': '५', '6': '६', '7': '७', '8': '८', '9': '९',
};

// Halant (virama) for creating conjuncts
const HALANT = '्';

/**
 * Simple offline ITRANS transliteration
 */
export function transliterateITRANS(input) {
  let result = '';
  let i = 0;
  let lastWasConsonant = false;

  while (i < input.length) {
    let matched = false;

    // Try matching longest sequences first (up to 4 chars)
    for (let len = Math.min(4, input.length - i); len > 0; len--) {
      const chunk = input.substring(i, i + len);
      const chunkLower = chunk;

      // Check special characters
      if (SPECIAL[chunkLower]) {
        result += SPECIAL[chunkLower];
        i += len;
        matched = true;
        lastWasConsonant = false;
        break;
      }

      // Check consonants
      if (CONSONANTS[chunkLower]) {
        if (lastWasConsonant) {
          result += HALANT;
        }
        result += CONSONANTS[chunkLower];
        i += len;
        matched = true;
        lastWasConsonant = true;
        break;
      }

      // Check vowels
      if (lastWasConsonant && VOWEL_MARKS[chunkLower] !== undefined) {
        result += VOWEL_MARKS[chunkLower];
        i += len;
        matched = true;
        lastWasConsonant = false;
        break;
      }

      if (!lastWasConsonant && VOWELS[chunkLower]) {
        result += VOWELS[chunkLower];
        i += len;
        matched = true;
        lastWasConsonant = false;
        break;
      }
    }

    if (!matched) {
      // Handle anusvara/chandrabindu markers
      if (input[i] === 'n' && i + 1 < input.length && CONSONANTS[input[i + 1]]) {
        result += (lastWasConsonant ? HALANT : '') + 'ं';
        i++;
        lastWasConsonant = false;
      } else {
        // Pass through unrecognized characters
        if (lastWasConsonant) {
          // Add implicit 'a' vowel sound before space/punctuation
          if (/\s|[,;:!?]/.test(input[i])) {
            // Don't add halant before whitespace
          }
        }
        result += input[i];
        i++;
        lastWasConsonant = false;
      }
    }
  }

  return result;
}

// ============================================
// THE OTHER INDIAN SCRIPTS
// ============================================

const DEVA_BASE = 0x0900;
const NUKTA = "\u093C";
const DANDA = "\u0964";
const DOUBLE_DANDA = "\u0965";

/** What "." and ".." become is shared by every Indian script — never moved. */
const STAYS_DEVANAGARI = new Set([DANDA, DOUBLE_DANDA]);

/** One Devanagari letter → one or more letters of the target script. */
const many = (letters, to) => Object.fromEntries([...letters].map((ch) => [ch, to]));

/**
 * @typedef {Object} ScriptRule
 * @property {number} base                    First code point of the script's block.
 * @property {"keep"|"drop"} nukta            Whether the script writes the dot-below
 *                                            that makes क़ ज़ फ़ out of क ज फ.
 * @property {Record<string,string>} [swap]   Devanagari letter → what this script
 *                                            writes instead of the moved letter.
 * @property {boolean} [finalVirama]          A word ending in a consonant sound is
 *                                            written with the vowel-killer. Hindi
 *                                            leaves it bare ("kamal" → कमल); Tamil
 *                                            does not ("tamil" → தமிழ்).
 */

/** @type {Record<string, ScriptRule>} */
const SCRIPT_RULES = {
  // Bengali has no separate va: ব is both.
  Beng: { base: 0x0980, nukta: "drop", swap: { "व": "ব", "ॐ": "ওঁ" } },
  // Gurmukhi has no vocalic r and no retroflex sh.
  Guru: { base: 0x0a00, nukta: "keep", swap: { "ऋ": "ਰਿ", "ृ": "੍ਰਿ", "ष": "ਸ਼", "ॐ": "ਓਮ" } },
  Gujr: { base: 0x0a80, nukta: "keep" },
  Orya: { base: 0x0b00, nukta: "drop", swap: { "व": "ବ", "ॐ": "ଓଁ" } },
  // Tamil writes one letter per row of stops, has no anusvara in use (ம் does
  // that job) and no vocalic r.
  Taml: {
    base: 0x0b80,
    nukta: "drop",
    finalVirama: true,
    swap: {
      ...many("खगघ", "க"),
      ...many("छ", "ச"),
      ...many("झ", "ஜ"),
      ...many("ठडढ", "ட"),
      ...many("थदध", "த"),
      ...many("फबभ", "ப"),
      "श": "ஷ",
      "ऋ": "ரு",
      "ृ": "்ரு",
      "ं": "ம்",
    },
  },
  Telu: { base: 0x0c00, nukta: "drop", finalVirama: true, swap: { "ॐ": "ఓం" } },
  Knda: { base: 0x0c80, nukta: "keep", finalVirama: true, swap: { "ॐ": "ಓಂ" } },
  Mlym: { base: 0x0d00, nukta: "drop", finalVirama: true, swap: { "ॐ": "ഓം" } },
};

/** Assamese is written in Bengali's script with its own ra and wa. */
const ASSAMESE_SWAP = { "र": "ৰ", "व": "ৱ" };

/** Consonants sit at the same offsets in every block: ka … ha. */
const isConsonantAt = (cp, base) => cp >= base + 0x15 && cp <= base + 0x39;

/**
 * Move a Devanagari spelling into another Indian script.
 *
 * @param {string} text          Output of transliterateITRANS.
 * @param {ScriptRule} rule
 * @param {Record<string,string>} [extraSwap]  Language-level differences on top of the script's.
 */
function moveScript(text, rule, extraSwap) {
  let out = "";
  for (const ch of text) {
    if (ch === NUKTA) {
      if (rule.nukta === "keep") out += String.fromCodePoint(rule.base + 0x3c);
      continue;
    }
    const swapped = extraSwap?.[ch] ?? rule.swap?.[ch];
    if (swapped !== undefined) {
      out += swapped;
      continue;
    }
    const cp = ch.codePointAt(0);
    if (cp >= DEVA_BASE && cp <= 0x097f && !STAYS_DEVANAGARI.has(ch)) {
      out += String.fromCodePoint(cp - DEVA_BASE + rule.base);
    } else {
      out += ch;
    }
  }
  return out;
}

/** The typed word ends on a consonant sound: its last letter is not a vowel. */
const endsOnConsonant = (word) => /[a-z]$/i.test(word) && !/[aeiou]$/i.test(word);

/**
 * The spelled word ends in a bare consonant of the script at `base`. The dot
 * below (nukta) rides on a consonant, so a word ending in q, z or G ends in
 * one too — looking only at the last code point missed those.
 */
function endsInBareConsonant(text, base) {
  let i = text.length - 1;
  if (i >= 0 && text.codePointAt(i) === base + 0x3c) i--;
  return i >= 0 && isConsonantAt(text.codePointAt(i), base);
}

/**
 * The original table writes "om" and "aum" as the Om sign wherever they turn
 * up, so "tom" came out as त + ॐ. For Hindi that is how it has always behaved
 * and it is left alone; every language added since reads them as the sign only
 * when they are the whole word, and otherwise as a vowel followed by m.
 */
function spellWithoutStrayOm(word) {
  if (word === "om" || word === "aum") return transliterateITRANS(word);
  return word
    .replace(/(au|o)m/g, "$1\u0000m")
    .split("\u0000")
    .map(transliterateITRANS)
    .join("");
}

// ============================================
// URDU (and the languages typed like it)
// ============================================

/**
 * Longest match first. Aspirates are the plain letter + do-chashmi he (ھ),
 * which is how Urdu writes bh, ph, th …; kh and gh are read the Hindustani
 * way (کھ, گھ) because that is what most typed words mean by them.
 */
const URDU_CONSONANTS = {
  chh: "چھ",
  kh: "کھ", gh: "گھ", ch: "چ", jh: "جھ", th: "تھ", dh: "دھ", ph: "پھ", bh: "بھ", sh: "ش", zh: "ژ",
  Th: "ٹھ", Dh: "ڈھ", Rh: "ڑھ",
  T: "ٹ", D: "ڈ", R: "ڑ", N: "ن", S: "ص", Z: "ض", H: "ح",
  b: "ب", p: "پ", t: "ت", j: "ج", h: "ہ", d: "د", r: "ر", z: "ز", s: "س", f: "ف",
  q: "ق", k: "ک", g: "گ", l: "ل", m: "م", n: "ن", v: "و", w: "و", y: "ی", x: "خ", c: "ک",
};

/**
 * Vowels depend on where they stand. Short vowels are not written inside a
 * word (Urdu leaves them to the reader), are carried by alif at the start,
 * and a word-final a/i/u is written out.
 */
const URDU_VOWELS = {
  aa: { start: "آ", middle: "ا", end: "ا" },
  A: { start: "آ", middle: "ا", end: "ا" },
  a: { start: "ا", middle: "", end: "ا" },
  ee: { start: "ای", middle: "ی", end: "ی" },
  ii: { start: "ای", middle: "ی", end: "ی" },
  I: { start: "ای", middle: "ی", end: "ی" },
  i: { start: "ا", middle: "", end: "ی" },
  oo: { start: "او", middle: "و", end: "و" },
  uu: { start: "او", middle: "و", end: "و" },
  U: { start: "او", middle: "و", end: "و" },
  u: { start: "ا", middle: "", end: "و" },
  ai: { start: "ای", middle: "ی", end: "ے" },
  ei: { start: "ای", middle: "ی", end: "ے" },
  e: { start: "ای", middle: "ی", end: "ے" },
  au: { start: "او", middle: "و", end: "و" },
  ou: { start: "او", middle: "و", end: "و" },
  o: { start: "او", middle: "و", end: "و" },
};

function transliterateUrdu(input) {
  let out = "";
  let i = 0;
  let wordStart = true;
  while (i < input.length) {
    let matched = false;
    for (let len = Math.min(3, input.length - i); len > 0 && !matched; len--) {
      const chunk = input.substring(i, i + len);
      const consonant = URDU_CONSONANTS[chunk];
      if (consonant !== undefined) {
        out += consonant;
        matched = true;
      } else if (URDU_VOWELS[chunk]) {
        const next = input[i + len];
        const atEnd = next === undefined || !/[a-zA-Z]/.test(next);
        const forms = URDU_VOWELS[chunk];
        out += wordStart ? forms.start : atEnd ? forms.end : forms.middle;
        matched = true;
      }
      if (matched) {
        i += len;
        wordStart = false;
      }
    }
    if (!matched) {
      out += input[i];
      wordStart = !/[a-zA-Z]/.test(input[i]);
      i++;
    }
  }
  return out;
}

// ============================================
// ONE ENTRY POINT
// ============================================

/**
 * Spell a typed word in a typing engine's script without the network.
 *
 * Returns "" when there is nothing honest to offer — an engine with no table
 * here (Sinhala, Arabic, Persian, Russian), or no engine at all. The caller
 * then shows no suggestion, and the creator's own letters stay as typed.
 *
 * @param {string} word
 * @param {{ code: string, script: string } | null | undefined} engine  A TYPING_ENGINES entry.
 * @returns {string}
 */
export function offlineTransliterate(word, engine) {
  if (!word || !engine) return "";

  // Hindi: the table exactly as it has always answered, quirks included.
  if (engine.code === "hi") return transliterateITRANS(word);

  const first = spell(word, engine);
  if (!first || !LATIN.test(first)) return first;

  // A letter the table has no sound for was copied through as typed — a
  // capital it does not use ("Bharat" from a phone's auto-capitals) or a c on
  // its own ("cat"). A native word with an English letter stuck in it is worse
  // than no suggestion, so read the word again in small letters with a lone c
  // as k, and if a Latin letter still survives offer nothing.
  const second = spell(word.toLowerCase().replace(/c(?!h)/g, "k"), engine);
  return LATIN.test(second) ? "" : second;
}

const LATIN = /[A-Za-z]/;

/** One reading of the word in the engine's script ("" when the script has no table). */
function spell(word, engine) {
  if (engine.code === "ur") return transliterateUrdu(word);

  if (engine.script === "Deva") {
    const deva = spellWithoutStrayOm(word);
    // Sanskrit writes a closing consonant with the halant (तत्); Hindi,
    // Marathi and Nepali leave it bare (कमल), which is what the table does.
    if (engine.code === "sa" && endsOnConsonant(word) && endsInBareConsonant(deva, DEVA_BASE)) {
      return deva + HALANT;
    }
    return deva;
  }

  const rule = SCRIPT_RULES[engine.script];
  if (!rule) return "";

  let moved = moveScript(spellWithoutStrayOm(word), rule, engine.code === "as" ? ASSAMESE_SWAP : undefined);
  if (rule.finalVirama && endsOnConsonant(word) && endsInBareConsonant(moved, rule.base)) {
    moved += String.fromCodePoint(rule.base + 0x4d);
  }
  return moved;
}

/** Scripts this file can spell — for the test, and for nothing else. */
export const OFFLINE_SCRIPTS = ["Deva", ...Object.keys(SCRIPT_RULES), "Arab"];
