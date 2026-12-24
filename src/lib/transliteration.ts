/**
 * Typing help — type a word in English letters, pick it in the language's own script.
 *
 * Uses the Google Input Tools API for word-aware suggestions, and falls back
 * to a letter-by-letter spelling (src/lib/offlineTyping.js) when the API is
 * unreachable.
 *
 * Which languages have typing help, and which engine each one uses, is not
 * decided here: src/lib/examLanguages.js is the one list. A language with no
 * engine (English, or one an admin added as "typed on its own keyboard")
 * gets no suggestions and the creator's letters stay as typed.
 */
import { typingEngineFor } from "@/lib/examLanguages.js";
import { offlineTransliterate, transliterateITRANS } from "@/lib/offlineTyping.js";

// ============================================
// COMMON HINDI WORDS
// ============================================

// Answered without a request — but ONLY for Hindi. These are Hindi spellings:
// offered to a Tamil or Urdu creator they would put Devanagari into the paper
// the moment Space was pressed.
const COMMON_WORDS: Record<string, string[]> = {
  'namaste': ['नमस्ते', 'नमस्ती'],
  'namaskar': ['नमस्कार'],
  'dhanyavaad': ['धन्यवाद'],
  'shukriya': ['शुक्रिया'],
  'aap': ['आप'],
  'aapka': ['आपका'],
  'kya': ['क्या'],
  'hai': ['है'],
  'hain': ['हैं'],
  'nahi': ['नहीं', 'नही'],
  'kaise': ['कैसे'],
  'kaisa': ['कैसा'],
  'accha': ['अच्छा'],
  'achha': ['अच्छा'],
  'pariksha': ['परीक्षा'],
  'prashna': ['प्रश्न'],
  'uttar': ['उत्तर'],
  'samay': ['समय'],
  'vibhag': ['विभाग'],
  'anubhag': ['अनुभाग'],
  'vivaran': ['विवरण'],
  'nirdesh': ['निर्देश'],
  'bhasha': ['भाषा'],
  'hindi': ['हिंदी', 'हिन्दी'],
  'ganit': ['गणित'],
  'vigyan': ['विज्ञान'],
  'angreji': ['अंग्रेजी'],
  'adhyay': ['अध्याय'],
  'abhyas': ['अभ्यास'],
  'prashan': ['प्रशन', 'प्रश्न'],
  'ank': ['अंक'],
  'mein': ['में'],
  'ke': ['के'],
  'ka': ['का'],
  'ki': ['की'],
  'ko': ['को'],
  'se': ['से'],
  'par': ['पर'],
  'aur': ['और'],
  'ya': ['या'],
  'yah': ['यह'],
  'vah': ['वह'],
  'hum': ['हम'],
  'tum': ['तुम'],
  'main': ['मैं', 'मैन'],
  'ek': ['एक'],
  'do': ['दो'],
  'teen': ['तीन'],
  'char': ['चार'],
  'paanch': ['पांच', 'पाँच'],
  'sahi': ['सही'],
  'galat': ['गलत'],
  'samjhe': ['समझे'],
  'likhe': ['लिखे'],
  'padhe': ['पढ़े'],
  'dekhe': ['देखे'],
  'shuru': ['शुरू'],
  'khatam': ['खतम', 'ख़तम'],
};

// ============================================
// GOOGLE INPUT TOOLS API
// ============================================

// Request cache to avoid duplicate API calls
const suggestionCache = new Map<string, string[]>();

// Debounce tracking
let abortController: AbortController | null = null;

/**
 * Suggestions for one typed word, in `lang`'s script.
 *
 * `lang` is an exam language code ("hi", "ta", "ur", or one an admin added).
 * The engine that answers for it comes from the language list, so several
 * languages can share one (Konkani is typed through Marathi's).
 *
 * Resolves to [] — never rejects — when the language has no typing help, the
 * request was superseded by a newer keystroke, or nothing could be offered.
 */
export async function getTransliterationSuggestions(
  word: string,
  lang: string = 'hi',
  numSuggestions: number = 5
): Promise<string[]> {
  if (!word || word.trim() === '') return [];

  // No engine means the language is typed on its own keyboard: nothing to
  // suggest, and no request. Checked before the Hindi dictionary below, which
  // used to answer for every language.
  const engine = typingEngineFor(lang);
  if (!engine) return [];

  const cacheKey = `${lang}:${word}`;
  if (suggestionCache.has(cacheKey)) {
    return suggestionCache.get(cacheKey)!;
  }

  // Check common words dictionary first — Hindi only (see COMMON_WORDS).
  const lowerWord = word.toLowerCase();
  if (lang === 'hi' && COMMON_WORDS[lowerWord]) {
    suggestionCache.set(cacheKey, COMMON_WORDS[lowerWord]);
    return COMMON_WORDS[lowerWord];
  }

  const itc = engine.itc;

  // Cancel any previous in-flight request
  if (abortController) {
    abortController.abort();
  }
  abortController = new AbortController();

  try {
    const url = `https://inputtools.google.com/request?text=${encodeURIComponent(word)}&itc=${itc}&num=${numSuggestions}&cp=0&cs=1&ie=utf-8&oe=utf-8&app=demopage`;

    const response = await fetch(url, {
      signal: abortController.signal,
      // Adding a short timeout
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const data = await response.json();

    // Google Input Tools returns: ["SUCCESS", [["input", ["suggestion1", "suggestion2", ...], ...]]]
    if (data[0] === 'SUCCESS' && data[1] && data[1][0] && data[1][0][1]) {
      const suggestions: string[] = data[1][0][1].slice(0, numSuggestions);
      suggestionCache.set(cacheKey, suggestions);
      return suggestions;
    }

    throw new Error('Invalid API response');
  } catch (error: any) {
    if (error.name === 'AbortError') return [];

    // Offline fallback: a letter-by-letter spelling in the engine's own script.
    const fallback = offlineTransliterate(word, engine);
    const suggestions = fallback ? [fallback] : [];
    return suggestions;
  }
}

/**
 * Clear the suggestion cache (useful when switching languages)
 */
export function clearTransliterationCache(): void {
  suggestionCache.clear();
}

export { transliterateITRANS };
