// Static pins for the answer-key JSON guide page and its registration.
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");

let pass = 0;
let fail = 0;
function t(name, ok, extra = "") {
  if (ok) pass++;
  else {
    fail++;
    console.log("FAIL:", name, extra);
  }
}

const page = read("src/pages/AnswerKeyJsonGuide.tsx");
const app = read("src/App.tsx");
const seo = read("src/data/staticPageSeo.ts");
const pre = read("scripts/prerender.mjs");
const promptSrc = read("src/lib/answerKeyImport/jsonPrompt.js");

// Registration
t("lazy import", app.includes('const AnswerKeyJsonGuide = lazy(() => import("./pages/AnswerKeyJsonGuide"));'));
t("route", app.includes('{ path: "/answer-key-json-guide", element: <AnswerKeyJsonGuide /> }'));
t(
  "route right after /json-upload-guide",
  /path: "\/json-upload-guide"[^\n]*\n\s*\{ path: "\/answer-key-json-guide"/.test(app),
);
t("seo entry", /answerKeyJsonGuide: \{[\s\S]*?title: "Answer Key JSON Guide \| MockSetu"[\s\S]*?path: "\/answer-key-json-guide"/.test(seo));
t("hero entry", /"\/answer-key-json-guide": \{\s*h1: "Answer Key JSON Guide for Creators"[\s\S]*?breadcrumb: "Answer Key JSON Guide"/.test(seo));
t("prerender key after jsonUploadGuide", /"jsonUploadGuide",\n\s*"answerKeyJsonGuide",/.test(pre));
t("page uses its SEO entry", page.includes("<SEO {...STATIC_PAGE_SEO.answerKeyJsonGuide} />"));

// The prompt is imported, never copied
t(
  "imports prompt + sample from jsonPrompt.js",
  page.includes('import { ANSWER_KEY_JSON_PROMPT, ANSWER_KEY_SAMPLE_JSON } from "@/lib/answerKeyImport/jsonPrompt.js"'),
);
t("page renders the imported prompt", page.includes("text={ANSWER_KEY_JSON_PROMPT}"));
t("page has no copy of the prompt", !page.includes("<<<ANSWER_KEY_START>>>") && !page.includes("never solve"));
t("prompt: never solve", /never solve/i.test(promptSrc));
t("prompt: start marker", promptSrc.includes("<<<ANSWER_KEY_START>>>"));
t("prompt: sections", promptSrc.includes('"sections"'));
t("prompt: (3) is 3", promptSrc.includes('"(3)" is 3'));

// TOC ids all exist
const ids = [...page.matchAll(/\{ id: "([a-z0-9-]+)", label:/g)].map((m) => m[1]);
t("toc has ids", ids.length >= 8, String(ids.length));
for (const id of ids) t(`id="${id}" exists`, page.includes(`id="${id}"`));

// Exact words of the dialog
for (const w of [
  "Answer key",
  "Upload key",
  "JSON from ChatGPT",
  "Read JSON",
  "Choose file",
  "Check before saving",
  "Need a look",
  "Will change",
  "Save N answers",
]) {
  t(`mentions "${w}"`, page.includes(w));
}
t("counted from 1", /count from 1, exactly as printed/.test(page));

// No em-dash in UI copy or in the page at all
t("no em-dash", !page.includes("—"));
// Inter's latin subset from Google Fonts has no U+2192: a typed arrow falls
// back to another font. The dialog draws lucide's ArrowRight; so does the page.
t("no typed arrow glyph", !page.includes("→"));
t("no typed arrow of any kind (U+2190-21FF, U+27F0-27FF, U+2900-297F, U+2B00-2BFF arrows)", !/[\u2190-\u21FF\u27F0-\u27FF\u2900-\u297F\u2B05-\u2B07\u2B60-\u2BFF\u279C-\u27BF]/.test(page));
t("no jargon words", !/\b(engine|payload|schema)\b/i.test(page.replace(/import [^\n]*\n/g, "")));

// Code without its comments, so a path or a label named only in a comment
// does not count (the dialog's header comment names /answer-key-json-guide).
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");

// The house list of words a creator must not meet, on the page's code (its
// comments may name files), and the glyphs Inter falls back on.
const pageCopy = code(page).replace(/import [^\n]*\n/g, "");
t("no parse, retype or placeholder row in the copy", !/\b(parse\w*|retype\w*)\b|placeholder rows?\b/i.test(pageCopy), (pageCopy.match(/\b(parse\w*|retype\w*)\b|placeholder rows?\b/i) ?? [""])[0]);
t("no curly quotes", !/[\u2018\u2019\u201C\u201D]/.test(page));
t("no typed check marks or crosses", !/[\u2713\u2714\u2716\u2717\u2718]/.test(page));
t("no emoji check marks or crosses", !/[\u2705\u274C\u274E\u2611\u2612]/.test(page));

// The dialog links here: a real href, not a mention in a comment.
const dlgPath = "src/components/AnswerKeyDialog.tsx";
t("AnswerKeyDialog.tsx exists", existsSync(join(root, dlgPath)));
const dlgCode = existsSync(join(root, dlgPath)) ? code(read(dlgPath)) : "";
const clientCode = code(read("src/lib/answerKeyImport/client.ts"));
const akIndexCode = code(read("src/lib/answerKeyImport/index.ts"));
const linkViaConstant =
  /(href|to)=\{ANSWER_KEY_JSON_GUIDE_PATH\}/.test(dlgCode) &&
  /import \{[^}]*\bANSWER_KEY_JSON_GUIDE_PATH\b[^}]*\} from "@\/lib\/answerKeyImport";/.test(dlgCode) &&
  /export \{[^}]*\bANSWER_KEY_JSON_GUIDE_PATH\b[^}]*\} from "\.\/client";/.test(akIndexCode) &&
  clientCode.includes('export const ANSWER_KEY_JSON_GUIDE_PATH = "/answer-key-json-guide";');
const linkViaLiteral = /(href|to)="\/answer-key-json-guide"/.test(dlgCode);
t("dialog links /answer-key-json-guide (in code, not a comment)", linkViaConstant || linkViaLiteral);
t("dialog link text", dlgCode.includes("Get the prompt and the steps"));

// Every screen name the guide quotes is a real string of the dialog (code,
// not comments) as well as on the page.
for (const w of [
  "Upload key",
  "JSON from ChatGPT",
  "Read JSON",
  "Choose file",
  "Check before saving",
  "Need a look",
  "Will change",
  "Already the same",
]) {
  t(`dialog shows "${w}"`, dlgCode.includes(w));
  t(`page names "${w}"`, page.includes(w));
}
t("dialog button is Save {n} answers", dlgCode.includes("`Save ${answersWord(") && dlgCode.includes('n === 1 ? "answer" : "answers"'));
t('dialog: "Only the answers under Will change are saved."', dlgCode.includes("Only the answers under Will change are saved."));
// The sentence the dialog prints under the Need a look list, read from its code.
const footerMatch = dlgCode.match(/data-testid="answer-key-need-a-look"[\s\S]*?<\/ul>\s*<p className="[^"]*">([^<]+)<\/p>/);
const needALookFooter = footerMatch ? footerMatch[1].trim() : null;
t("dialog: the footer read from under the Need a look list is the new sentence", needALookFooter === "Only the answers under Will change are saved.", String(needALookFooter));
t(
  "dialog: the old footers are gone (plan notes sit in that box too, and a note's answer IS saved, under Will change)",
  !dlgCode.includes("Nothing in this box is saved.") && !dlgCode.includes("Nothing in this box changes an answer."),
);

// Where "Answer key" lives: a toolbar button on wider screens, a row of the
// three-dot menu on a phone (hidden sm:flex / sm:hidden in ExamDetail).
const examDetail = read("src/pages/ExamDetail.tsx");
t("ExamDetail toolbar button says Answer key", /<ListChecks className="mr-1\.5 h-3\.5 w-3\.5" \/>\s*\n\s*Answer key\s*\n/.test(examDetail));
t("ExamDetail phone menu row says Answer Key", /<ListChecks className="mr-2 h-4 w-4" \/>\s*\n\s*Answer Key\s*\n\s*<\/DropdownMenuItem>/.test(examDetail));
t("ExamDetail phone menu is a three-dot button", examDetail.includes("<MoreVertical"));
t("page: the phone path (three-dot menu)", page.includes("three-dot menu"));
// "Upload key" shows only when canEdit: unpublished AND (single language OR primary language).
t("ExamDetail canEdit rule unchanged", examDetail.includes("canEdit={!exam.is_published && (!isMultiLang || isPrimaryLanguage)}"));
t("ExamDetail says primary language", examDetail.includes("Switch to the primary language to edit answers."));
t("page: Upload key needs an unpublished paper", page.includes("not published"));
t("page: the dialog's word, primary language", page.includes("primary language") && !page.includes("main language"));

// Engine strings the page quotes, computed from the engine itself.
const keyDoc = await import(pathToFileURL(join(root, "src/lib/answerKeyImport/keyDoc.js")).href);
const keyMatch = await import(pathToFileURL(join(root, "src/lib/answerKeyImport/keyMatch.js")).href);
const { parseAnswerKeyJson, makeEntry, JSON_MESSAGES } = keyDoc;
const { valueFor, planAnswerKey, problemLines, retypeLine, RESTART_NO_HEADINGS_ERROR } = keyMatch;

const q = (over) => ({
  id: "q",
  section_id: "s1",
  q_no: 1,
  text: "",
  options: ["<p>a</p>", "<p>b</p>", "<p>c</p>", "<p>d</p>"],
  option_image_urls: null,
  answer_type: "single",
  correct_answer: null,
  question_group_id: null,
  is_excluded: false,
  ...over,
});
const reason = (question, raw) => {
  const v = valueFor(question, makeEntry(1, raw, null));
  return v.ok ? null : v.reason;
};
const reasons = {
  word: reason(q({}), "Bonus"),
  tooFar: reason(q({}), "F"),
  noOptions: reason(q({ options: ["", "", "", ""] }), "2"),
  emptyOption: reason(q({ options: ["<p>a</p>", "<p>b</p>", "<p>c</p>", ""] }), "4"),
  letterOnNumeric: reason(q({ answer_type: "numeric", options: [] }), "b"),
  wordOnNumeric: reason(q({ answer_type: "numeric", options: [] }), "Bonus"),
  twoOnNumeric: reason(q({ answer_type: "numeric", options: [] }), "1,3"),
  fractionOnNumeric: reason(q({ answer_type: "numeric", options: [] }), "3/4"),
  noType: reason(q({ answer_type: null }), "2"),
};
for (const [k, v] of Object.entries(reasons)) t(`engine gives a reason for ${k}`, typeof v === "string" && v.length > 0, String(v));

// What used to be conflicts and now changes the question's type: the notes the
// review shows under the chip, in the engine's words, and the line under
// "Will change".
const note = (question, raw) => {
  const v = valueFor(question, makeEntry(1, raw, null));
  return v.ok && v.retype ? v.note : null;
};
const SENTINELS = ["[Manual entry needed — unsupported type in v1]", "[See PDF Q21 for the actual answer]"];
const retypeNotes = {
  placeholder: note(q({ options: SENTINELS }), "34"),
  placeholderWord: note(q({ options: SENTINELS }), "x^2"),
  tooBig: note(q({}), "(2035)"),
  twoOnSingle: note(q({}), "1,3"),
  letterOnNumericWithOptions: note(q({ answer_type: "numeric" }), "b"),
  leftoverOptionsOnNumeric: note(q({ answer_type: "numeric" }), "34"),
  leftoverOptionsOnText: note(q({ answer_type: "text" }), "34"),
  optionNumberOnNumericWithOptions: note(q({ answer_type: "numeric" }), "2"),
  fraction: note(q({ options: SENTINELS }), "3/4"),
  // "5" on four leftover options on a numeric question: the number 5, options gone.
  digitPastLeftovers: note(q({ answer_type: "numeric" }), "5"),
};
t("engine: a digit past leftover options on a numeric question is that number, options gone", (() => { const v = valueFor(q({ answer_type: "numeric" }), makeEntry(1, "5", null)); return v.ok && v.value === "5" && v.retype?.to === "numeric" && v.retype?.clearOptions === true; })());
t("engine: a fraction on a choice question with no options yet makes a text question", valueFor(q({ options: [] }), makeEntry(1, "3/4", null)).retype?.to === "text");
t("engine: a fraction on a placeholder makes a text question", valueFor(q({ options: SENTINELS }), makeEntry(1, "3/4", null)).retype?.to === "text");
t("engine: leftover options on a numeric question go", valueFor(q({ answer_type: "numeric" }), makeEntry(1, "34", null)).retype?.clearOptions === true);
for (const [k, v] of Object.entries(retypeNotes)) t(`engine changes the type for ${k}`, typeof v === "string" && v.length > 0, String(v));
const twoRetypes = planAnswerKey(
  [q({ id: "a", q_no: 1, options: SENTINELS }), q({ id: "b", q_no: 2 })],
  [{ id: "s1", name: "Physics" }],
  parseAnswerKeyJson('{ "answers": { "1": "34", "2": "2035" } }').doc,
);
const retypeLineText = retypeLine(twoRetypes);
t("engine prints the retype line for two rows", typeof retypeLineText === "string" && retypeLineText.startsWith("2 of these"), String(retypeLineText));

// The "Need a look" lines: a two-question paper, a key with a blank and an
// extra number, one excluded question.
const paper = [q({ id: "a", q_no: 1 }), q({ id: "b", q_no: 2, is_excluded: true }), q({ id: "c", q_no: 3 })];
const keyRes = parseAnswerKeyJson('{ "answers": { "1": null, "2": 1, "9": 2 } }');
const plan = planAnswerKey(paper, [{ id: "s1", name: "Physics" }], keyRes.doc);
const lines = problemLines(plan);
const lineHead = (prefix) => {
  const l = lines.find((x) => x.startsWith(prefix));
  return l ? l.slice(0, l.indexOf(":")) : null;
};
const groupLines = {
  blank: lineHead("Key gives no answer"),
  missing: lineHead("Not in the key"),
  unmatched: lineHead("In the key but not in this paper"),
  excluded: lineHead("Excluded from scoring"),
};
// A key whose one heading does not fit a one-section paper, with a number the paper lacks.
const labelledLines = problemLines(
  planAnswerKey([q({ id: "a", q_no: 1 })], [{ id: "s1", name: "Physics" }], parseAnswerKeyJson('{ "sections": [ { "name": "Physics", "answers": { "1": 1, "9": 2 } } ] }').doc),
);
const labelledHead = labelledLines.find((x) => x.startsWith("In the key under"));
groupLines.unmatchedLabelled = labelledHead ? labelledHead.slice(0, labelledHead.lastIndexOf(":")) : null;
for (const [k, v] of Object.entries(groupLines)) t(`engine prints a ${k} line`, typeof v === "string", JSON.stringify([...lines, ...labelledLines]));

// A key section whose name matches no section of the paper.
const twoSections = [
  q({ id: "m1", section_id: "sm", q_no: 1 }),
  q({ id: "c1", section_id: "sc", q_no: 1 }),
];
const sectionPlan = planAnswerKey(
  twoSections,
  [
    { id: "sm", name: "Maths" },
    { id: "sc", name: "Chemistry" },
  ],
  parseAnswerKeyJson(
    '{ "sections": [ { "name": "Maths", "answers": { "1": 1 } }, { "name": "Chemistry", "answers": { "1": 2 } }, { "name": "Physics", "answers": { "1": 3 } } ] }',
  ).doc,
);
const sectionNote = problemLines(sectionPlan).find((l) => l.startsWith('Section "Physics"')) ?? null;
t("engine prints the unmatched-section note", typeof sectionNote === "string", JSON.stringify(problemLines(sectionPlan)));

// Step 5 explains every reason a "Need a look" row can give, in the engine's
// words. The rows live in the page's needALookRows table, rendered in step 5.
const step5 = page.slice(page.indexOf('id="step-5-review"'), page.indexOf('id="json-format"'));
t("step 5 slice found", step5.length > 100);
const needStart = page.indexOf("const needALookRows");
const needBlock = needStart >= 0 ? page.slice(needStart, page.indexOf("\n];", needStart)) : "";
t("step 5 renders needALookRows", step5.includes("needALookRows.map"));
const step5Text = step5 + (step5.includes("needALookRows.map") ? needBlock : "");
for (const [k, v] of Object.entries({ ...reasons, ...groupLines, sectionNote })) {
  t(`step 5 explains ${k}: ${v}`, typeof v === "string" && step5Text.includes(v));
}
// …and the type changes, in the engine's words, with the line under Will change.
const step5Flat = step5Text.replace(/\s*\n\s*/g, " ");
for (const [k, v] of Object.entries(retypeNotes)) {
  t(`step 5 quotes the type-change note for ${k}: ${v}`, typeof v === "string" && step5Flat.includes(v));
}
t(`step 5 quotes the retype line: ${retypeLineText}`, typeof retypeLineText === "string" && step5Flat.includes(retypeLineText));
t("step 5 says a type change waits for Save", step5Flat.includes("Nothing changes until you press Save."));
t("step 5 says a fraction makes a text question", step5Flat.includes('A fraction such as "3/4" makes a text question'));
t("step 5 says a numeric or text question that still has options loses them", step5Flat.includes("still has options") && step5Flat.includes("loses them too"));
// A fraction makes a text question only where the type changes anyway. On
// real options it is a conflict, and on a numeric question too: the exam
// screen's number box takes no slash, so such a key could never be given.
const fracOnOptions = reason(q({}), "3/4");
const fracOnNumeric = valueFor(q({ answer_type: "numeric", options: [] }), makeEntry(1, "3/4", null));
t("engine: a fraction on real options is a conflict", typeof fracOnOptions === "string" && fracOnOptions.startsWith('key says "3/4"'), String(fracOnOptions));
t("engine: a fraction on a numeric question is a conflict (the number box cannot take it)", fracOnNumeric.ok === false && fracOnNumeric.reason === 'key says "3/4", but a numeric question cannot take a fraction', JSON.stringify(fracOnNumeric));
t("step 5 says a fraction on a numeric question or on real options goes under Need a look", step5Flat.includes("on a numeric question, or on a question with real options, a fraction goes under Need a look"));
t("step 5 does not tell the creator a numeric question saves the fraction", !step5Flat.includes('saves "3/4" as it is'));
t("step 5 says a fraction scores only as typed", step5Flat.includes("Students then score only by typing 3/4 as the key shows it; 0.75 is marked wrong."));
t("step 5 says empty option boxes count as leftover options", step5Flat.includes("even empty ones, loses them too"));
t("step 5 says real options for the option-number rule", step5Flat.includes("numeric or text question that has real options"));
t("the table has the fraction-on-numeric row", needBlock.includes(`'${reasons.fractionOnNumeric}'`), String(reasons.fractionOnNumeric));
t("engine: blank option slots on a numeric question are removed", valueFor(q({ answer_type: "numeric", options: ["", "", "", ""] }), makeEntry(1, "34", null)).retype?.clearOptions === true);
const fRowStart = needBlock.indexOf(`'key says "F", but this question has 4 options'`);
const fRow = fRowStart >= 0 ? needBlock.slice(fRowStart, needBlock.indexOf("],", fRowStart)) : "";
t("the F row of the table says a fraction lands there too", /fraction/.test(fRow), fRow);
// An option NUMBER (a digit 1 to 9) on a numeric question that has options
// makes it single-choice, not only a letter.
t("engine: an option number on a numeric question with options makes it single-choice", valueFor(q({ answer_type: "numeric" }), makeEntry(1, "2", null)).retype?.to === "single");
t("step 5 names option numbers, not only letters", step5Flat.includes("An option number or letter on a numeric or text question"));
t("step 5 no longer says only an option letter", !step5Flat.includes("An option letter on a numeric or text question"));
t("step 5 no longer tells the creator to change the type by hand", !step5Flat.includes("set its Question Type to Multiple Choice (Multiple)"));
// …and every left-hand text of that table is something the engine really prints.
const realLines = [...Object.values(reasons), ...Object.values(groupLines), sectionNote].filter((x) => typeof x === "string");
const says = [...needBlock.matchAll(/^\s*\[\s*\n?\s*(["'])(.+?)\1,/gm)].map((m) => m[2]);
t("needALookRows has rows", says.length >= 10, String(says.length));
for (const s of says) t(`needALookRows row is real: ${s}`, realLines.some((l) => l.startsWith(s)));

// Every conflict reason valueFor can give, over a grid of question shapes and
// key values, matches a row of the table (quoted values and numbers may differ).
const shapes = [
  q({}),
  q({ answer_type: "multi" }),
  q({ options: SENTINELS }),
  q({ options: ["", "", "", ""] }),
  q({ options: ["<p>a</p>", "<p>b</p>", "<p>c</p>", ""] }),
  q({ answer_type: "numeric", options: [] }),
  q({ answer_type: "numeric" }),
  q({ answer_type: "text", options: [] }),
  q({ answer_type: "text" }),
  q({ answer_type: null }),
  q({ options: [] }),
  q({ answer_type: "numeric", options: SENTINELS }),
  q({ answer_type: "text", options: SENTINELS }),
];
const raws = ["Bonus", "Dropped", "x^2", "F", "(b)", "b", "2", "(4)", "4", "2035", "0.5", "-3", "1,3", "1,5", "a,c", "34", "3/4", "(c) or (d)", "Ans: (b)"];
const allReasons = new Set();
for (const sh of shapes) for (const raw of raws) {
  const v = valueFor(sh, makeEntry(1, raw, null));
  if (!v.ok && !v.blank) allReasons.add(v.reason);
}
const rowPattern = (s) =>
  new RegExp(
    "^" +
      s
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replace(/"[^"]*"/g, '"[^"]*"')
        .replace(/\d+/g, "\\d+") +
      "$",
  );
const rowPatterns = says.map(rowPattern);
t("the grid finds several reasons", allReasons.size >= 8, [...allReasons].join(" | "));
for (const r of allReasons) t(`a table row explains: ${r}`, rowPatterns.some((re) => re.test(r)));
t("the grid meets the fraction on real options", allReasons.has('key says "3/4", but this question has 4 options'), [...allReasons].join(" | "));
t("the grid meets every conflict valueFor writes", ["key gives two answers", "has no options yet", "type is not set", "is empty", "with no options", "but this is a numeric question", "cannot take a fraction", "options"].every((w) => [...allReasons].some((r) => r.includes(w))));

// Fixing errors: every "What you see" cell is the start of a real message.
const fixing = page.slice(page.indexOf('id="fixing-errors"'), page.indexOf('id="faq"'));
const cells = [...fixing.matchAll(/<tr className="border-t[^"]*">\s*<td className="py-3 px-4">\s*([^<{]+?)\s*<\/td>/g)].map((m) =>
  m[1].replace(/\s+/g, " "),
);
const realMessages = [
  ...Object.values(JSON_MESSAGES),
  RESTART_NO_HEADINGS_ERROR,
  reasons.tooFar,
  ...lines,
];
t("fixing errors has rows", cells.length >= 6, String(cells.length));
for (const c of cells) t(`fixing row is a real message: ${c}`, realMessages.some((m) => typeof m === "string" && m.startsWith(c)));
for (const [code_, msg] of Object.entries(JSON_MESSAGES)) {
  const first = msg.slice(0, msg.indexOf(".") > 0 ? msg.indexOf(".") : msg.length);
  t(`fixing errors covers ${code_}`, cells.some((c) => first.startsWith(c) || c.startsWith(first)));
}
t("fixing errors covers the restart error", cells.some((c) => RESTART_NO_HEADINGS_ERROR.startsWith(c)));
t("fixing errors covers a letter past the options", cells.some((c) => reasons.tooFar === c));
t("fixing errors no longer calls a too-big number an error", !cells.some((c) => /2035/.test(c)));
const fixingFlat = fixing.replace(/\s*\n\s*/g, " ");
const fCellAt = fixingFlat.indexOf('key says "F", but this question has 4 options');
const fWhat = fCellAt >= 0 ? fixingFlat.slice(fCellAt, fixingFlat.indexOf("</tr>", fCellAt)) : "";
t("fixing errors: the F row does not promise every number past the options is no error (a fraction is one)", /fraction/.test(fWhat) && !/A number the options cannot hold/.test(fWhat), fWhat);

// The questions part no longer promises that options never change.
const faq = page.slice(page.indexOf('id="faq"'));
const faqFlat = faq.replace(/\s*\n\s*/g, " ");
t("FAQ no longer says only the answers change", !/No\. Only the answers change\./.test(faqFlat));
t("FAQ says a numeric or text question loses its options", /loses its options/.test(faqFlat));
t("FAQ undo: options do not come back with an old key", /does not bring (its|the) options back/.test(faqFlat));
// An old key does not undo a change of type: "1" on the question that became
// multiple-answer keeps it multiple-answer with one correct option.
const undoMulti = valueFor(q({ answer_type: "multi" }), makeEntry(1, "1", null));
t("engine: an old one-option key on a question that became multiple-answer keeps it multiple-answer", undoMulti.ok === true && !undoMulti.retype, JSON.stringify(undoMulti));
t("FAQ undo: an old key does not promise to change a type back", /not change (its|the) type back/.test(faqFlat), faqFlat.slice(faqFlat.indexOf("Can I undo"), faqFlat.indexOf("Can I undo") + 400));
const freshness = read("src/lib/instructionFreshness.js");
const typedSaver = examDetail.slice(examDetail.indexOf("const saveAnswerKeyAnswerWithType"), examDetail.indexOf("JSON Upload commit handler"));
t("the type-change save flags the instructions", typedSaver.includes("markInstructionsUnreviewed(exam.id)"));
t('the flag shows as "Worth a check."', freshness.includes('headline: "Worth a check."'));
t('FAQ: a type change can bring up "Worth a check." on the instructions', faqFlat.includes('"Worth a check."'));
// Where the notice shows: at the top of the Exam Details card, above its
// collapse (a collapsed card shows no instructions to sit "next to").
const detailsTitleAt = examDetail.indexOf('<CardTitle className="text-sm font-bold">Exam Details</CardTitle>');
const noticeAt = detailsTitleAt >= 0 ? examDetail.indexOf("{instructionNotice && (", detailsTitleAt) : -1;
const collapseAt = noticeAt >= 0 ? examDetail.indexOf("{!isExamDetailsCollapsed && (", noticeAt) : -1;
t("ExamDetail draws the notice at the top of Exam Details, above the collapse", detailsTitleAt >= 0 && noticeAt > detailsTitleAt && noticeAt - detailsTitleAt < 2500 && collapseAt > noticeAt);
t('FAQ says where "Worth a check." shows: at the top of Exam Details', faqFlat.includes("at the top of Exam Details"));
t("FAQ: the notice follows options going too, not only a type change", !faqFlat.includes("After a type change, your paper may show"));
t("step 5 names the text change (the owner's text based)", step5Flat.includes("text question"));
t("step 5 warns that a key that does not match the paper can remove real options", /does not match your paper/.test(step5Flat) && step5Flat.includes("press <strong>Back</strong>"));
t("step 5 does not call notes unsaved", !step5Flat.includes("They are not saved either"));
// Need a look rows are not saved, so the Save paragraph must not say every answer
// in the key replaces the stored one.
t("step 5: Save writes the answers under Will change, not every answer in the key", !step5Flat.includes("Every answer in the key replaces") && step5Flat.includes("Each answer under Will change replaces the one stored in your paper"));
t("dialog back button is Back", dlgCode.includes(">\n              Back\n            </Button>") || /\n\s*Back\n\s*<\/Button>/.test(dlgCode));

// The format section explains every kind of value the sample shows.
const fmt = page.slice(page.indexOf('id="json-format"'), page.indexOf('id="fixing-errors"'));
t("format: a word such as Bonus", fmt.includes('"Bonus"'));
t("format: a negative number", fmt.includes('"-3"'));
const fmtFlat = fmt.replace(/\s*\n\s*/g, " ");
t("format: a word on a Manual entry needed question becomes a text answer", /Manual entry needed[^.]*text question/.test(fmtFlat));
t("format: Bonus is never saved", /never saved/.test(fmtFlat));
// A word is saved only on a text question or an import placeholder; a choice
// question with no options yet refuses it too, so the bullet must not list only
// "real options or a numeric question".
t("engine: a word on a choice question with no options yet is not saved", valueFor(q({ options: ["", "", "", ""] }), makeEntry(1, "x^2", null)).ok === false);
t("engine: a word on a text question is saved", valueFor(q({ answer_type: "text", options: [] }), makeEntry(1, "x^2", null)).ok === true);
t("format: a word is saved on a text question, and not on any other question but a Manual entry needed one", fmtFlat.includes("It is saved on a text question") && fmtFlat.includes("On any other question a word is not saved"));
// …which is what the engine does.
t("engine: a word on a placeholder is a text answer", valueFor(q({ options: SENTINELS }), makeEntry(1, "x^2", null)).retype?.to === "text");
t("engine: Bonus on a placeholder is not saved", valueFor(q({ options: SENTINELS }), makeEntry(1, "Bonus", null)).ok === false);
t("engine: Bonus on a text question is not saved", valueFor(q({ answer_type: "text", options: [] }), makeEntry(1, "Bonus", null)).ok === false);

// The docs no longer promise the import never touches a question or an option.
const docs = read("docs/answer-key-import.md");
t("docs: no 'never a question, an option'", !docs.includes("never a question, an option"));
t("docs: type-change rows save through saveAnswerKeyAnswerWithType", docs.includes("saveAnswerKeyAnswerWithType"));
t("docs: no 'option answers landing on numeric questions'", !docs.includes("option answers landing on numeric questions"));
const lineUpBullet = docs.split("\n- ").find((b) => b.includes("does not line up")) ?? "";
t(
  "docs: the line-up bullet warns a shifted key removes real options",
  /options are\s+removed/.test(lineUpBullet) && /Do not save/.test(lineUpBullet) && /does not bring\s+them back/.test(lineUpBullet),
  lineUpBullet,
);
const docsFlat = docs.replace(/\s*\n\s*/g, " ");
t("docs: no stale 'a numeric question that already stores a fraction is left as it was'", !docsFlat.includes("already stores a fraction is left as it was"));
t("docs: a fraction on a numeric question is a conflict", typeof reasons.fractionOnNumeric === "string" && docsFlat.includes(reasons.fractionOnNumeric), String(reasons.fractionOnNumeric));
t("docs: no stale 'saves \"3/4\" as printed'", !docsFlat.includes('saves "3/4" as printed'));
const emptyOptionsNote = note(q({ answer_type: "numeric", options: ["", "", "", ""] }), "34");
t("engine: the empty-options note", emptyOptionsNote === "its 4 empty options are removed; a numeric question has no options", String(emptyOptionsNote));
t("docs: blank option slots count as leftovers, with the engine's whole note", docsFlat.includes("blank slots") && typeof emptyOptionsNote === "string" && docsFlat.includes(emptyOptionsNote));
// The sentinel rule: on a numeric question that still holds the import's two
// options, "2" is the number 2 and they go; a letter, a word or a list stays a
// conflict, so "any value" would be wrong.
const onNumPH = (raw) => valueFor(q({ answer_type: "numeric", options: SENTINELS }), makeEntry(1, raw, null));
t("engine: 2 on a numeric question holding the import's two options is the number 2, and they go", onNumPH("2").ok === true && onNumPH("2").value === "2" && onNumPH("2").retype?.clearOptions === true, JSON.stringify(onNumPH("2")));
t("engine: a letter, a word and a list there are conflicts", ["b", "x^2", "1,3"].every((r) => onNumPH(r).ok === false));
t("docs: the sentinel rule does not say any value removes them", !docsFlat.includes("behaves the same for any value"));
t("docs: quote the sentinel note on a numeric question", typeof onNumPH("2").note === "string" && docsFlat.includes(onNumPH("2").note), String(onNumPH("2").note));
// An option number in range on a numeric question with real leftover options
// picks that option; only OTHER numbers keep it numeric.
t("docs: leftovers: a number is not said to keep the numeric type when it can be an option number", !docsFlat.includes("A number from the key on such a numeric row"));
// …and the conflicts that stay on a numeric row with filled options, as the engine gives them.
const on3e = (type, raw) => valueFor(q({ answer_type: type, options: ["<p>a</p>", "<p>b</p>", "<p>c</p>", ""] }), makeEntry(1, raw, null));
for (const type of ["numeric", "text"]) {
  t(`engine: on a ${type} row with filled options, a letter past them, a list past them and a number naming an empty option are conflicts`, ["F", "1,5", "4"].every((r) => on3e(type, r).ok === false), JSON.stringify(["F", "1,5", "4"].map((r) => on3e(type, r))));
}
t("docs: name those conflicts, on numeric and text rows", docsFlat.includes("On a numeric or text row with filled options, a letter past them, a list naming one past them, or a number naming an empty option stays a conflict"));
// The import prompt still writes the two options today, so the docs must not
// date the end of that.
const extractionPromptSrc = read("src/lib/extractionPrompt.js");
const importStillWritesSentinels = extractionPromptSrc.includes('"[Manual entry needed — unsupported type in v1]"');
t("docs: no end date for the placeholder import while the import prompt still writes the two options", !(importStillWritesSentinels && docsFlat.includes("until 2026-12-17")));
t("docs: real options for the option-number rule", docsFlat.includes("has real options (not the import's two sentinel strings)"));
t("docs: a fraction on real options is a conflict, named with the fraction rule", /fraction[^.]*real options[^.]*Need a look/.test(docsFlat));
t("docs: a word on a numeric question with leftover options is not said to keep the type", !docsFlat.includes("A number or a word from the key on such a row keeps the type"));
t('docs: the "Need a look" footer sentence, as the dialog prints it', typeof needALookFooter === "string" && docsFlat.includes(needALookFooter));
t("docs: the type-change save flags the instructions", docsFlat.includes("markInstructionsUnreviewed") && docsFlat.includes("Worth a check."));
t("docs: twins first", /twins first/i.test(docsFlat));
t("docs: an option number on a typed question with options", docsFlat.includes("an option number (1 to 9) or letter on a numeric or text question"));
t("docs: the first paragraph says a numeric or text question loses its options", /loses its options/.test(docs.split("\n\n")[1] ?? ""));

// The sample parses with the engine: 3 groups x 5 entries
const { ANSWER_KEY_SAMPLE_JSON } = await import(pathToFileURL(join(root, "src/lib/answerKeyImport/jsonPrompt.js")).href);
const r = parseAnswerKeyJson(ANSWER_KEY_SAMPLE_JSON);
t("sample parses", r.ok === true, JSON.stringify(r));
if (r.ok) {
  t("sample: 3 groups", r.doc.groups.length === 3);
  t("sample: 5 entries each", r.doc.groups.every((g) => g.entries.length === 5));
  const kinds = new Set(r.doc.groups.flatMap((g) => g.entries.map((e) => e.kind)));
  t("sample: every kind of value", ["option", "number", "text", "blank"].every((k) => kinds.has(k)), [...kinds].join(","));
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
