/**
 * answerKeyImport — "Upload key" in the Answer Key dialog, in one import.
 *
 * keyDoc.js reads a key (JSON or the screenshot reader's reply) into a KeyDoc,
 * keyMatch.js lays it over the paper and says what saving would do, client.ts
 * talks to the browser and the network. The dialog imports from here only, so
 * it can never grow a second copy of the reading or the matching.
 */
export {
  parseAnswerValue,
  makeEntry,
  parseAnswerKeyJson,
  keyDocFromExtract,
  compactRanges,
  nameKey,
  countEntries,
  JSON_MESSAGES,
} from "./keyDoc.js";
export type { KeyDoc, KeyEntry, KeyGroup, KeyKind } from "./keyDoc.js";
export {
  isChoice,
  isPlaceholder,
  storedLabel,
  valueFor,
  planAnswerKey,
  summaryLine,
  problemLines,
  retypeLine,
  RESTART_NO_HEADINGS_ERROR,
} from "./keyMatch.js";
export type { AnswerType, Plan, PlanRow, Retype, RowStatus, Unmatched } from "./keyMatch.js";
export { ANSWER_KEY_JSON_PROMPT, ANSWER_KEY_SAMPLE_JSON } from "./jsonPrompt.js";
export {
  ANSWER_KEY_EXTRACT_FUNCTION,
  ANSWER_KEY_JSON_GUIDE_PATH,
  MAX_UPLOAD_IMAGE_BYTES,
  MAX_IMAGE_EDGE,
  AnswerKeyUploadError,
  prepareImage,
  examHints,
  extractAnswerKeyFromImage,
  uploadErrorMessage,
  applyAnswerKeyPlan,
  base64Bytes,
} from "./client";
export type { PreparedImage, ExamHints, ApplyResult } from "./client";
