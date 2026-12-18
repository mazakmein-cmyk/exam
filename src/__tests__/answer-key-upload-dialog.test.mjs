/**
 * ANSWER KEY — "UPLOAD KEY": STATIC PINS
 *
 * Run with: node src/__tests__/answer-key-upload-dialog.test.mjs
 *
 * The flow test (answer-key-upload-flow.test.mjs) drives the dialog in jsdom.
 * This one pins what a walk cannot see, by reading the source:
 *
 *  - who sees what: "Upload key" only inside a canEdit branch, the screenshot
 *    card only behind canUploadScreenshot (the AI grant), the JSON card
 *    always; ExamDetail hands the grant over as canUploadScreenshot.
 *  - one engine: the dialog imports the reading and matching from
 *    @/lib/answerKeyImport and never grows a copy of them.
 *  - the names that must agree across files: the guide path, the function
 *    name = its folder under supabase/functions.
 *  - the UI traps this app has already fallen into: bg-[hsl()]/N classes that
 *    make no CSS, font-mono (JetBrains Mono is not loaded), typed ✓ ✗ → glyphs.
 *  - "do not touch any other flow": the whole-exam JSON upload, its parser and
 *    the AI PDF import function are byte-identical to the last commit.
 *
 * Files on disk are CRLF on this checkout; every read is normalised.
 */

import { execFileSync } from "child_process";
import { existsSync, readFileSync } from "fs";
import { createRequire } from "module";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (p) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (err) {
    failed++;
    console.log(`FAIL  ${name}\n      ${err.message}`);
  }
}
function ok(value, msg) {
  if (!value) throw new Error(msg || "expected truthy");
}

const dialog = read("src/components/AnswerKeyDialog.tsx");
const client = read("src/lib/answerKeyImport/client.ts");
const index = read("src/lib/answerKeyImport/index.ts");
const examDetail = read("src/pages/ExamDetail.tsx");

/** True when the committed (HEAD) copy of `path` exists and contains `needle`. */
function headHas(path, needle) {
  try {
    const head = execFileSync("git", ["show", `HEAD:${path}`], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return needle === "" || head.replace(/\r\n/g, "\n").includes(needle);
  } catch {
    return false;
  }
}
/** The feature is committed once HEAD has its client file. */
const FEATURE_COMMITTED = headHas("src/lib/answerKeyImport/client.ts", "");

/** The source between `start` and the first `end` after it. */
function between(src, start, end) {
  const i = src.indexOf(start);
  if (i < 0) throw new Error(`anchor not found: ${start}`);
  const j = src.indexOf(end, i + start.length);
  if (j < 0) throw new Error(`end anchor not found after ${start}: ${end}`);
  return src.slice(i, j + end.length);
}
/** The JSX region of the dialog's render functions for the upload views. */
const uploadViews = between(dialog, "const renderUploadView = () => (", "\n  return (\n    <Dialog");

console.log("\n--- who sees what ---");

test("the Upload key button exists once, inside a {canUpload && (…)} branch (canEdit AND a save path)", () => {
  const count = dialog.split(">Upload key<").length - 1 + (dialog.split("\n                Upload key\n").length - 1);
  ok(count === 1, `expected one "Upload key" label, found ${count}`);
  ok(
    dialog.includes('const canUpload = canEdit && typeof onSaveAnswer === "function" && typeof onSaveAnswerWithType === "function";'),
    "canUpload needs canEdit and both savers (a Save that cannot write a type change is never offered)",
  );
  const branch = between(dialog, "{canUpload && (\n              <Button", "</Button>\n            )}");
  ok(branch.includes("Upload key"), "the label sits in the canEdit branch");
  ok(branch.includes("onClick={openUpload}"), "the branch's button opens the upload view");
  ok(branch.includes('title="Replace the answers with a screenshot of the key or a JSON file"'), "title");
  ok(branch.includes("<Upload "), "the Upload icon");
});

test("the upload views exist only while the key is editable", () => {
  ok(dialog.includes('const activeView: View = canUpload ? view : "grid";'), "activeView falls back to the grid");
  ok(dialog.includes('const uploadMode = activeView !== "grid"'), "the views are chosen from activeView");
  ok(dialog.includes("if (!file || !canUploadScreenshot || !canUpload) return;"), "an image is refused without the grant or edit");
});

test("Card A (Screenshot or photo) sits behind canUploadScreenshot; Card B (JSON) does not", () => {
  const cardA = between(uploadViews, "{canUploadScreenshot ? (", "Tip: ChatGPT can read a screenshot of the key too; the steps show how.");
  ok(cardA.includes("Screenshot or photo"), "Card A title inside the grant branch");
  ok(cardA.includes('accept="image/png,image/jpeg,image/webp"'), "the image input is inside the grant branch");
  ok(cardA.includes("or drop it here · or press Ctrl+V to paste a screenshot"), "drop zone line");
  const afterA = uploadViews.slice(uploadViews.indexOf("Tip: ChatGPT can read a screenshot"));
  ok(afterA.includes("JSON from ChatGPT"), "Card B comes after the grant branch closes");
  ok(!cardA.includes("JSON from ChatGPT"), "Card B is not inside the grant branch");
  ok(dialog.indexOf("Screenshot or photo") === dialog.lastIndexOf("Screenshot or photo"), "Card A appears once");
  ok(dialog.includes("if (activeView !== \"upload\" || !canUploadScreenshot) return;"), "Ctrl+V needs the grant too");
});

/** The committed copy of a file, CRLF normalised; null when there is none. */
function headText(path) {
  try {
    return execFileSync("git", ["show", `HEAD:${path}`], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).replace(
      /\r\n/g,
      "\n",
    );
  } catch {
    return null;
  }
}

test("ExamDetail hands the grant and both savers to the AnswerKeyDialog; the chip-click saver is untouched", () => {
  const el = between(examDetail, "<AnswerKeyDialog", "/>\n      )}");
  ok(el.includes("canUploadScreenshot={canUseAiImport}"), "the grant is handed over");
  ok(el.includes("onSaveAnswer={saveAnswerKeyAnswer}"), "the same save path as a chip click");
  ok(el.includes("onSaveAnswerWithType={saveAnswerKeyAnswerWithType}"), "the typed saver for rows that change type");
  ok(examDetail.split("canUploadScreenshot").length - 1 === 1, "one mention in ExamDetail");
  const head = headText("src/pages/ExamDetail.tsx");
  ok(head, "HEAD copy of ExamDetail");
  // The saver a chip click uses must read exactly as it did before this feature.
  const chipSaver = (src) => between(src, "  const saveAnswerKeyAnswer = async (", "\n  };\n");
  ok(chipSaver(examDetail) === chipSaver(head), "saveAnswerKeyAnswer is byte-identical to HEAD");
  // Once the owner commits the feature, HEAD holds it (and later unrelated
  // ExamDetail edits are not this feature's business): the exact check
  // applies only while HEAD lacks it — then the file differs from HEAD by the
  // two prop lines and the new function only.
  if (headHas("src/pages/ExamDetail.tsx", "canUploadScreenshot={canUseAiImport}")) return;
  const typedSaver = between(examDetail, '  /**\n   * "Upload key" only:', "\n  };\n\n");
  // The import session's two lines (lib/typeInQuestions.js in commitJson's
  // twin payload, pinned by import-type-in-questions.test.mjs) are taken off
  // both sides, so this check holds whichever of the two lands in HEAD first.
  const withoutTwinLines = (src) =>
    src
      .replace('import { optionsForTwin } from "@/lib/typeInQuestions.js";\n', "")
      .replace("options: optionsForTwin(primaryQ?.answer_type, aq.options),", "options: aq.options,");
  const stripped = withoutTwinLines(examDetail)
    .replace(typedSaver, "")
    .replace("          onSaveAnswerWithType={saveAnswerKeyAnswerWithType}\n", "")
    .replace("          canUploadScreenshot={canUseAiImport}\n", "");
  ok(
    stripped === withoutTwinLines(head),
    "ExamDetail must differ from HEAD by the two prop lines and saveAnswerKeyAnswerWithType only (the import session's two typeInQuestions lines aside)",
  );
});

test("saveAnswerKeyAnswerWithType writes the type with the answer, drops the options when typed, and reaches the twins", () => {
  const fn = between(examDetail, "  const saveAnswerKeyAnswerWithType = async (", "\n  };\n");
  ok(fn.includes('answerType: "single" | "multi" | "numeric" | "text"'), "the four types");
  ok(fn.includes("const patch: Record<string, any> = { correct_answer: value, answer_type: answerType };"), "answer and type in one patch");
  ok(fn.includes("if (clearOptions) {\n      patch.options = null;"), "options cleared when the answer is typed now");
  ok(fn.includes('if (await tableHasColumn("parsed_questions", "option_image_urls")) patch.option_image_urls = null;'), "option images too, where the column exists");
  ok(fn.includes(".update(patch)\n        .eq(\"question_group_id\", questionGroupId)\n        .neq(\"id\", questionId)"), "the same patch to the twins");
  ok(fn.includes("if (isMultiLang && questionGroupId) {"), "twins only on a multi-language paper");
  ok(fn.includes("setQuestions((prev) => prev.map((x) => (x.id === questionId ? data : x)));"), "the page's list is updated from the saved row");
});

test("the dialog routes a row that changes type through onSaveAnswerWithType and shows the change", () => {
  const props = between(dialog, "  onSaveAnswerWithType?: (", "  ) => Promise<");
  ok(props.includes("answerType: AnswerType,") && props.includes("clearOptions: boolean,"), "the prop's signature");
  const save = between(dialog, "const saveRow = (row: PlanRow) => {", "\n    };");
  ok(save.includes("row.retype\n        ? onSaveAnswerWithType(id, groupId, value, row.retype.to, row.retype.clearOptions)\n        : onSaveAnswer(id, groupId, value)"), "retype rows go through the typed saver, the rest through the chip saver");
  ok(dialog.includes("if (!plan || !onSaveAnswer || !onSaveAnswerWithType) return;"), "Save needs both savers");
  const saved = between(dialog, "onSaved: (row: PlanRow, updated: any) => {", "\n      },");
  ok(saved.includes("patch.answer_type = typeof saved?.answer_type === \"string\" ? saved.answer_type : row.retype.to;"), "the grid learns the new type");
  ok(saved.includes("patch.options = saved && \"options\" in saved ? saved.options : null;"), "…and the cleared options");
  ok(uploadViews.includes('data-testid="answer-key-retype-line"'), "the line under Will change");
  ok(uploadViews.includes("{retypeLine(plan)}"), "…comes from the engine");
  const imp = between(dialog, "import {\n  ANSWER_KEY_JSON_GUIDE_PATH,", '} from "@/lib/answerKeyImport";');
  ok(imp.includes("retypeLine,") && imp.includes("type AnswerType,"), "imported from the index");
});

console.log("\n--- one engine ---");

test("the dialog imports the reading and matching from @/lib/answerKeyImport", () => {
  const imp = between(dialog, "import {\n  ANSWER_KEY_JSON_GUIDE_PATH,", '} from "@/lib/answerKeyImport";');
  for (const name of ["parseAnswerKeyJson", "planAnswerKey", "summaryLine", "problemLines", "applyAnswerKeyPlan", "prepareImage", "extractAnswerKeyFromImage", "examHints"]) {
    ok(imp.includes(name), `imports ${name}`);
  }
});

test("the dialog never re-implements parsing or planning", () => {
  for (const banned of [
    "JSON.parse(",
    "jsonrepair",
    "function parseAnswerKeyJson",
    "function planAnswerKey",
    "function valueFor",
    "function parseAnswerValue",
    "<<<ANSWER_KEY_START>>>",
    "functions.invoke",
    "answer-key-extract\"",
  ]) {
    ok(!dialog.includes(banned), `the dialog must not contain ${banned}`);
  }
  ok(!/from "@\/lib\/answerKeyImport\/(keyDoc|keyMatch)/.test(dialog), "imports go through the index");
});

test("index.ts re-exports the engine and the client; client.ts uses the engine's reader", () => {
  for (const name of ["parseAnswerKeyJson", "keyDocFromExtract", "planAnswerKey", "summaryLine", "problemLines", "compactRanges"]) {
    ok(index.includes(name), `index re-exports ${name}`);
  }
  ok(index.includes('from "./client"'), "index re-exports client.ts");
  ok(client.includes('import { keyDocFromExtract, countEntries } from "./keyDoc.js";'), "client reads the reply with keyDoc.js");
  ok(!client.includes("function keyDocFromExtract") && !client.includes("function parseAnswerValue"), "no copy in the client");
});

console.log("\n--- names that must agree ---");

test("the guide link uses ANSWER_KEY_JSON_GUIDE_PATH = /answer-key-json-guide", () => {
  ok(client.includes('export const ANSWER_KEY_JSON_GUIDE_PATH = "/answer-key-json-guide";'), "constant");
  const link = between(uploadViews, "<a\n", "</a>");
  ok(link.includes("href={ANSWER_KEY_JSON_GUIDE_PATH}"), "the link uses the constant");
  ok(link.includes('target="_blank"') && link.includes('rel="noopener noreferrer"'), "opens in a new tab safely");
  ok(link.includes("Get the prompt and the steps"), "link text");
});

test("ANSWER_KEY_EXTRACT_FUNCTION names the folder supabase/functions/answer-key-extract", () => {
  const m = /export const ANSWER_KEY_EXTRACT_FUNCTION = "([^"]+)";/.exec(client);
  ok(m, "constant present");
  ok(m[1] === "answer-key-extract", `name ${m[1]}`);
  ok(existsSync(join(ROOT, "supabase/functions", m[1])), `supabase/functions/${m[1]} must exist`);
  ok(client.includes("supabase.functions.invoke(ANSWER_KEY_EXTRACT_FUNCTION, { body })"), "the client invokes it by the constant");
  ok(client.includes("image: image.base64, mime: image.mime"), "body { image, mime }");
});

console.log("\n--- the copy ---");

test("§7 and §7.4 copy is in place, word for word", () => {
  const all = dialog + "\n" + client;
  const flat = all.replace(/\s*\n\s*/g, " ");
  for (const line of [
    "Upload the answer key",
    "Back to the key",
    "The answers you upload replace the ones in this paper. You check a summary first; nothing is saved until you press Save.",
    "A picture of the printed answer key, like the ANSWER KEYS grid at the end of a paper. AI reads the numbers; you check them before saving.",
    "If the numbering starts again in each section, include the section headings in the picture.",
    "Choose image",
    "Give ChatGPT (or any AI) our prompt and the answer key; paste its JSON here.",
    "Read JSON",
    "Choose file",
    "Reading the answer key…",
    "AI usually takes 5 to 20 seconds.",
    "Check before saving",
    "Need a look",
    "Will change (",
    "Already the same (",
    "answers already match the key and are left as they are.",
    "Nothing to save",
    "Save the remaining ",
    "then it stopped:",
    "The saved answers stay. Press Save again for the rest.",
    'title: "Answer key updated"',
    "AI reading is not switched on for your account. Use the JSON way instead.",
    "The screenshot reader is not set up on this site yet. Use the JSON way, or tell the MockSetu admin (function answer-key-extract).",
    "No answer key was found in this picture. Try a clearer screenshot that shows the question numbers and the answers.",
    "Your session has expired. Sign in again.",
    "Could not read the picture. Try again in a moment.",
    "Could not read this image. Use a PNG or JPG screenshot.",
  ]) {
    ok(flat.includes(line), `missing copy: ${line}`);
  }
  ok(dialog.includes('accept=".json,application/json,text/plain"'), "JSON file picker accepts .json and text");
});

test("no jargon and no em-dash in the new copy", () => {
  const strings = [...uploadViews.matchAll(/>([^<>{}]+)</g)].map((m) => m[1].trim()).filter(Boolean);
  const quoted = [...uploadViews.matchAll(/"([^"\n]{12,})"/g)].map((m) => m[1]);
  for (const s of [...strings, ...quoted]) {
    ok(!/\b(engine|parse|parser|schema|payload)\b/i.test(s), `jargon in "${s}"`);
    ok(!s.includes("—") || s === "—", `em-dash in "${s}"`);
  }
});

console.log("\n--- traps this app has fallen into ---");

test("no bg-[hsl(…)]/N classes in the dialog (they make no CSS here)", () => {
  ok(!/bg-\[hsl\([^\]]*\]\/\d/.test(dialog), "bg-[hsl()]/N found");
});

test("no font-mono in the new views (JetBrains Mono is not loaded)", () => {
  ok(!uploadViews.includes("font-mono"), "font-mono in the upload views");
  ok(!dialog.includes("font-mono"), "font-mono anywhere in the dialog");
});

test("no typed ✓ ✗ → in the dialog's JSX text; the arrow is lucide's ArrowRight", () => {
  const jsxText = [...dialog.matchAll(/>([^<>{}]*)</g)].map((m) => m[1]).join(" ");
  for (const glyph of ["✓", "✗", "→", "✔", "✘"]) ok(!jsxText.includes(glyph), `typed ${glyph} in JSX text`);
  ok(uploadViews.includes("<ArrowRight "), "ArrowRight icon in the review chips");
  ok(!/["'`][^"'`\n]*[✓✗][^"'`\n]*["'`]/.test(uploadViews), "no ✓ ✗ in strings either");
});

test("the dialog keeps transition-none and the review footer is sticky with a background", () => {
  ok(dialog.includes('className="max-w-3xl max-h-[85vh] overflow-y-auto transition-none"'), "DialogContent classes kept");
  const footer = between(uploadViews, '<div className="sticky', '">');
  ok(footer.includes("bg-background") && footer.includes("border-t") && footer.includes("-mb-6"), footer);
});

test("new hover colours only apply on devices that hover", () => {
  const hovers = [...uploadViews.matchAll(/(\S*)hover:(\S+)/g)].map((m) => m[0]);
  for (const h of hovers) ok(h.includes("[@media(hover:hover)]:hover:"), `hover without the media guard: ${h}`);
});

console.log("\n--- do not touch any other flow ---");

// src/services/jsonImportParser.ts is being changed by another feature the
// same night (type-in questions imported as real numeric/text rows,
// 2026-12-17), so byte-identity with HEAD can no longer prove this feature
// left it alone. What can: nothing of the answer-key feature reaches into it.
test("src/services/jsonImportParser.ts holds nothing of the answer-key feature", () => {
  const src = read("src/services/jsonImportParser.ts");
  for (const needle of ["answerKeyImport", "AnswerKeyDialog", "answer-key-extract", "planAnswerKey", "keyMatch", "keyDoc", "Upload key", "onSaveAnswerWithType", "retype"]) {
    ok(!src.includes(needle), `jsonImportParser.ts mentions ${needle}`);
  }
});

for (const path of [
  "src/components/JsonUploadDialog.tsx",
  "supabase/functions/ai-pdf-import",
]) {
  test(`${path} is byte-identical to HEAD${FEATURE_COMMITTED ? " (skipped: the feature is committed)" : ""}`, () => {
    // After the commit, HEAD is no longer "before this feature" and a later,
    // unrelated fix to these files must not turn this suite red.
    if (FEATURE_COMMITTED) return;
    try {
      execFileSync("git", ["diff", "--quiet", "HEAD", "--", path], { cwd: ROOT, stdio: "ignore" });
    } catch (e) {
      throw new Error(`${path} differs from HEAD (git diff exit ${e.status})`);
    }
    const untracked = execFileSync("git", ["ls-files", "--others", "--exclude-standard", "--", path], { cwd: ROOT, encoding: "utf8" }).trim();
    ok(untracked === "", `new untracked files under ${path}: ${untracked}`);
  });
}

// ─── saveAnswerKeyAnswerWithType, run for real ───────────────────────────────
// The pins above read the function; this runs it. The function is lifted out
// of ExamDetail.tsx as written, compiled, and called against an in-memory
// supabase and the page state it closes over, so what it WRITES and what the
// page's editors hold afterwards are checked, not just what it says.
console.log("\n--- saveAnswerKeyAnswerWithType, run ---");

let esbuildTransform = null;
try {
  ({ transformSync: esbuildTransform } = createRequire(join(ROOT, "package.json"))("esbuild"));
} catch {}

async function testAsync(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (err) {
    failed++;
    console.log(`FAIL  ${name}\n      ${err.message}`);
  }
}

/** The page around the function: every name it may close over, recorded. */
function typedSaverPage({
  multiLang = true,
  hasImageColumn = true,
  editing = null,
  editorType = "single",
  inline = null,
  twinError = null,
  rowError = null,
  exam = { id: "exam-1" },
} = {}) {
  const log = { updates: [], editor: {}, inline: { id: inline, draft: "kept" }, questions: null, instructions: [], reviewEpoch: 0 };
  const rows = {
    q22: { id: "q22", answer_type: "single", options: ["a", "b", "c", "d"], option_image_urls: ["x.png", null, null, null], correct_answer: null, question_group_id: "g22" },
    q31: { id: "q31", answer_type: "numeric", options: ["<p>1</p>", "<p>2</p>", "<p>3</p>", "<p>4</p>"], option_image_urls: null, correct_answer: "7", question_group_id: null },
  };
  const supabase = {
    from(table) {
      ok(table === "parsed_questions", `table ${table}`);
      const op = { patch: null, filters: [] };
      const b = {
        update(patch) { op.patch = JSON.parse(JSON.stringify(patch)); log.updates.push(op); return b; },
        eq(col, val) { op.filters.push(["eq", col, val]); return b; },
        neq(col, val) { op.filters.push(["neq", col, val]); return b; },
        select() { return b; },
        async single() {
          const id = op.filters.find((f) => f[1] === "id")[2];
          if (rowError) return { data: null, error: { message: rowError } };
          Object.assign(rows[id], op.patch);
          return { data: { ...rows[id] }, error: null };
        },
        then(res, rej) {
          return Promise.resolve(twinError ? { error: { message: twinError } } : { error: null }).then(res, rej);
        },
      };
      return b;
    },
  };
  const env = {
    supabase,
    tableHasColumn: async (t, c) => t === "parsed_questions" && c === "option_image_urls" && hasImageColumn,
    isMultiLang: multiLang,
    // The page's list as it stood when Save was pressed (the rows' types BEFORE the save).
    questions: Object.values(rows).map((r) => ({ ...r })),
    setQuestions: (fn) => { log.questions = fn(Object.values(rows).map((r) => ({ ...r, stale: true }))); },
    editingQuestionId: editing,
    newQuestionType: editorType,
    setNewQuestionType: (v) => { log.editor.type = v; },
    setNewQuestionCorrect: (v) => { log.editor.correct = v; },
    setNewQuestionOptions: (v) => { log.editor.options = v; },
    setNewQuestionOptionImages: (v) => { log.editor.optionImages = v; },
    inlineAnswerQuestionId: inline,
    setInlineAnswerQuestionId: (v) => { log.inline.id = v; },
    setInlineAnswerDraft: (v) => { log.inline.draft = v; },
    exam,
    markInstructionsUnreviewed: (id) => { log.instructions.push(id); },
    setReviewEpoch: (fn) => { log.reviewEpoch = typeof fn === "function" ? fn(log.reviewEpoch) : fn; },
  };
  const src = between(examDetail, "  const saveAnswerKeyAnswerWithType = async (", "\n  };\n");
  const js = esbuildTransform(
    `function __make(env) {\n  const { ${Object.keys(env).join(", ")} } = env;\n${src}\n  return saveAnswerKeyAnswerWithType;\n}`,
    { loader: "ts" },
  ).code;
  const save = new Function(`${js}\nreturn __make;`)()(env);
  return { save, log, rows, env, src };
}

/**
 * espree + eslint-scope come with eslint. Without them the scope checks are
 * SKIPPED, like the run checks without esbuild: a missing dev tool must not
 * turn this suite red. Only "not installed" skips; any other error is thrown.
 */
function loadScopeTools(req = createRequire(join(ROOT, "package.json"))) {
  try {
    return { espree: req("espree"), scope: req("eslint-scope") };
  } catch (e) {
    if (e && e.code === "MODULE_NOT_FOUND") return null;
    throw e;
  }
}
const scopeTools = loadScopeTools();

/**
 * The names the function reads from outside itself, found by a real scope
 * analysis of the compiled function (espree + eslint-scope, both installed
 * with eslint). A name the harness does not provide would otherwise resolve
 * to a global at run time and fail only on the branch that reads it, or pass
 * where a global of that name happens to exist. Null when the tools are not
 * installed.
 */
function freeNames(src) {
  if (!scopeTools) return null;
  const { espree, scope } = scopeTools;
  const js = esbuildTransform(src, { loader: "ts" }).code;
  const ast = espree.parse(js, { ecmaVersion: 2022, sourceType: "module", range: true });
  const manager = scope.analyze(ast, { ecmaVersion: 2022, sourceType: "module" });
  const names = new Set();
  for (const ref of manager.globalScope.through) names.add(ref.identifier.name);
  // the module scope's unresolved references bubble up to the global scope too
  return names;
}
const JS_GLOBALS = new Set(["Array", "JSON", "Object", "Promise", "String", "Number", "Boolean", "Error", "undefined", "console", "Math", "Set", "Map"]);

if (!esbuildTransform) {
  console.log("  SKIP  esbuild is not installed; the run checks need it");
} else {
  await testAsync("a placeholder becomes numeric: type, answer, no options, no option images, in this row and its twins", async () => {
    const { save, log } = typedSaverPage();
    const data = await save("q22", "g22", "34", "numeric", true);
    ok(log.updates.length === 2, `two writes, got ${log.updates.length}`);
    const want = JSON.stringify({ correct_answer: "34", answer_type: "numeric", options: null, option_image_urls: null });
    const own = log.updates.find((u) => u.filters[0][1] === "id");
    const twins = log.updates.find((u) => u.filters[0][1] === "question_group_id");
    ok(own && JSON.stringify(own.patch) === want, `row patch ${JSON.stringify(own?.patch)}`);
    ok(JSON.stringify(own.filters) === JSON.stringify([["eq", "id", "q22"]]), "this row by id");
    ok(twins && JSON.stringify(twins.patch) === want, `twin patch ${JSON.stringify(twins?.patch)}`);
    ok(JSON.stringify(twins.filters) === JSON.stringify([["eq", "question_group_id", "g22"], ["neq", "id", "q22"]]), "the twins, not this row");
    ok(data.answer_type === "numeric" && data.options === null && data.correct_answer === "34", "returns the saved row");
    const q = log.questions.find((r) => r.id === "q22");
    ok(q && !q.stale && q.options === null, "the page's list holds the saved row");
  });

  await testAsync("no option_image_urls column: options cleared, the missing column never written", async () => {
    const { save, log } = typedSaverPage({ hasImageColumn: false });
    await save("q22", "g22", "34", "numeric", true);
    ok(log.updates.length === 2, "row and twins");
    for (const u of log.updates) ok(!("option_image_urls" in u.patch) && u.patch.options === null, JSON.stringify(u.patch));
  });

  await testAsync("a type change that keeps the options writes no options; one-language papers touch no twins", async () => {
    const { save, log } = typedSaverPage({ multiLang: false });
    await save("q31", null, "3", "single", false);
    ok(log.updates.length === 1, "one write");
    ok(JSON.stringify(log.updates[0].patch) === JSON.stringify({ correct_answer: "3", answer_type: "single" }), JSON.stringify(log.updates[0].patch));
  });

  await testAsync("a twin that fails to save is an error, and this row keeps its old type so the next upload plans it again", async () => {
    // The dialog plans from THIS row. Had it been written first, a failed twin
    // write would leave it numeric "34": the next upload calls it "already the
    // same" and the other languages keep the placeholder for good.
    const { save, log, rows } = typedSaverPage({ twinError: "permission denied" });
    let threw = null;
    try { await save("q22", "g22", "34", "numeric", true); } catch (e) { threw = e; }
    ok(threw && threw.message === "permission denied", `threw ${threw?.message}`);
    ok(rows.q22.answer_type === "single" && rows.q22.correct_answer === null && Array.isArray(rows.q22.options), `this row was written: ${JSON.stringify(rows.q22)}`);
    ok(log.questions === null, "the page's list is not touched");
  });

  await testAsync("the twins are written before this row", async () => {
    const { save, log } = typedSaverPage();
    await save("q22", "g22", "34", "numeric", true);
    ok(log.updates[0].filters[0][1] === "question_group_id" && log.updates[1].filters[0][1] === "id", JSON.stringify(log.updates.map((u) => u.filters)));
  });

  await testAsync("the generated instructions are flagged for a look (they may count the question types); not when nothing was written", async () => {
    const { save, log } = typedSaverPage();
    await save("q22", "g22", "34", "numeric", true);
    ok(JSON.stringify(log.instructions) === JSON.stringify(["exam-1"]), JSON.stringify(log.instructions));
    const failing = typedSaverPage({ twinError: "permission denied" });
    try { await failing.save("q22", "g22", "34", "numeric", true); } catch {}
    ok(failing.log.instructions.length === 0, "nothing flagged when the save failed");
  });

  await testAsync("the question editor holding the row learns the new type, answer and options (its next draft save must not undo the key)", async () => {
    const { save, log } = typedSaverPage({ editing: "q22", editorType: "single" });
    await save("q22", "g22", "34", "numeric", true);
    ok(log.editor.type === "numeric", `editor type ${log.editor.type}`);
    ok(log.editor.correct === "34", `editor answer ${JSON.stringify(log.editor.correct)}`);
    ok(JSON.stringify(log.editor.options) === JSON.stringify(["", "", "", ""]), `editor options ${JSON.stringify(log.editor.options)}`);
    ok(JSON.stringify(log.editor.optionImages) === JSON.stringify([null, null, null, null]), "editor option images");
  });

  await testAsync("a numeric row with options becoming single: the editor gets the row's options (it held blanks for a typed question)", async () => {
    const { save, log } = typedSaverPage({ multiLang: false, editing: "q31", editorType: "numeric" });
    await save("q31", null, "3", "single", false);
    ok(log.editor.type === "single" && log.editor.correct === "3", JSON.stringify(log.editor));
    ok(JSON.stringify(log.editor.options) === JSON.stringify(["<p>1</p>", "<p>2</p>", "<p>3</p>", "<p>4</p>"]), `options ${JSON.stringify(log.editor.options)}`);
    ok(JSON.stringify(log.editor.optionImages) === JSON.stringify([null, null, null, null]), "aligned images");
  });

  await testAsync("single becoming multi keeps the editor's own options (unsaved option edits are not thrown away)", async () => {
    const { save, log } = typedSaverPage({ multiLang: false, editing: "q22", editorType: "single" });
    await save("q22", null, ["0", "2"], "multi", false);
    ok(log.editor.type === "multi" && JSON.stringify(log.editor.correct) === '["0","2"]', JSON.stringify(log.editor));
    ok(!("options" in log.editor) && !("optionImages" in log.editor), "options left to the editor");
  });

  await testAsync("the editor holding ANOTHER question is left alone", async () => {
    const { save, log } = typedSaverPage({ editing: "q99" });
    await save("q22", "g22", "34", "numeric", true);
    ok(Object.keys(log.editor).length === 0, JSON.stringify(log.editor));
  });

  await testAsync("the quick Correct Answer control open on the row is closed (its draft is of the old type)", async () => {
    const { save, log } = typedSaverPage({ inline: "q22" });
    await save("q22", "g22", "34", "numeric", true);
    ok(log.inline.id === null && log.inline.draft === "", JSON.stringify(log.inline));
    const other = typedSaverPage({ inline: "q31" });
    await other.save("q22", "g22", "34", "numeric", true);
    ok(other.log.inline.id === "q31" && other.log.inline.draft === "kept", "another row's control stays open");
  });

  test("espree or eslint-scope not installed: the scope checks skip, they do not fail the suite", () => {
    const missing = (name) => (id) => {
      if (id === name) throw Object.assign(new Error(`Cannot find module '${id}'`), { code: "MODULE_NOT_FOUND" });
      return {};
    };
    ok(loadScopeTools(missing("espree")) === null, "no espree: null (skip)");
    ok(loadScopeTools(missing("eslint-scope")) === null, "no eslint-scope: null (skip)");
    let threw = null;
    try {
      loadScopeTools(() => { throw new Error("broken install"); });
    } catch (e) { threw = e; }
    ok(threw && threw.message === "broken install", "any other error is not hidden as a skip");
  });

  if (!scopeTools) console.log("  SKIP  espree or eslint-scope is not installed; the scope checks need them");
  else await testAsync("the harness hands the function every name it closes over (a missing one fails here, not silently on an untested branch)", async () => {
    const { env, src } = typedSaverPage();
    const free = [...freeNames(src)];
    const missing = free.filter((n) => !(n in env) && !JS_GLOBALS.has(n));
    ok(missing.length === 0, `not in the harness env: ${missing.join(", ")}`);
    ok(free.includes("supabase") && free.includes("editingQuestionId") && free.includes("newQuestionType"), `the analysis sees the closure: ${free.join(", ")}`);
  });

  await testAsync("the editor switched by hand to single on a numeric row with options (not saved): numeric to single still loads the row's options", async () => {
    // handleEditQuestion blanked the editor's options because the ROW was
    // numeric; the type picker does not refill them. Deciding by the editor's
    // type left four blanks under "single", and the next draft save (section
    // switch, Save & Leave) wrote options [] and cleared the key's answer.
    const { save, log } = typedSaverPage({ multiLang: false, editing: "q31", editorType: "single" });
    await save("q31", null, "2", "single", false);
    ok(log.editor.type === "single" && log.editor.correct === "2", JSON.stringify(log.editor));
    ok(
      JSON.stringify(log.editor.options) === JSON.stringify(["<p>1</p>", "<p>2</p>", "<p>3</p>", "<p>4</p>"]),
      `editor options ${JSON.stringify(log.editor.options)}`,
    );
    ok(JSON.stringify(log.editor.optionImages) === JSON.stringify([null, null, null, null]), "aligned images");
  });

  await testAsync("the editor switched by hand to numeric on a single row (not saved): single to multi keeps the editor's own options", async () => {
    // The editor loaded this row's real options and the type picker keeps
    // them; reloading from the row would throw away unsaved option edits.
    const { save, log } = typedSaverPage({ multiLang: false, editing: "q22", editorType: "numeric" });
    await save("q22", null, ["0", "2"], "multi", false);
    ok(log.editor.type === "multi" && JSON.stringify(log.editor.correct) === '["0","2"]', JSON.stringify(log.editor));
    ok(!("options" in log.editor) && !("optionImages" in log.editor), `options left to the editor: ${JSON.stringify(log.editor)}`);
  });

  await testAsync("the page's instructions notice re-reads the flag after a save (reviewEpoch bumped, as the exam-details save does)", async () => {
    // instructionNotice is a memo; without the bump it keeps the answer it
    // had before the flag was set, and the page says nothing until a reload.
    const { save, log } = typedSaverPage();
    await save("q22", "g22", "34", "numeric", true);
    ok(log.instructions.length === 1 && log.reviewEpoch === 1, `flagged ${JSON.stringify(log.instructions)}, epoch ${log.reviewEpoch}`);
  });

  await testAsync("no exam loaded: the save still lands and nothing is flagged", async () => {
    const { save, log } = typedSaverPage({ exam: null });
    const data = await save("q22", "g22", "34", "numeric", true);
    ok(data.answer_type === "numeric", "saved");
    ok(log.instructions.length === 0 && log.reviewEpoch === 0, "nothing flagged");
  });

  await testAsync("this row's write fails after the twins were written: an error, and the page's list, editor, quick control and instructions are left alone", async () => {
    // The dialog then shows "Saved N of M, then it stopped" with this row
    // unsaved; "Save the remaining" sends it again (twins and row), and a
    // fresh upload plans it from this row, which still reads as before.
    const { save, log, rows } = typedSaverPage({ rowError: "row locked", editing: "q22", inline: "q22" });
    let threw = null;
    try { await save("q22", "g22", "34", "numeric", true); } catch (e) { threw = e; }
    ok(threw && threw.message === "row locked", `threw ${threw?.message}`);
    ok(log.updates[0].filters[0][1] === "question_group_id", "the twins were written first");
    ok(rows.q22.answer_type === "single", "this row unchanged");
    ok(log.questions === null && Object.keys(log.editor).length === 0, "page list and editor untouched");
    ok(log.inline.id === "q22" && log.inline.draft === "kept", "quick control untouched");
    ok(log.instructions.length === 0 && log.reviewEpoch === 0, "nothing flagged");
  });

  // ─── The editor's next save, run for real ──────────────────────────────────
  // The checks above record what the typed saver tells the editor. This one
  // runs the page's own editor functions around it, as lifted from
  // ExamDetail.tsx: handleEditQuestion opens the row, the type picker is
  // switched by hand (not saved), the upload saves, then handleUpdateQuestion
  // writes the editor's copy back as a draft (what Save & Leave and a section
  // switch do). The row must still read as the key saved it.
  await testAsync("the question editor's next draft save keeps what the key saved: every type change x every editor state, one and several languages", async () => {
    const req = createRequire(join(ROOT, "package.json"));
    const bundled = req("esbuild").buildSync({
      stdin: {
        contents: 'export { isRichTextEmpty } from "./src/lib/richText";\nexport { questionImageList } from "./src/lib/questionContent";\n',
        resolveDir: ROOT,
        loader: "ts",
      },
      bundle: true,
      write: false,
      format: "cjs",
      platform: "node",
      alias: { "@": join(ROOT, "src") },
      loader: { ".css": "empty" },
      logLevel: "silent",
    }).outputFiles[0].text;
    const lib = { exports: {} };
    new Function("module", "exports", "require", bundled)(lib, lib.exports, req);
    const { isRichTextEmpty, questionImageList } = lib.exports;
    ok(typeof isRichTextEmpty === "function" && typeof questionImageList === "function", "the page's helpers");

    const FNS = {
      handleEditQuestion: between(examDetail, "  const handleEditQuestion = (question: Question) => {", "\n  };\n"),
      handleUpdateQuestion: between(examDetail, "  const handleUpdateQuestion = async (opts?: { draft?: boolean }) => {", "\n  };\n"),
      saveAnswerKeyAnswerWithType: between(examDetail, "  const saveAnswerKeyAnswerWithType = async (", "\n  };\n"),
    };
    const STATE0 = {
      editingQuestionId: null, questionFormat: "standard", passageText: "", passageImage: null, newQuestionText: "",
      newQuestionType: "single", newQuestionImages: [], newQuestionCorrect: "", newQuestionOptions: ["", "", "", ""],
      newQuestionOptionImages: [null, null, null, null], questions: [], inlineAnswerQuestionId: null, inlineAnswerDraft: "", reviewEpoch: 0,
    };
    const setterName = (k) => `set${k[0].toUpperCase()}${k.slice(1)}`;
    const STUBS = [
      "supabase", "section", "isMultiLang", "isPrimaryLanguage", "tableHasColumn", "toast", "isRichTextEmpty", "questionImageList",
      "questionDetailsRef", "exam", "markInstructionsUnreviewed", "setTimeout",
    ];
    const KEYS = [...Object.keys(STATE0), ...Object.keys(STATE0).map(setterName), ...STUBS];
    const makers = {};
    for (const [name, src] of Object.entries(FNS)) {
      if (scopeTools) {
        const missing = [...freeNames(src)].filter((n) => !KEYS.includes(n) && !JS_GLOBALS.has(n));
        ok(missing.length === 0, `${name} reads names the harness does not give it: ${missing.join(", ")}`);
      }
      const js = esbuildTransform(`function __make(env) {\n  const { ${KEYS.join(", ")} } = env;\n${src}\n  return ${name};\n}`, { loader: "ts" }).code;
      makers[name] = new Function(`${js}\nreturn __make;`)();
    }

    const PH = ["[Manual entry needed — unsupported type in v1]", "[See PDF Q3 for the actual answer]"];
    const OPTS = ["<p>a</p>", "<p>b</p>", "<p>c</p>", "<p>d</p>"];
    const KINDS = {
      "placeholder to numeric": { row: { answer_type: "single", options: PH, correct_answer: null }, value: "34", to: "numeric", clear: true },
      "placeholder to text": { row: { answer_type: "single", options: PH, correct_answer: null }, value: "x+1", to: "text", clear: true },
      "real MCQ to numeric": { row: { answer_type: "single", options: OPTS, correct_answer: "1" }, value: "2035", to: "numeric", clear: true },
      "single to multi": { row: { answer_type: "single", options: OPTS, correct_answer: "1" }, value: ["0", "2"], to: "multi", clear: false },
      "numeric with options to single": { row: { answer_type: "numeric", options: OPTS, correct_answer: "7" }, value: "3", to: "single", clear: false },
      "numeric with options to multi": { row: { answer_type: "numeric", options: OPTS, correct_answer: "7" }, value: ["1", "3"], to: "multi", clear: false },
      "text with options to multi": { row: { answer_type: "text", options: OPTS, correct_answer: "x" }, value: ["0", "3"], to: "multi", clear: false },
      "numeric, options only": { row: { answer_type: "numeric", options: OPTS, correct_answer: "7" }, value: "12", to: "numeric", clear: true },
      "text, options only": { row: { answer_type: "text", options: OPTS, correct_answer: "x" }, value: "photosynthesis", to: "text", clear: true },
    };
    const EDITOR = ["closed", "open on this row", "switched to single", "switched to multi", "switched to numeric", "switched to text", "open on another row"];
    const wrong = [];
    let runs = 0;
    for (const multiLang of [false, true]) {
      for (const [kind, K] of Object.entries(KINDS)) {
        for (const editor of EDITOR) {
          const base = { text: "<p>Q</p>", image_urls: [], image_url: null, option_image_urls: null, question_group_id: multiLang ? "g1" : null };
          const db = {
            q1: { id: "q1", ...base, ...structuredClone(K.row) },
            t1: { id: "t1", ...base, text: "<p>Q, Hindi</p>", ...structuredClone(K.row) },
            q2: { id: "q2", ...base, question_group_id: null, answer_type: "single", options: [...OPTS], correct_answer: "0" },
          };
          const supabase = {
            from() {
              const op = { patch: null, filters: [] };
              const hit = () => Object.values(db).filter((r) => op.filters.every(([col, val, eq]) => (r[col] === val) === eq));
              const b = {
                update(patch) { op.patch = structuredClone(patch); return b; },
                eq(col, val) { op.filters.push([col, val, true]); return b; },
                neq(col, val) { op.filters.push([col, val, false]); return b; },
                select() { return b; },
                async single() {
                  const rows = hit();
                  for (const r of rows) Object.assign(r, op.patch);
                  return { data: structuredClone(rows[0]), error: null };
                },
                then(res, rej) {
                  for (const r of hit()) Object.assign(r, op.patch);
                  return Promise.resolve({ error: null }).then(res, rej);
                },
              };
              return b;
            },
          };
          const S = { ...structuredClone(STATE0), questions: [structuredClone(db.q1), structuredClone(db.q2)] };
          const toasts = [];
          // One render: the page's state as it stands now, closed over.
          const render = (name) => {
            const env = {
              ...S, supabase, section: { id: "s1" }, isMultiLang: multiLang, isPrimaryLanguage: true,
              tableHasColumn: async () => true, toast: (t) => toasts.push(t), isRichTextEmpty, questionImageList,
              questionDetailsRef: { current: null }, exam: { id: "exam-1" }, markInstructionsUnreviewed: () => {},
              setTimeout: () => 0,
            };
            for (const k of Object.keys(STATE0)) env[setterName(k)] = (v) => { S[k] = typeof v === "function" ? v(S[k]) : v; };
            return makers[name](env);
          };
          if (editor !== "closed") render("handleEditQuestion")(editor === "open on another row" ? S.questions[1] : S.questions[0]);
          if (editor.startsWith("switched to ")) S.newQuestionType = editor.slice("switched to ".length);
          await render("saveAnswerKeyAnswerWithType")("q1", multiLang ? "g1" : null, K.value, K.to, K.clear);
          const keyed = JSON.stringify([db.q1.answer_type, db.q1.correct_answer, db.q1.options]);
          if (S.editingQuestionId) {
            const saved = await render("handleUpdateQuestion")({ draft: true });
            if (saved !== true) wrong.push(`${kind}, editor ${editor}: the draft save refused (${JSON.stringify(toasts)})`);
          }
          runs++;
          const after = JSON.stringify([db.q1.answer_type, db.q1.correct_answer, db.q1.options]);
          const twin = JSON.stringify([db.t1.answer_type, db.t1.correct_answer, db.t1.options]);
          const label = `${multiLang ? "two languages" : "one language"}, ${kind}, editor ${editor}`;
          if (after !== keyed) wrong.push(`${label}: the key saved ${keyed}, the next draft save left ${after}`);
          if (multiLang && twin !== keyed) wrong.push(`${label}: the twin reads ${twin}, the key saved ${keyed}`);
          if (JSON.stringify([db.q1.answer_type, db.q1.correct_answer]) !== JSON.stringify([K.to, K.value])) {
            wrong.push(`${label}: the row reads ${after}, not the key's ${K.to} ${JSON.stringify(K.value)}`);
          }
        }
      }
    }
    ok(runs === 2 * Object.keys(KINDS).length * EDITOR.length, `ran ${runs}`);
    ok(wrong.length === 0, `${wrong.length} problems in ${runs} runs:\n      ${wrong.join("\n      ")}`);
  });
}

console.log(`\n${"-".repeat(60)}\n  ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
