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
test("the NVIDIA model always splits, whatever the creator picked", () => {
  has(index, 'const parallel = (nvidia || requestedMode !== "single") && canParallel;');
  has(dialog, '{!modelOpt.pageImages && (', "the read-mode choice is hidden for it");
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
const to = nvidia.indexOf("export type NvidiaOutcome");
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
test("NVIDIA workers ignore the index pass's section ranges (four pages are too few)", () => {
  if (!(/const nvidia = isNvidiaModel\(shard\.model \?\? ctx\.model\);/.test(orch))) throw new Error("promptForShard knows the model");
  if (!(/sectionRanges: !nvidia && orch\.plan\?\.sections\?\.length/.test(orch))) throw new Error("no section ranges for NVIDIA");
  if (!(/indexedPages: !nvidia && orch\.planShard\?\.pages/.test(orch))) throw new Error("no indexed pages for NVIDIA");
  if (!(/answerKeyJson: orch\.plan\?\.answerKey \?/.test(orch))) throw new Error("the key is still handed over");
  if (!(/ANSWERS PRINTED ON YOUR PAGES/.test(nvidia) && /SECTIONS/.test(nvidia))) throw new Error("the last rule covers both");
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

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
