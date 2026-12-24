/**
 * useExamLanguages — the languages an exam can be written and sat in, for a
 * React screen. See src/lib/examLanguages.js for the list itself.
 *
 *   const languages = useExamLanguages(supportedLanguages);
 *       A screen that SHOWS an exam's languages. Costs nothing while every
 *       code is built in; fetches the admin-added list (once a session) only
 *       when it meets a code the bundle cannot name.
 *
 *   const languages = useExamLanguages(null, { all: open });
 *       A PICKER. `all` asks for the admin-added languages too, so pass the
 *       dialog's `open` and a closed dialog costs nothing.
 *
 * Returns the pickable list (built in, then added) — plus, for a screen that
 * passed an exam's codes, any removed language that exam is written in, so its
 * name is still found — and re-renders the caller
 * when the added languages arrive — so plain lookups made during that render
 * (examLanguage, examLanguageLabel, typingEngineFor …) are fresh as well.
 */
import { useEffect, useMemo, useSyncExternalStore } from "react";
import {
  examLanguagesFor,
  examLanguagesVersion,
  isKnownExamLanguage,
  subscribeExamLanguages,
} from "@/lib/examLanguages.js";
import { loadAddedExamLanguages } from "@/lib/examLanguageSettings";

export type ExamLanguageInfo = {
  code: string;
  label: string;
  nativeLabel: string;
  flag: string;
  dir: "ltr" | "rtl";
  typing: string | null;
  builtIn?: boolean;
  off?: boolean;
};

export function useExamLanguages(
  codes?: ReadonlyArray<string | null | undefined> | null,
  options?: { all?: boolean },
): ExamLanguageInfo[] {
  const version = useSyncExternalStore(subscribeExamLanguages, examLanguagesVersion, examLanguagesVersion);
  const all = options?.all === true;
  // Strings, so an array that is rebuilt every render does not re-run the effect or the memo.
  const wanted = (codes ?? []).filter((c): c is string => !!c).join(",");
  const unknown = wanted.split(",").filter((c) => c && !isKnownExamLanguage(c)).join(",");

  useEffect(() => {
    if (all || unknown) void loadAddedExamLanguages();
  }, [all, unknown]);

  // A removed language the exam is written in stays in the list this screen
  // gets (examLanguagesFor), so its name is still found by code.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` IS a dependency: the list is rebuilt when the store changes
  return useMemo(() => examLanguagesFor(wanted ? wanted.split(",") : null) as ExamLanguageInfo[], [version, wanted]);
}

export default useExamLanguages;
