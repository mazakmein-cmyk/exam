/**
 * examLanguageSettings.ts — the database side of src/lib/examLanguages.js.
 *
 * The languages an admin ADDED live in one row of app_settings
 * (key `exam_languages`, value `{ languages: [...] }`). The row is
 * world-readable like every app_settings row; it is written only by
 * admin_set_exam_languages (20261224000000_exam_languages.sql).
 *
 * WHO PAYS FOR THE READ. Nobody on the hot path. The sixteen built-in
 * languages are in the bundle, so a student opening an English, Hindi or Tamil
 * paper never asks. The row is fetched — once a session, through
 * readAppSetting's memo — only by a language picker (a creator opening
 * "Create exam"), the admin card, or a page that met a code the bundle cannot
 * name. src/hooks/use-exam-languages.ts decides which of those a screen is.
 *
 * ABSENT-TOLERANT like the rest of appSettings: no row, no table, a failed
 * fetch — all leave the built-in languages exactly as they were.
 */
import { supabase } from "@/integrations/supabase/client";
import { APP_SETTINGS_TABLE, invalidateAppSetting, readAppSetting } from "@/lib/appSettings";
import {
  EXAM_LANGUAGES_SETTING_KEY,
  normalizeAddedLanguages,
  setAddedExamLanguages,
} from "@/lib/examLanguages.js";

export const EXAM_LANGUAGES_MIGRATION = "20261224000000_exam_languages.sql";

/** One added language as the settings row keeps it. */
export type StoredExamLanguage = {
  code: string;
  label: string;
  nativeLabel: string;
  typing: string | null;
  dir: "ltr" | "rtl";
  off?: boolean;
};

/** What the store was last given, so an unchanged row does not re-render every subscriber. */
let lastApplied: string | null = null;

function apply(value: unknown) {
  const next = JSON.stringify(normalizeAddedLanguages(value));
  if (next === lastApplied) return;
  lastApplied = next;
  setAddedExamLanguages(value);
}

/**
 * Bring the added languages into the store. Safe to call from every mount:
 * the read is memoised for the session, and a row that has not changed is not
 * re-applied. Never throws and never toasts — a failed read just leaves the
 * built-in list, and the next mount tries again (readAppSetting evicts a
 * failure).
 */
export async function loadAddedExamLanguages(): Promise<void> {
  const value = await readAppSetting<unknown>(EXAM_LANGUAGES_SETTING_KEY);
  if (value == null) return;
  apply(value);
}

export type ExamLanguagesLoad =
  | { ok: true; languages: StoredExamLanguage[] }
  | { ok: false; message: string };

/**
 * The admin card's own read: straight from the database, past the memo, and
 * honest about a failure (the card must not show "nothing added" over a row
 * it could not fetch, or the next Add would overwrite it).
 */
export async function fetchAddedExamLanguages(): Promise<ExamLanguagesLoad> {
  try {
    const { data, error } = await (supabase as any)
      .from(APP_SETTINGS_TABLE)
      .select("value")
      .eq("key", EXAM_LANGUAGES_SETTING_KEY)
      .maybeSingle();
    if (error) return { ok: false, message: error.message || "Could not load the languages." };
    const value = data?.value ?? { languages: [] };
    invalidateAppSetting(EXAM_LANGUAGES_SETTING_KEY);
    apply(value);
    return { ok: true, languages: normalizeAddedLanguages(value) as StoredExamLanguage[] };
  } catch (e: any) {
    return { ok: false, message: e?.message || "Could not load the languages." };
  }
}

export type ExamLanguagesSave =
  | { ok: true; languages: StoredExamLanguage[] }
  | { ok: false; reason: "missing-migration" | "error"; message: string };

/**
 * Store the whole added list. The database validates and answers with what it
 * kept; that answer — not what was sent — goes into the store, so this tab
 * shows exactly what every other user will load.
 */
export async function saveAddedExamLanguages(languages: StoredExamLanguage[]): Promise<ExamLanguagesSave> {
  const { data, error } = await (supabase.rpc as any)("admin_set_exam_languages", {
    p_languages: languages,
  });
  if (error) {
    // The function arrives by hand-pasted migration, so "does not exist" is the
    // expected pre-migration failure and names the file instead of leaking
    // Postgres wording — the same treatment savePaperYearMax gives its own.
    const missing = /does not exist|schema cache|PGRST202|PGRST205/i.test(error.message ?? "");
    return {
      ok: false,
      reason: missing ? "missing-migration" : "error",
      message: missing ? `Apply ${EXAM_LANGUAGES_MIGRATION} first` : error.message || "Could not save.",
    };
  }
  const value = data ?? { languages };
  invalidateAppSetting(EXAM_LANGUAGES_SETTING_KEY);
  apply(value);
  return { ok: true, languages: normalizeAddedLanguages(value) as StoredExamLanguage[] };
}

/** Test seam — forget what was applied. */
export function __resetExamLanguageSettings() {
  lastApplied = null;
}
