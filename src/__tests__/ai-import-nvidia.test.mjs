/**
 * AI PDF IMPORT — the NVIDIA model (Qwen4-35B on NVIDIA Build).
 *
 * A separate path beside Gemini: the browser renders page pictures, the
 * function hands each part the pictures of its own pages, and nothing on the
 * Gemini path changes. These checks pin the seams that, if they drift, fail
 * silently: the picture path the browser writes vs the one the function reads,
 * a retry quietly moving an NVIDIA job onto Gemini, more parts in flight than
 * the free tier takes, and the repair of options the model makes up.
 *
 * Run: node src/__tests__/ai-import-nvidia.test.mjs
 */
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
// Files are CRLF on a Windows checkout: normalise so needles match either way.
const read = (p) => readFileSync(resolve(ROOT, p), "utf8").replace(/\r\n/g, "\n");

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}`);
    console.log(`     → ${e.message}`);
    failed++;
  }
}
const has = (text, needle, msg) => {
  if (!text.includes(needle)) throw new Error(msg ?? `missing: ${needle}`);
};
const eq = (a, b, msg) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg ?? "not equal"}: ${JSON.stringify(a)} !== ${JSON.stringify(b)}`);
};

const nvidia = read("supabase/functions/ai-pdf-import/nvidia.ts");
const orch = read("supabase/functions/ai-pdf-import/orchestrator.ts");
const index = read("supabase/functions/ai-pdf-import/index.ts");
const service = read("src/services/aiImportService.ts");
const pagesClient = read("src/services/aiImportPageImages.ts");
const dialog = read("src/components/AiPdfImportDialog.tsx");

console.log("\n1. One model id, everywhere");
test("the client option, the server allow-list and the NVIDIA map use the same id", () => {
  has(service, 'id: "qwen4-35b-nvidia",');
  has(service, '| "qwen4-35b-nvidia"', "the id must be part of AiImportModelId");
  has(index, '"qwen4-35b-nvidia": { engine: "live" },');
  has(nvidia, '"qwen4-35b-nvidia": "qwen/qwen4-35b-a3b",');
});
test("Gemini stays the recommended default", () => {
  has(service, 'export const DEFAULT_AI_IMPORT_MODEL: AiImportModelId = "gemini-3.5-flash";');
});

console.log("\n2. Page pictures: written by the browser, read by the function");
test("both sides build the same picture path", () => {
  const body = "`${storagePath.replace(/\\.pdf$/i, \"\")}.pages/p${String(page).padStart(3, \"0\")}.jpg`";
  has(pagesClient, body, "browser path changed");
  has(nvidia, body, "function path changed");
});
test("the dialog prepares the pictures only for a model that reads them", () => {
  has(service, "pageImages: true,");
  has(dialog, "const wantsPages = !!aiImportModel(ctx.model).pageImages;");
  has(dialog, "await uploadAiImportPageImages(up.file, up.storagePath, AI_IMPORT_BUCKET,");
});
test("start refuses an NVIDIA run whose pictures are missing, before recording a job", () => {
  const check = index.indexOf("await countPageImages(service, BUCKET, storagePath)");
  const insert = index.indexOf('.from("ai_import_jobs").insert(row)');
  if (check < 0 || insert < 0 || check > insert) throw new Error("the picture check must come before the insert");
  has(index, '"pages_missing"');
  has(index, '"model_unconfigured"', "a missing NVIDIA_API_KEY must be refused at start");
});
test("an imported NVIDIA run removes its pictures", () => {
  has(index, "if (isNvidiaModel(job.model) && job.storage_path) await removePageImages(service, BUCKET, job.storage_path);");
});

console.log("\n3. The Gemini path is untouched; NVIDIA stays NVIDIA");
test("only the NVIDIA model leaves callLive", () => {
  has(orch, "if (!isNvidiaModel(model)) return callLive(model, prompt, pdfBase64, shard.slot, timeoutMs, opts);");
  has(orch, "const out = await callModel(ctx, shard, model, prompt, pdfBase64, LIVE_CALL_MS());");
});
test("a busy NVIDIA retries on NVIDIA, never on Gemini", () => {
  const i = orch.indexOf("function modelForRetry(");
  const body = orch.slice(i, orch.indexOf("\n}\n", i));
  has(body, "if (isNvidiaModel(current)) return current;");
  if (body.indexOf("isNvidiaModel(current)") > body.indexOf("otherModel(")) throw new Error("the guard must come first");
});
test("a job holds at most nvidiaMaxInFlight() parts in flight", () => {
  has(orch, "queued = queued.slice(0, Math.max(0, nvidiaMaxInFlight() - inFlightNow));");
  has(nvidia, ": 3;", "default cap is 3 (the free account takes ~4)");
});
test('the NVIDIA model shows "How to read the paper" with only "Split into parts"', () => {
  has(index, 'const parallel = (nvidia || requestedMode !== "single") && canParallel;');
  has(dialog, 'AI_IMPORT_MODES.filter((m) => !modelOpt.pageImages || m.id === "parallel")', "only the split card for it");
  has(dialog, 'value={modelOpt.pageImages ? "parallel" : readMode}');
  if (dialog.includes("{!modelOpt.pageImages && (")) throw new Error("the read-mode section must not be hidden for it");
});
test("after the pictures it is Gemini's flow: same index window, same section ranges", () => {
  has(orch, 'pages: isPageMode(orch) ? keyWindow(orch.pageCount!, "tail") : null,');
  has(orch, "planShard.pages = keyWindow(next.pageCount!, which);");
  has(orch, "sectionRanges: orch.plan?.sections?.length");
  has(orch, "indexedPages: orch.planShard?.pages");
  if (/keyWindowFor|nvidiaKeyWindow|!nvidia &&/.test(orch)) throw new Error("no NVIDIA-only window or section rule may remain");
  has(orch, "planPromptFor: prompt.includes(PLAN_START)", "each index group gets its own page window");
});
test("thinking is off (it ran past the 150 s wall clock with it on)", () => {
  has(nvidia, "chat_template_kwargs: { enable_thinking: false },");
});
test("only extraction prompts get the options rule", () => {
  has(orch, "prompt: prompt.includes(JSON_START) ? prompt + OPTIONS_RULE : prompt,");
});

console.log("\n4. Made-up options are repaired or flagged");
// Run the real function: slice it out of nvidia.ts and strip its types.
const from = nvidia.indexOf("/** An option that is nothing but a label");
const to = nvidia.indexOf("/**\n * Appended to EXTRACTION prompts");
const src = stripTypeScriptTypes(nvidia.slice(from, to)).replace("export function", "function");
const dropLabelOnlyOptions = new Function(`${src}\nreturn dropLabelOnlyOptions;`)();
const paper = () => ({
  sections: [
    {
      name: "Mathematics",
      questions: [
        { q_no: 3, options: ["(1)", "(2)", "(3)", "(4)"], correct_answer: "1" },
        { q_no: 4, options: ["1", "2", "3", "4"], correct_answer: "1" },
        { q_no: 5, options: ["(a) 12", "(b) 15", "(c) 18", "(d) 21"], correct_answer: "2" },
        { q_no: 6, options: ["0", "1", "2", "3"], correct_answer: "0" },
        { q_no: 7, options: ["2", "4", "6", "8"], correct_answer: "0" },
      ],
    },
  ],
});
test("label-only options become the placeholder, with no answer ticked", () => {
  const p = paper();
  dropLabelOnlyOptions(p);
  const q = p.sections[0].questions[0];
  eq(q.options, ["[Manual entry needed — unsupported type in v1]", "[See PDF Q3 for the actual answer]"]);
  eq(q.correct_answer, null);
});
test("real options are left exactly as they were", () => {
  const p = paper();
  dropLabelOnlyOptions(p);
  eq(p.sections[0].questions[2].options, ["(a) 12", "(b) 15", "(c) 18", "(d) 21"]);
  eq(p.sections[0].questions[2].correct_answer, "2");
  eq(p.sections[0].questions[4].options, ["2", "4", "6", "8"]);
});
test("bare 1..4 / 0..3 are kept but flagged for the creator", () => {
  const p = paper();
  const n = dropLabelOnlyOptions(p);
  eq(n, 3, "Q3 repaired, Q4 and Q6 flagged");
  eq(p.sections[0].questions[1].correct_answer, "1", "a flagged question keeps its answer");
  const review = p._extraction_summary.needs_manual_review.map((r) => r.q_no);
  eq(review, [3, 4, 6]);
});

console.log("\n5. The index pass reads Gemini's window in groups of four pictures");
const grpSrc = stripTypeScriptTypes(
  nvidia.slice(nvidia.indexOf("export const NVIDIA_MAX_IMAGES"), nvidia.indexOf("/** Pages a worker OWNS"))
    + nvidia.slice(nvidia.indexOf("/** Split pages from..to"), nvidia.indexOf("/** Parts of one job allowed"))
).replace(/export /g, "");
const pageGroups = new Function(`${grpSrc}\nreturn pageGroups;`)();
const mergeSrc = stripTypeScriptTypes(
  nvidia.slice(nvidia.indexOf("const normName"), nvidia.indexOf("/**\n * One call to the NVIDIA model"))
).replace(/export /g, "");
const mergePlans = new Function(`${mergeSrc}\nreturn mergePlans;`)();
test("a window is split into even groups of at most four pages", () => {
  eq(pageGroups(16, 25), [{ from: 16, to: 19 }, { from: 20, to: 22 }, { from: 23, to: 25 }]);
  eq(pageGroups(1, 12), [{ from: 1, to: 4 }, { from: 5, to: 8 }, { from: 9, to: 12 }]);
  eq(pageGroups(3, 5), [{ from: 3, to: 5 }]);
});
test("callNvidia reads a long index window as groups and merges them", () => {
  has(nvidia, "if (to - from + 1 > NVIDIA_MAX_IMAGES && opts.prompt.includes(PLAN_START)) {");
  has(nvidia, "JSON.stringify(mergePlans(raws, groups))");
});
// The three replies Qwen gave for pages 16–25 of the JEE paper on 2026-12-18 (shape kept, key shortened).
const groupReplies = [
  { pages: 25, numbering: "restarts_per_section", total_questions: 25,
    sections: [
      { name: "Mathematics", first_q_no: null, last_q_no: null, count: 0, first_page: null, last_page: null },
      { name: "Physics", first_q_no: 16, last_q_no: 25, count: 10, first_page: null, last_page: null },
    ],
    answer_key: { found: true, format: "inline", pages: [16, 17], label_style: "1234", transcript: { Physics: "16:2 17:? 25:1" } } },
  { pages: 25, total_questions: 0,
    sections: [
      { name: "Physics", first_q_no: 26, last_q_no: 26, count: 1, first_page: 20, last_page: 20 },
      { name: "Chemistry", first_q_no: 1, last_q_no: 10, count: 10, first_page: 21, last_page: 3 },
    ],
    answer_key: { found: true, format: "inline", pages: [21, 2], label_style: "1234", transcript: { Physics: "17:4 26:3", Chemistry: "1:1 2:4" } } },
  { pages: 25, total_questions: 24,
    sections: [{ name: "CHEMISTRY", first_q_no: 11, last_q_no: 24, count: 14, first_page: null, last_page: null }],
    answer_key: { found: false, transcript: {} } },
];
const groupRanges = [{ from: 16, to: 19 }, { from: 20, to: 22 }, { from: 23, to: 25 }];
test("sections a group saw span every group; empty ones are dropped", () => {
  const m = mergePlans(groupReplies, groupRanges);
  eq(m.sections.map((s) => [s.name, s.first_q_no, s.last_q_no, s.count]), [["Physics", 16, 26, 11], ["Chemistry", 1, 24, 24]]);
});
test("a group that gives no pages is given its own; a page outside its range is dropped", () => {
  const m = mergePlans(groupReplies, groupRanges);
  eq(m.sections.map((s) => [s.first_page, s.last_page]), [[16, 20], [21, 25]], "Chemistry must reach page 25 so the parts do not stop at 22");
  eq(m.answer_key.pages, [16, 17, 21]);
});
test("the key is joined per section, in question order, a readable entry beating a later '?'", () => {
  const m = mergePlans(groupReplies, groupRanges);
  eq(m.answer_key.found, true);
  eq(m.answer_key.transcript, { Physics: "16:2 17:4 25:1 26:3", Chemistry: "1:1 2:4" });
  eq(m.total_questions, 25);
  eq(m.pages, 25);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
