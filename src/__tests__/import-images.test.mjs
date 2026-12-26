/**
 * JSON IMPORT — more than one picture per question.
 *
 * Run with: node src/__tests__/import-images.test.mjs
 *
 * Until 2026-12-24 an imported question could carry exactly one picture: the
 * JSON's single `image_region`. Three things a real paper prints could not be
 * imported at all:
 *
 *   • a question with two or more figures of its own;
 *   • answer options that ARE pictures — the AI sent those back as
 *     "placeholder — options malformed in PDF", so the question arrived with
 *     two sentinel options and no answer;
 *   • a passage's own chart, which was attached beside every question of the
 *     set instead of inside the passage.
 *
 * The JSON now has image_regions, passage_image_region(s) and
 * option_image_regions. What this file holds in place:
 *
 *   1. OLD JSON IMPORTS EXACTLY AS BEFORE. A reply with one image_region —
 *      every reply written before this — parses to the same question.
 *   2. AN OPTION NEVER MOVES. A picture-only option keeps its slot; if it
 *      were stripped like an empty one, every later index would shift and the
 *      stored correct answer would point at the wrong option.
 *   3. A PICTURE IS NEVER LOST. A region in the wrong field, a list in the
 *      singular field, a passage figure with no passage — each still ends up
 *      on the question.
 *   4. ONE PICTURE, ONE CROP. A chart shared by a passage set is cut and
 *      uploaded once, and every question of the set gets its URL.
 *   5. THE PROMPT AND THE PARSER AGREE. Every worked example in the prompt
 *      that uses the new fields is fed to the real parser.
 *   6. A SECOND LANGUAGE TAKES NOTHING AWAY. Its import lands on a row that
 *      already shows its primary's pictures; what it did not bring stays.
 *
 * parseExamJson is TypeScript, so it is bundled on the fly (esbuild arrives
 * with vite).
 */

import { readFileSync, rmSync } from "fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, resolve } from "path";
import { fileURLToPath, pathToFileURL } from "url";

import { EXTRACTION_PROMPT } from "../lib/extractionPrompt.js";
import {
  MAX_PASSAGE_FIGURES,
  MAX_QUESTION_FIGURES,
  collectImageRequests,
  figureOptionText,
  insertPassageImage,
  isFigureOptionText,
  questionHasImageRegions,
  questionImageKeys,
  questionRegionsOf,
  resolveQuestionImages,
  sameRegion,
  storedImageRegion,
  storedRegionParts,
} from "../lib/importImages.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = resolve(ROOT, ".import-images-test-bundle.mjs");
const OUT_PAGES = resolve(ROOT, ".import-images-test-pages.mjs");
const OUT_SNAP = resolve(ROOT, ".import-images-test-snap.mjs");
const read = (p) => readFileSync(resolve(ROOT, p), "utf8").replace(/\r\n/g, "\n");

let build;
try {
  ({ build } = await import("esbuild"));
} catch {
  console.log("\n  ⏭  esbuild unavailable — skipping (parseExamJson needs a bundle step)");
  process.exit(0);
}

await build({
  entryPoints: [resolve(ROOT, "src/services/jsonImportParser.ts")],
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: OUT,
  alias: { "@": resolve(ROOT, "src") },
  logLevel: "error",
});
await build({
  entryPoints: [resolve(ROOT, "supabase/functions/ai-pdf-import/pages.ts")],
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: OUT_PAGES,
  logLevel: "error",
});
await build({
  entryPoints: [resolve(ROOT, "src/services/pdfImageDetector.ts")],
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: OUT_SNAP,
  logLevel: "error",
});
const { parseExamJson } = await import(pathToFileURL(OUT).href);
const { fixChunkPageNumbers } = await import(pathToFileURL(OUT_PAGES).href);
const { snapCropToImages } = await import(pathToFileURL(OUT_SNAP).href);

// The Qwen path's label check, run for real. nvidia.ts imports Deno URLs and
// cannot be bundled for Node, so the one function is sliced out and its types
// stripped — the way ai-import-nvidia.test.mjs does it.
const NVIDIA = read("supabase/functions/ai-pdf-import/nvidia.ts");
const sliceFrom = NVIDIA.indexOf("/** An option that is nothing but a label");
const sliceTo = NVIDIA.indexOf("/**\n * Appended to EXTRACTION prompts");
if (sliceFrom < 0 || sliceTo < sliceFrom) throw new Error("nvidia.ts moved its label check — update the slice markers");
const dropLabelOnlyOptions = new Function(
  `${stripTypeScriptTypes(NVIDIA.slice(sliceFrom, sliceTo)).replace("export function", "function")}\nreturn dropLabelOnlyOptions;`
)();
const OPTIONS_RULE = NVIDIA.slice(NVIDIA.indexOf("export const OPTIONS_RULE = `"), NVIDIA.indexOf("export type NvidiaOutcome"));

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
const same = (got, want, msg) => {
  const a = JSON.stringify(got);
  const b = JSON.stringify(want);
  if (a !== b) throw new Error(`${msg ?? "not equal"}\n       got:  ${a}\n       want: ${b}`);
};
const ok = (cond, msg) => {
  if (!cond) throw new Error(msg ?? "assertion failed");
};

const SECTION = "Reasoning";
const ctx = (over = {}) => ({
  language: "en",
  selectedLanguage: "en",
  isPrimary: true,
  supportedLanguages: ["en", "hi"],
  examSectionsForLanguage: [{ id: "s1", name: SECTION, sort_order: 0 }],
  ...over,
});
const doc = (questions, extra = {}) =>
  JSON.stringify({
    schema_version: "1.0",
    language: "en",
    sections: [{ name: SECTION, questions }],
    ...extra,
  });
/** Parse one section's questions; return the section's report block. */
function parse(questions, over) {
  const report = parseExamJson(doc(questions), ctx(over));
  ok(report.ok, `parse failed: ${report.fatalReason}`);
  return { report, sec: report.perSection[0] };
}
const R = (page, x0, y0, x1, y1) => ({ page, x_min: x0, y_min: y0, x_max: x1, y_max: y1 });
const N = (page, x0, y0, x1, y1) =>
  x0 === undefined ? { page } : { page, bbox: { xMin: x0, yMin: y0, xMax: x1, yMax: y1 } };
const mcq = (q_no, extra = {}) => ({
  q_no,
  text: `Question ${q_no}?`,
  answer_type: "single",
  options: ["A", "B", "C", "D"],
  correct_answer: "1",
  ...extra,
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n1. JSON written before the new fields imports exactly as before");

test("one image_region is still the question's one figure", () => {
  const { sec, report } = parse([mcq(1, { image_region: R(5, 80, 320, 920, 680) })]);
  const q = sec.accepted[0];
  same(q.imageRegion, N(5, 80, 320, 920, 680), "imageRegion changed shape");
  same(q.imageRegions, [N(5, 80, 320, 920, 680)], "the list form must hold the same one region");
  ok(!("passageImageRegions" in q) && !("optionImageRegions" in q), "a new field appeared on old JSON");
  same(q.options, ["A", "B", "C", "D"]);
  same(q.correct_answer, "1");
  ok(report.hasImageRegions === true, "auto-snip would no longer fire");
  same(sec.warnings, [], "old JSON must not start warning");
});

test("a page-only region and a bad bbox behave as they always did", () => {
  const { sec } = parse([
    mcq(1, { image_region: { page: 9 } }),
    mcq(2, { image_region: R(4, 500, 10, 100, 90) }),
    mcq(3, { image_region: { page: 0 } }),
    mcq(4, { image_region: "page 4" }),
  ]);
  same(sec.accepted[0].imageRegion, { page: 9 });
  same(sec.accepted[1].imageRegion, { page: 4, invalidBboxFallback: "x_max ≤ x_min or y_max ≤ y_min" });
  ok(sec.accepted[2].imageRegion === undefined && sec.accepted[3].imageRegion === undefined);
  same(sec.warnings, [
    "question #2 image_region bbox invalid (x_max ≤ x_min or y_max ≤ y_min) — falling back to whole-page snip.",
    "question #3 image_region.page must be an integer ≥ 1 — dropped.",
    "question #4 image_region must be an object — dropped.",
  ], "the wording creators already see in the preview changed");
});

test("a question with no picture has none of the picture keys set", () => {
  const { sec, report } = parse([mcq(1)]);
  const q = sec.accepted[0];
  ok(q.imageRegion === undefined && !("imageRegions" in q), "a figure was invented");
  ok(report.hasImageRegions === false, "the dialog would ask for a PDF it does not need");
  ok(!questionHasImageRegions(q));
});

test("empty and null options are still stripped when no picture claims the slot", () => {
  const { sec } = parse([mcq(1, { options: ["A", "", null, "B", "C"], correct_answer: "2" })]);
  same(sec.accepted[0].options, ["A", "B", "C"]);
  ok(sec.warnings.includes("options contained null/undefined slots — stripped"));
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n2. A question with several figures of its own");

test("image_regions keeps every figure, in the order given", () => {
  const { sec } = parse([
    mcq(1, { image_regions: [R(7, 60, 620, 940, 960), R(8, 60, 40, 940, 300), { page: 9 }] }),
  ]);
  const q = sec.accepted[0];
  same(q.imageRegions, [N(7, 60, 620, 940, 960), N(8, 60, 40, 940, 300), N(9)]);
  same(q.imageRegion, N(7, 60, 620, 940, 960), "imageRegion must stay the FIRST figure for older callers");
  same(sec.warnings, []);
});

test("image_region and image_regions together lose nothing and repeat nothing", () => {
  const { sec } = parse([
    mcq(1, {
      image_region: R(7, 60, 620, 940, 960),
      image_regions: [R(7, 60, 620, 940, 960), R(8, 60, 40, 940, 300)],
    }),
  ]);
  same(sec.accepted[0].imageRegions, [N(7, 60, 620, 940, 960), N(8, 60, 40, 940, 300)]);
});

test("a list in the singular field, or one object in the plural field, is still read", () => {
  const { sec } = parse([
    mcq(1, { image_region: [R(2, 10, 10, 500, 500), R(3, 10, 10, 500, 500)] }),
    mcq(2, { image_regions: R(4, 10, 10, 500, 500) }),
  ]);
  same(sec.accepted[0].imageRegions, [N(2, 10, 10, 500, 500), N(3, 10, 10, 500, 500)]);
  same(sec.accepted[1].imageRegions, [N(4, 10, 10, 500, 500)]);
  same(sec.warnings, []);
});

test("one unusable entry costs that entry, not the list", () => {
  const { sec } = parse([
    mcq(1, { image_regions: [R(2, 10, 10, 500, 500), { page: -1 }, null, "x", R(3, 10, 10, 500, 500)] }),
  ]);
  same(sec.accepted[0].imageRegions, [N(2, 10, 10, 500, 500), N(3, 10, 10, 500, 500)]);
  same(sec.warnings, [
    "question #1 image_regions[2].page must be an integer ≥ 1 — dropped.",
    "question #1 image_regions[4] must be an object — dropped.",
  ]);
});

test(`more than ${MAX_QUESTION_FIGURES} figures are cut short, and the creator is told`, () => {
  const many = Array.from({ length: MAX_QUESTION_FIGURES + 3 }, (_, i) => R(i + 1, 10, 10, 500, 500));
  const { sec } = parse([mcq(1, { image_regions: many })]);
  same(sec.accepted[0].imageRegions.length, MAX_QUESTION_FIGURES);
  ok(sec.warnings.some((w) => w.includes(`only the first ${MAX_QUESTION_FIGURES} are cut`)), "silent truncation");
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n3. A passage's own figure");

test("passage_image_region is kept apart from the question's own figure", () => {
  const { sec, report } = parse([
    mcq(1, {
      passage: "The chart shows sales.",
      passage_image_region: R(15, 50, 80, 950, 480),
      image_region: R(15, 500, 600, 900, 800),
    }),
  ]);
  const q = sec.accepted[0];
  same(q.passageImageRegions, [N(15, 50, 80, 950, 480)]);
  same(q.imageRegions, [N(15, 500, 600, 900, 800)]);
  ok(report.hasImageRegions);
  same(sec.warnings, []);
});

test("passage_image_regions takes several figures; either spelling takes either shape", () => {
  const { sec } = parse([
    mcq(1, { passage: "P", passage_image_regions: [R(3, 10, 10, 900, 400), R(4, 10, 10, 900, 400)] }),
    mcq(2, { passage: "P", passage_image_region: [R(3, 10, 10, 900, 400), R(4, 10, 10, 900, 400)] }),
    mcq(3, { passage: "P", passage_image_regions: R(3, 10, 10, 900, 400) }),
  ]);
  same(sec.accepted[0].passageImageRegions, [N(3, 10, 10, 900, 400), N(4, 10, 10, 900, 400)]);
  same(sec.accepted[1].passageImageRegions, sec.accepted[0].passageImageRegions);
  same(sec.accepted[2].passageImageRegions, [N(3, 10, 10, 900, 400)]);
});

test("a passage figure with no passage becomes the question's first figure — never lost", () => {
  const { sec } = parse([
    mcq(1, { passage_image_region: R(15, 50, 80, 950, 480), image_region: R(16, 10, 10, 400, 400) }),
    mcq(2, { passage: "", passage_image_region: R(15, 50, 80, 950, 480) }),
  ]);
  const q = sec.accepted[0];
  ok(!("passageImageRegions" in q), "a passage picture with nowhere to sit");
  same(q.imageRegions, [N(15, 50, 80, 950, 480), N(16, 10, 10, 400, 400)]);
  same(q.imageRegion, N(15, 50, 80, 950, 480));
  same(sec.accepted[1].imageRegions, [N(15, 50, 80, 950, 480)]);
});

test("the same rectangle named for the passage AND the question is shown once, in the passage", () => {
  const { sec } = parse([
    mcq(1, {
      passage: "The chart shows sales.",
      passage_image_region: R(15, 50, 80, 950, 480),
      image_region: R(15, 50, 80, 950, 480),
    }),
  ]);
  const q = sec.accepted[0];
  same(q.passageImageRegions, [N(15, 50, 80, 950, 480)]);
  ok(!("imageRegions" in q) && q.imageRegion === undefined, "the figure would appear twice on the question");
});

test(`more than ${MAX_PASSAGE_FIGURES} passage figures are cut short with a warning`, () => {
  const many = Array.from({ length: MAX_PASSAGE_FIGURES + 2 }, (_, i) => R(i + 1, 10, 10, 500, 500));
  const { sec } = parse([mcq(1, { passage: "P", passage_image_regions: many })]);
  same(sec.accepted[0].passageImageRegions.length, MAX_PASSAGE_FIGURES);
  ok(sec.warnings.some((w) => w.includes(`only the first ${MAX_PASSAGE_FIGURES} are cut`)));
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n4. Options that are pictures");

const FOUR = [R(4, 90, 310, 250, 420), R(4, 270, 310, 430, 420), R(4, 450, 310, 610, 420), R(4, 630, 310, 790, 420)];
const FOUR_N = [N(4, 90, 310, 250, 420), N(4, 270, 310, 430, 420), N(4, 450, 310, 610, 420), N(4, 630, 310, 790, 420)];

test("four picture options are four options with four regions and a real answer", () => {
  const { sec, report } = parse([
    mcq(1, {
      options: ["[figure 1]", "[figure 2]", "[figure 3]", "[figure 4]"],
      correct_answer: "2",
      option_image_regions: FOUR,
    }),
  ]);
  const q = sec.accepted[0];
  same(q.options, ["[figure 1]", "[figure 2]", "[figure 3]", "[figure 4]"]);
  same(q.optionImageRegions, FOUR_N);
  same(q.correct_answer, "2");
  ok(q.imageRegion === undefined, "an option picture is not the question's figure");
  ok(report.hasImageRegions, "a paper whose only pictures are options would never ask for the PDF");
  same(sec.warnings, []);
});

test("an option left empty keeps its slot when a picture claims it — the answer does not move", () => {
  // The AI broke the "never empty" rule. Stripping the blanks, as the parser
  // does for ordinary options, would leave ["Neither"] and delete the question.
  const { sec } = parse([
    mcq(1, {
      options: ["", null, "  ", "Neither"],
      correct_answer: "3",
      option_image_regions: [FOUR[0], FOUR[1], FOUR[2], null],
    }),
  ]);
  ok(sec.accepted.length === 1, `the question was deleted: ${JSON.stringify(sec.skipped)}`);
  const q = sec.accepted[0];
  same(q.options, ["[figure 1]", "[figure 2]", "[figure 3]", "Neither"]);
  same(q.optionImageRegions, [FOUR_N[0], FOUR_N[1], FOUR_N[2], null]);
  same(q.correct_answer, "3", "the answer must still point at the fourth option");
});

test("a blank picture option with NO usable region still keeps its slot — the answer does not move", () => {
  // Found by review: four blank options, the second region unusable. Stripped
  // like an ordinary empty option, it left three options and the key's "2"
  // (the third figure) pointing at the fourth.
  const { sec } = parse([
    mcq(1, {
      options: ["", "", "", ""],
      correct_answer: "2",
      option_image_regions: [FOUR[0], R(4, 430, 310, 270, 420), FOUR[2], FOUR[3]],
    }),
    mcq(2, {
      options: ["[figure 1]", "", "[figure 3]", "[figure 4]"],
      correct_answer: "3",
      option_image_regions: [FOUR[0], null, FOUR[2], FOUR[3]],
    }),
    mcq(3, {
      options: ["", null, "", ""],
      correct_answer: "1",
      option_image_regions: [{ page: 4 }, { page: 4 }, { page: 4 }, { page: 4 }],
    }),
  ]);
  ok(sec.accepted.length === 3, `a question was deleted: ${JSON.stringify(sec.skipped)}`);
  const [a, b, c] = sec.accepted;
  const STAND_INS = ["[figure 1]", "[figure 2]", "[figure 3]", "[figure 4]"];

  same(a.options, STAND_INS);
  same(a.optionImageRegions, [FOUR_N[0], null, FOUR_N[2], FOUR_N[3]], "a region drifted onto the wrong option");
  same(a.correct_answer, "2", "the key's third figure must still be the third option");

  same(b.options, STAND_INS);
  same(b.optionImageRegions, [FOUR_N[0], null, FOUR_N[2], FOUR_N[3]]);
  same(b.correct_answer, "3");

  same(c.options, STAND_INS, "every region unusable — the four options must still be four");
  ok(!("optionImageRegions" in c));
  same(c.correct_answer, "1");
  same(resolveQuestionImages(SECTION, 2, c, new Map()).missingOptionImages, 4, "four options with no picture and nobody told");

  ok(
    sec.warnings.includes(
      'question #1 option 2 has no text and no usable picture — kept as "[figure 2]" so the answer still points at the right option.'
    ),
    "the creator is not told which option lost its picture"
  );
  ok(!sec.warnings.includes("options contained null/undefined slots — stripped"), "something was stripped after all");
});

test("without option_image_regions an empty option is stripped exactly as before", () => {
  const { sec } = parse([
    mcq(1, { options: ["A", "", "C", "D"] }),
    mcq(2, { options: ["A", "", "C", "D"], option_image_regions: [] }),
  ]);
  same(sec.accepted[0].options, ["A", "C", "D"]);
  same(sec.accepted[1].options, ["A", "C", "D"]);
});

test("an option with words AND a picture keeps both", () => {
  const { sec } = parse([
    mcq(1, { options: ["Linear", "Bent", "Trigonal planar", "None"], option_image_regions: [FOUR[0], FOUR[1], FOUR[2], null] }),
  ]);
  same(sec.accepted[0].options, ["Linear", "Bent", "Trigonal planar", "None"]);
  same(sec.accepted[0].optionImageRegions, [FOUR_N[0], FOUR_N[1], FOUR_N[2], null]);
});

test("an option region must be a real rectangle — a whole page in an option is dropped", () => {
  const { sec } = parse([
    mcq(1, {
      options: ["[figure 1]", "[figure 2]", "[figure 3]", "[figure 4]"],
      option_image_regions: [{ page: 4 }, R(4, 0, 0, 1000, 1000), R(4, 900, 10, 100, 90), FOUR[3]],
    }),
  ]);
  const q = sec.accepted[0];
  same(q.optionImageRegions, [null, null, null, FOUR_N[3]]);
  same(q.options.length, 4, "the options themselves are never lost over a bad region");
  same(sec.warnings, [
    "question #1 option_image_regions[1] needs x_min, y_min, x_max and y_max — dropped.",
    "question #1 option_image_regions[2] covers the whole page — dropped.",
    "question #1 option_image_regions[3] bbox invalid (x_max ≤ x_min or y_max ≤ y_min) — dropped.",
  ]);
});

test("too few or too many slots are matched by position and reported", () => {
  const { sec } = parse([
    mcq(1, { option_image_regions: [FOUR[0], FOUR[1]] }),
    mcq(2, { option_image_regions: [...FOUR, R(5, 10, 10, 90, 90), R(5, 110, 10, 190, 90)] }),
  ]);
  same(sec.accepted[0].optionImageRegions, [FOUR_N[0], FOUR_N[1], null, null]);
  same(sec.accepted[1].optionImageRegions, FOUR_N);
  same(sec.warnings, [
    "question #1 option_image_regions has 2 slots for 4 options — matched by position.",
    "question #2 option_image_regions has 6 slots for 4 options — matched by position.",
  ]);
});

test("a field that is not a list, or holds no usable region, leaves the question as it was", () => {
  const { sec } = parse([
    mcq(1, { option_image_regions: R(4, 10, 10, 90, 90) }),
    mcq(2, { option_image_regions: [null, null, null, null] }),
  ]);
  ok(!("optionImageRegions" in sec.accepted[0]) && !("optionImageRegions" in sec.accepted[1]));
  same(sec.accepted[0].options, ["A", "B", "C", "D"]);
  same(sec.warnings, ["question #1 option_image_regions must be an array with one slot per option — dropped."]);
});

test("a question answered by typing has no options, so it takes no option pictures", () => {
  const { sec } = parse([
    { q_no: 1, text: "How many?", answer_type: "numeric", correct_answer: "7", options: ["x"], option_image_regions: [FOUR[0]] },
  ]);
  const q = sec.accepted[0];
  same(q.options, []);
  ok(!("optionImageRegions" in q), "an option picture on a question with no options");
});

test("a placeholder that becomes a typed question drops slots that no longer match", () => {
  const report = parseExamJson(
    doc(
      [
        {
          q_no: 21,
          text: "Then 4m + 2n is",
          answer_type: "single",
          options: ["[Manual entry needed — unsupported type in v1]", "[See PDF Q21 for the actual answer]"],
          correct_answer: null,
          option_image_regions: [FOUR[0], FOUR[1]],
        },
      ],
      {
        _extraction_summary: {
          needs_manual_review: [
            { section: SECTION, q_no: 21, reason: "placeholder — numeric/TITA unsupported in v1 (key: 34)" },
          ],
        },
      }
    ),
    ctx()
  );
  const q = report.perSection[0].accepted[0];
  same(q.answer_type, "numeric", "the type-in conversion no longer runs");
  same(q.options, []);
  ok(!("optionImageRegions" in q), "stale option slots survived the conversion");
});

test("a secondary language reads the same picture fields", () => {
  const { sec } = parse(
    [mcq(1, { passage: "P", passage_image_region: R(2, 10, 10, 900, 400), option_image_regions: FOUR })],
    { isPrimary: false }
  );
  same(sec.accepted[0].passageImageRegions, [N(2, 10, 10, 900, 400)]);
  same(sec.accepted[0].optionImageRegions, FOUR_N);
});

test("the stand-in text is recognised however the AI spaces or words it", () => {
  for (const t of ["[figure 1]", "[Figure 2]", "[ figure 3 ]", "[figure]", "[fig. 4]", "[image 1]", "[diagram A]", "<p>[figure 1]</p>"]) {
    ok(isFigureOptionText(t), `${t} should count as a picture stand-in`);
  }
  for (const t of ["figure 1", "[Manual entry needed — unsupported type in v1]", "[See PDF Q9 for the actual answer]", "Figure (a) shows a lever", "", "[1]", "[figure 1] and [figure 2]"]) {
    ok(!isFigureOptionText(t), `${JSON.stringify(t)} is content, not a stand-in`);
  }
  ok(isFigureOptionText(figureOptionText(3)), "the parser's own stand-in is not recognised by the reader");
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n5. One picture, one crop");

const PASSAGE = "The schematic diagram below shows 12 houses.";
const cluster = () =>
  parse([
    mcq(1, { passage: PASSAGE, passage_image_region: R(15, 50, 80, 950, 480) }),
    mcq(2, { passage: PASSAGE, passage_image_region: R(15, 50, 80, 950, 480) }),
    mcq(3, { passage: PASSAGE, passage_image_region: R(15, 50, 80, 950, 480), image_region: R(16, 100, 100, 400, 300) }),
    mcq(4, { image_region: { page: 9 } }),
    mcq(5, { image_region: { page: 9 } }),
    mcq(6, { options: ["[figure 1]", "[figure 2]", "[figure 3]", "[figure 4]"], option_image_regions: FOUR }),
  ]).report;

test("a figure shared by a passage set is requested once, for all its questions", () => {
  const { requests, items, questionCount } = collectImageRequests(cluster());
  same(questionCount, 6);
  const shared = items.filter((i) => i.kind === "passage");
  same(shared.length, 1, "the set's chart must be ONE crop");
  same(shared[0].qNos, [1, 2, 3]);
  same(requests.filter((r) => r.key === shared[0].key).length, 1);
  same(requests.find((r) => r.key === shared[0].key), {
    key: shared[0].key,
    page: 15,
    bbox: { xMin: 50, yMin: 80, xMax: 950, yMax: 480 },
  });
  // 1 passage + Q3's own + two whole-page + four options
  same(requests.length, 8);
  same(new Set(requests.map((r) => r.key)).size, requests.length, "two requests share a key");
});

test("whole-page regions stay one per question — re-snipping one must not change another", () => {
  const { items } = collectImageRequests(cluster());
  const whole = items.filter((i) => i.wholePage);
  same(whole.map((i) => i.qNos), [[4], [5]]);
  ok(whole[0].key !== whole[1].key);
});

test("every option picture is its own crop and knows which option it is", () => {
  const { items } = collectImageRequests(cluster());
  const opts = items.filter((i) => i.kind === "option");
  same(opts.map((i) => i.optionIndex), [0, 1, 2, 3]);
  same(opts.map((i) => i.qNos), [[6], [6], [6], [6]]);
});

test("a question's own figures are numbered, so two thumbnails of one question differ", () => {
  const { report } = parse([
    mcq(1, { image_regions: [R(7, 60, 620, 940, 960), R(8, 60, 40, 940, 300)] }),
    mcq(2, { image_region: R(9, 60, 40, 940, 300) }),
    mcq(3, { passage: PASSAGE, passage_image_region: R(3, 10, 10, 900, 400), option_image_regions: FOUR }),
  ]);
  const { items } = collectImageRequests(report);
  same(
    items.filter((i) => i.kind === "question").map((i) => [i.qNos[0], i.figureNo, i.figureCount]),
    [[1, 1, 2], [1, 2, 2], [2, 1, 1]]
  );
  ok(items.filter((i) => i.kind !== "question").every((i) => i.figureNo === 1 && i.figureCount === 1));
  const dialog = read("src/components/JsonUploadDialog.tsx");
  ok(dialog.includes("`picture ${item.figureNo} of ${item.figureCount}`"), "the review grid no longer says which of a question's pictures a thumbnail is");
});

test("several passage figures are one stacked request, shared across the set", () => {
  const { report } = parse([
    mcq(1, { passage: PASSAGE, passage_image_regions: [R(3, 10, 10, 900, 400), R(4, 10, 10, 900, 300)] }),
    mcq(2, { passage: PASSAGE, passage_image_regions: [R(3, 10, 10, 900, 400), R(4, 10, 10, 900, 300)] }),
    mcq(3, { passage: "Another set.", passage_image_regions: [R(3, 10, 10, 900, 400), R(4, 10, 10, 900, 300)] }),
  ]);
  const { requests, items } = collectImageRequests(report);
  same(requests.length, 2, "one stacked picture per PASSAGE, not per question");
  same(items.map((i) => [i.kind, i.qNos, i.parts]), [["passage", [1, 2], 2], ["passage", [3], 2]]);
  same(requests[0].page, 3);
  same(requests[0].more, [{ page: 4, bbox: { xMin: 10, yMin: 10, xMax: 900, yMax: 300 } }]);
});

test("sections that never matched ask for no pictures", () => {
  const report = parseExamJson(doc([mcq(1, { image_region: R(5, 80, 320, 920, 680) })]), ctx({ examSectionsForLanguage: [] }));
  same(collectImageRequests(report).requests, []);
});

test("every picture the JSON names reaches its row from the crops the dialog cut", () => {
  // The dialog only knows the requests; the commit only knows the question.
  // Give each REQUEST a URL and count what each row ends up with.
  const report = cluster();
  const urls = new Map(collectImageRequests(report).requests.map((r, n) => [r.key, `https://x.test/${n}.png`]));
  const got = report.perSection[0].accepted.map((q, i) => {
    const out = resolveQuestionImages(SECTION, i, q, urls);
    return [q.q_no, out.imageUrls.length, /class="passage-image/.test(out.text), (out.optionImageUrls ?? []).filter(Boolean).length];
  });
  same(got, [
    [1, 0, true, 0],
    [2, 0, true, 0],
    [3, 1, true, 0],
    [4, 1, false, 0],
    [5, 1, false, 0],
    [6, 0, false, 4],
  ]);
  const q4 = resolveQuestionImages(SECTION, 3, report.perSection[0].accepted[3], urls).imageUrls[0];
  const q5 = resolveQuestionImages(SECTION, 4, report.perSection[0].accepted[4], urls).imageUrls[0];
  ok(q4 !== q5, "two whole-page questions were handed one crop");
});

test("an option's crop is marked tight, and a tight crop is not widened to its neighbour", () => {
  const { requests, items } = collectImageRequests(cluster());
  const optionKeys = new Set(items.filter((i) => i.kind === "option").map((i) => i.key));
  ok(optionKeys.size === 4);
  for (const r of requests) same(r.tight === true, optionKeys.has(r.key), `${r.key}: tight is wrong`);

  // One embedded image holding TWO option figures side by side. Option (a)'s
  // padded box covers just over half of it, which is enough to snap.
  const twoUp = { x: 100, y: 100, w: 400, h: 200 };
  const optionA = { x: 90, y: 90, w: 220, h: 220 };
  same(snapCropToImages(optionA, [twoUp], 1600, 2200, 20), { x: 80, y: 80, w: 440, h: 240 }, "an ordinary crop no longer snaps");
  ok(snapCropToImages(optionA, [twoUp], 1600, 2200, 20, 1.25) === null, "option (a) and option (b) would both be the two-figure strip");
  // One image per option: the snap is still wanted.
  const ownImage = { x: 100, y: 100, w: 200, h: 200 };
  same(snapCropToImages(optionA, [ownImage], 1600, 2200, 20, 1.25), { x: 80, y: 80, w: 240, h: 240 });

  const snipper = read("src/services/autoSnipper.ts");
  ok(snipper.includes("tight: job.req.tight"), "the mark never reaches the crop");
  ok(snipper.includes("req.tight ? 1.25 : undefined"), "the crop ignores the mark");
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n6. What each row stores once the crops have URLs");

function urlsFor(report) {
  const map = new Map();
  for (const r of collectImageRequests(report).requests) map.set(r.key, `https://x.test/${map.size + 1}.png`);
  return map;
}

test("a question's own figures arrive in order; the passage figure goes into the passage", () => {
  const { report, sec } = parse([
    mcq(1, {
      passage: PASSAGE,
      passage_image_region: R(15, 50, 80, 950, 480),
      image_regions: [R(16, 100, 100, 400, 300), R(17, 100, 100, 400, 300)],
    }),
  ]);
  const urls = urlsFor(report);
  const out = resolveQuestionImages(SECTION, 0, sec.accepted[0], urls);
  same(out.imageUrls.length, 2);
  ok(out.imageUrls[0] !== out.imageUrls[1]);
  const passageUrl = [...urls.values()].find((u) => !out.imageUrls.includes(u));
  same(
    out.text,
    `<div class="passage-section"><img src="${passageUrl}" class="passage-image mb-4 w-full h-auto rounded-lg" />${PASSAGE}</div><div class="question-section">Question 1?</div>`
  );
  ok(out.optionImageUrls === null);
});

test("the passage picture is written exactly as the editor's own uploader writes it", () => {
  // Every screen finds a passage picture by this class, in this position. A
  // different markup here would import a picture no screen ever shows.
  const editor = read("src/pages/ExamDetail.tsx");
  ok(
    editor.includes('`<div class="passage-section">${passageImage ? `<img src="${passageImage}" class="passage-image mb-4 w-full h-auto rounded-lg" />` : ""}${passageText}</div><div class="question-section">'),
    "the editor's passage markup changed — lib/importImages.insertPassageImage must change with it"
  );
  const html = insertPassageImage('<div class="passage-section">P</div><div class="question-section">Q</div>', "https://x.test/a.png");
  const shown =
    html.match(/<img[^>]*src="([^"]*)"[^>]*class="[^"]*passage-image[^"]*"[^>]*>/) ?? [];
  same(shown[1], "https://x.test/a.png", "the display regex (lib/questionContent) no longer finds the picture");
  ok(insertPassageImage("no passage here", "https://x.test/a.png") === null);
  ok(insertPassageImage('<div class="passage-section">P</div>', 'https://x.test/a.png" onerror="x') === null, "a URL that breaks out of the attribute was accepted");
});

test("every question of a set stores the same passage picture URL", () => {
  const report = cluster();
  const urls = urlsFor(report);
  const texts = [0, 1, 2].map((i) => resolveQuestionImages(SECTION, i, report.perSection[0].accepted[i], urls).text);
  const srcs = texts.map((t) => /<img src="([^"]+)"/.exec(t)?.[1]);
  ok(srcs[0] && srcs[0] === srcs[1] && srcs[1] === srcs[2], `three different pictures for one chart: ${srcs}`);
});

test("picture options get their URLs and lose the stand-in; words beside a picture stay", () => {
  const { report, sec } = parse([
    mcq(1, {
      options: ["[figure 1]", "Bent", "[figure 3]", "None of these"],
      correct_answer: "2",
      option_image_regions: [FOUR[0], FOUR[1], FOUR[2], null],
    }),
  ]);
  const urls = urlsFor(report);
  const out = resolveQuestionImages(SECTION, 0, sec.accepted[0], urls);
  same(out.options, ["", "Bent", "", "None of these"]);
  same(out.optionImageUrls.map(Boolean), [true, true, true, false]);
  same(out.optionImageUrls[3], null);
  same(out.missingOptionImages, 0);
  same(out.options.length, sec.accepted[0].options.length, "the answer index must still mean the same option");
});

test("a picture that never arrived leaves its stand-in, and is counted", () => {
  const { report, sec } = parse([
    mcq(1, { options: ["[figure 1]", "[figure 2]", "[figure 3]", "[figure 4]"], option_image_regions: FOUR }),
  ]);
  const urls = urlsFor(report);
  const firstKey = questionImageKeys(SECTION, 0, sec.accepted[0]).options[1];
  urls.delete(firstKey);
  const out = resolveQuestionImages(SECTION, 0, sec.accepted[0], urls);
  same(out.options, ["", "[figure 2]", "", ""], "an option with neither text nor picture would be an empty choice");
  same(out.optionImageUrls[1], null);
  same(out.missingOptionImages, 1);
});

test("with images skipped, the question is stored as text and every picture option is counted", () => {
  const { sec } = parse([
    mcq(1, {
      passage: PASSAGE,
      passage_image_region: R(15, 50, 80, 950, 480),
      image_region: R(16, 100, 100, 400, 300),
      options: ["[figure 1]", "[figure 2]", "[figure 3]", "[figure 4]"],
      option_image_regions: FOUR,
    }),
  ]);
  const q = sec.accepted[0];
  for (const urls of [undefined, null, new Map()]) {
    const out = resolveQuestionImages(SECTION, 0, q, urls);
    same(out.text, q.text);
    same(out.options, q.options);
    same(out.imageUrls, []);
    ok(out.optionImageUrls === null);
    same(out.missingOptionImages, 4);
  }
});

test('a "[figure N]" option with no region behind it is counted as owed', () => {
  // The AI wrote the stand-in and forgot the regions: nothing is cut, and
  // without this count nothing tells the creator either.
  const { sec, report } = parse([mcq(1, { options: ["[figure 1]", "[figure 2]", "Both", "Neither"] })]);
  ok(report.hasImageRegions === false);
  const out = resolveQuestionImages(SECTION, 0, sec.accepted[0], undefined);
  same(out.options, ["[figure 1]", "[figure 2]", "Both", "Neither"]);
  same(out.missingOptionImages, 2);
});

const OLD_PASSAGE_ROW =
  '<div class="passage-section"><img src="https://x.test/chart.png" class="passage-image mb-4 w-full h-auto rounded-lg" />The chart shows sales.</div><div class="question-section">Which shop?</div>';
const OLD_OPTION_URLS = ["https://x.test/a.png", "https://x.test/b.png", "https://x.test/c.png", "https://x.test/d.png"];

test("a second language keeps the passage picture its row already shows", () => {
  // Its text replaces the row's text — and the passage picture lives IN the text.
  const { sec } = parse([mcq(1, { passage: "चार्ट बिक्री दिखाता है।", text: "कौन सी दुकान?" })], { isPrimary: false });
  const q = sec.accepted[0];
  const out = resolveQuestionImages(SECTION, 0, q, undefined, { existing: { text: OLD_PASSAGE_ROW } });
  same(
    out.text,
    '<div class="passage-section"><img src="https://x.test/chart.png" class="passage-image mb-4 w-full h-auto rounded-lg" />चार्ट बिक्री दिखाता है।</div><div class="question-section">कौन सी दुकान?</div>'
  );
  // a fresh insert has nothing to keep
  same(resolveQuestionImages(SECTION, 0, q, undefined).text, q.text);
  same(resolveQuestionImages(SECTION, 0, q, undefined, { existing: null }).text, q.text);
  // a row whose passage had no picture gives none
  same(resolveQuestionImages(SECTION, 0, q, undefined, { existing: { text: q.text } }).text, q.text);
  // a question with no passage never receives one
  const plain = parse([mcq(1)]).sec.accepted[0];
  same(resolveQuestionImages(SECTION, 0, plain, undefined, { existing: { text: OLD_PASSAGE_ROW } }).text, plain.text);
});

test("a passage picture this import DID cut replaces the old one", () => {
  const { sec, report } = parse([mcq(1, { passage: "P", passage_image_region: R(3, 10, 10, 900, 400) })], { isPrimary: false });
  const out = resolveQuestionImages(SECTION, 0, sec.accepted[0], urlsFor(report), { existing: { text: OLD_PASSAGE_ROW } });
  ok(out.text.includes('<img src="https://x.test/1.png" class="passage-image'), "the new crop was not used");
  ok(!out.text.includes("chart.png"), "two passage pictures — every screen shows only the first");
});

test("a second language keeps the option pictures its row already shows, slot by slot", () => {
  const { sec, report } = parse(
    [mcq(1, { options: ["[figure 1]", "[figure 2]", "[figure 3]", "[figure 4]"], option_image_regions: FOUR })],
    { isPrimary: false }
  );
  const q = sec.accepted[0];
  const existing = { text: "", option_image_urls: OLD_OPTION_URLS };

  // one of this import's four crops failed
  const urls = urlsFor(report);
  urls.delete(questionImageKeys(SECTION, 0, q).options[1]);
  const partial = resolveQuestionImages(SECTION, 0, q, urls, { existing });
  same(partial.optionImageUrls[1], OLD_OPTION_URLS[1], "option B lost the picture it already had");
  ok(partial.optionImageUrls.every(Boolean) && partial.optionImageUrls[0] !== OLD_OPTION_URLS[0], "a new crop must win over the old one");
  same(partial.options, ["", "", "", ""], 'students would read "[figure 2]" beside a picture');
  same(partial.missingOptionImages, 0);

  // no crops at all (images skipped): nothing to write, nothing owed, no stand-in left
  const skipped = resolveQuestionImages(SECTION, 0, q, undefined, { existing });
  ok(skipped.optionImageUrls === null, "the column must be left alone when this import brought nothing");
  same(skipped.options, ["", "", "", ""]);
  same(skipped.missingOptionImages, 0);

  // old pictures that do not line up one to one are not trusted
  const off = resolveQuestionImages(SECTION, 0, q, undefined, { existing: { option_image_urls: OLD_OPTION_URLS.slice(0, 3) } });
  same(off.options, q.options);
  same(off.missingOptionImages, 4);

  // no column: nothing read, nothing written
  const noColumn = resolveQuestionImages(SECTION, 0, q, urlsFor(report), { optionImages: false, existing });
  same(noColumn.options, q.options);
  ok(noColumn.optionImageUrls === null);

  // worded options beside inherited pictures stay exactly as written
  const worded = parse([mcq(1)], { isPrimary: false }).sec.accepted[0];
  const kept = resolveQuestionImages(SECTION, 0, worded, undefined, { existing });
  same(kept.options, ["A", "B", "C", "D"]);
  ok(kept.optionImageUrls === null);
  same(kept.missingOptionImages, 0);
});

test("a database without the option-picture column keeps the stand-ins and stores no URLs", () => {
  const { report, sec } = parse([
    mcq(1, { options: ["[figure 1]", "[figure 2]", "[figure 3]", "[figure 4]"], option_image_regions: FOUR }),
  ]);
  const out = resolveQuestionImages(SECTION, 0, sec.accepted[0], urlsFor(report), { optionImages: false });
  same(out.options, ["[figure 1]", "[figure 2]", "[figure 3]", "[figure 4]"]);
  ok(out.optionImageUrls === null, "URLs for a column that does not exist would fail the insert");
  same(out.missingOptionImages, 4);
});

test("a question from before the list existed still resolves its one figure", () => {
  // Callers and older tests build questions with only `imageRegion` set.
  const q = { q_no: 1, text: "Q?", options: ["A", "B"], imageRegion: { page: 3, bbox: { xMin: 1, yMin: 2, xMax: 30, yMax: 40 } } };
  same(questionRegionsOf(q), [q.imageRegion]);
  const keys = questionImageKeys(SECTION, 0, q);
  const out = resolveQuestionImages(SECTION, 0, q, new Map([[keys.question[0], "https://x.test/a.png"]]));
  same(out.imageUrls, ["https://x.test/a.png"]);
  same(out.options, ["A", "B"]);
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n7. What is kept for a later re-snip");

test("one figure is stored in the shape a single region always had", () => {
  const { sec } = parse([mcq(1, { image_region: R(5, 80, 320, 920, 680) })]);
  same(storedImageRegion(sec.accepted[0], { paddingPct: 5, sourcePdfUrl: "https://x.test/p.pdf" }), {
    page: 5, x_min: 80, y_min: 320, x_max: 920, y_max: 680, padding_pct: 5, source_pdf_url: "https://x.test/p.pdf",
  });
  same(storedImageRegion(parse([mcq(1, { image_region: { page: 9 } })]).sec.accepted[0], { paddingPct: 0 }), {
    page: 9, padding_pct: 0, source_pdf_url: null,
  });
  ok(storedImageRegion(parse([mcq(1)]).sec.accepted[0]) === null);
});

test("several figures are all kept, and all come back as crops", () => {
  const { sec } = parse([mcq(1, { image_regions: [R(7, 60, 620, 940, 960), { page: 8 }] })]);
  const stored = storedImageRegion(sec.accepted[0], { paddingPct: 5 });
  same(stored.page, 7, "anything that reads .page must still find the first figure");
  same(stored.regions, [{ page: 7, x_min: 60, y_min: 620, x_max: 940, y_max: 960 }, { page: 8 }]);
  same(storedRegionParts(stored), [
    { page: 7, bbox: { xMin: 60, yMin: 620, xMax: 940, yMax: 960 } },
    { page: 8, bbox: undefined },
  ]);
});

test("a region stored before this change is still re-snipped as one crop", () => {
  same(storedRegionParts({ page: 5, x_min: 80, y_min: 320, x_max: 920, y_max: 680, padding_pct: 5, source_pdf_url: null }), [
    { page: 5, bbox: { xMin: 80, yMin: 320, xMax: 920, yMax: 680 } },
  ]);
  same(storedRegionParts({ page: 9, padding_pct: 5 }), [{ page: 9, bbox: undefined }]);
  same(storedRegionParts(null), []);
  same(storedRegionParts({ page: 0 }), []);
});

test("passage and option pictures are not re-snip targets", () => {
  const { sec } = parse([
    mcq(1, { passage: "P", passage_image_region: R(2, 10, 10, 900, 400), option_image_regions: FOUR }),
  ]);
  ok(storedImageRegion(sec.accepted[0]) === null, "re-snip would replace the question's images with the passage's");
});

test("two regions are the same picture only when page and rectangle both match", () => {
  ok(sameRegion(N(1, 1, 2, 3, 4), N(1, 1, 2, 3, 4)));
  ok(!sameRegion(N(1, 1, 2, 3, 4), N(2, 1, 2, 3, 4)));
  ok(!sameRegion(N(1, 1, 2, 3, 4), N(1, 1, 2, 3, 5)));
  ok(sameRegion(N(1), N(1, 0, 0, 1000, 1000)), "the whole-page sentinel and a page-only region are the same crop");
  ok(!sameRegion(N(1), N(1, 1, 2, 3, 4)));
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n8. The prompt and the parser agree");

const P = EXTRACTION_PROMPT;
const at = (needle) => {
  const i = P.indexOf(needle);
  ok(i >= 0, `prompt no longer contains ${JSON.stringify(needle)}`);
  return i;
};
/** The first {...} object printed after a heading in the prompt. */
function exampleAfter(heading) {
  const from = at(heading);
  const open = P.indexOf("\n{", from) + 1;
  ok(open > from, `no JSON object after ${heading}`);
  let depth = 0;
  for (let i = open; i < P.length; i++) {
    if (P[i] === "{") depth++;
    else if (P[i] === "}" && --depth === 0) return JSON.parse(P.slice(open, i + 1));
  }
  throw new Error(`unbalanced example after ${heading}`);
}

test("the schema names every picture field, and the closed field list admits them", () => {
  for (const f of ['"image_regions":', '"passage_image_region":', '"passage_image_regions":', '"option_image_regions":']) {
    ok(P.slice(at("SCHEMA (v1.0)"), at("NO OTHER FIELDS ARE RECOGNIZED")).includes(f), `${f} is missing from the schema block`);
  }
  const closed = P.slice(at("NO OTHER FIELDS ARE RECOGNIZED"), at("ONE EXCEPTION:"));
  for (const f of ["image_region", "image_regions", "passage_image_region", "passage_image_regions", "option_image_regions"]) {
    ok(closed.includes(f), `"NO OTHER FIELDS" still forbids ${f} — a literal model would never emit it`);
  }
});

test("the prompt's picture-option stand-in is the one the reader recognises", () => {
  ok(P.includes('"[figure 1]", "[figure 2]"'), "the stand-in wording changed in the prompt");
  ok(isFigureOptionText("[figure 1]") && isFigureOptionText("[figure 4]"));
  // The rule that forbids empty options must still stand beside it.
  ok(/Never emit "" or null as an option/.test(P), "the never-empty rule is gone — picture options were its only exception");
});

test("picture options are no longer sent to the placeholder path", () => {
  ok(/OPTIONS PRINTED AS PICTURES ARE SUPPORTED TOO/.test(P), "rule 2 no longer says picture options are supported");
  ok(/Options that are PICTURES are not\s+malformed/.test(P), "nothing separates picture options from 'options malformed'");
  ok(at("OPTIONS THAT ARE PICTURES ───") > at("IMAGES — when to flag, when to transcribe, when to auto-snip"));
  ok(/IF YOU CANNOT BOX EACH OPTION SEPARATELY/.test(P), "the fallback for inseparable option figures is gone");
});

test("a passage's figure is sent to the passage field everywhere the prompt speaks of clusters", () => {
  const cases = P.slice(at("PASSAGES THAT REFERENCE OR ARE FIGURES"), at("CASES YOU WILL SEE AND HOW TO HANDLE EACH"));
  ok(/"passage_image_region" — on EVERY question in the\s+cluster/.test(cases), "case (2) no longer names the passage field");
  ok(!/• "image_region" — on EVERY question in the cluster/.test(P), "the old instruction is back — it contradicts the new field");
  ok(/SAME\s+passage_image_region onto the placeholder/.test(P), "placeholders in a cluster are not told to carry the passage figure");
  ok(/WHICH FIELD — what does the figure belong to\?/.test(P), "the field-choice block is gone");
  ok(/one\s+figure goes in ONE field, never two/.test(P), "nothing forbids repeating a figure in two fields");
});

test("a table the AI can read is never taught as a figure to box", () => {
  ok(/A table you can READ is not a figure/.test(P), "the passage-figure rule no longer keeps readable tables as text");
  ok(/This block is ONLY for a figure that reached \(iii\)/.test(P), "the field-choice block reads as if every figure gets a region");
  const images = P.slice(at("WHICH FIELD — what does the figure belong to?"), at("─── WHAT NOT TO DO"));
  const boxed = images.match(/[^.\n]*\btable\b[^.\n]*(?:image_regions?|passage_image_regions?)[^.\n]*/gi) ?? [];
  same(boxed, [], "a sentence in the region rules offers a table as something to put in a region");
  ok(!/"text": "[^"]*\btable\b[^"]*",\n  "answer_type": "single",\n  "options": \[[^\]]*\],\n  "correct_answer": "\d",\n  "image_regions"/.test(P), "a worked example boxes a table instead of transcribing it");
});

test("an option's region is never told to go page-only", () => {
  ok(/Never inside option_image_regions: a page-only slot there\s+is dropped/.test(P), "the self-check sends a whole-page option slot to page-only, which the parser drops");
  ok(/inside option_image_regions page-only is dropped too/.test(P), "the final pass does the same");
  ok(/Any PICTURE option left "" or null/.test(P), "the final pass turns ANY empty option into a picture stand-in");
  ok(/An option that is text,\s+a number or a formula[^.]*is\s+NOT a picture option/.test(P), "nothing stops a formula option becoming [figure N]");
});

test("the fallback's options survive the Qwen path, which deletes label-only options", () => {
  // nvidia.ts turns ["(a)","(b)","(c)","(d)"] back into a placeholder with no
  // answer. The fallback must not be written in a form that check eats.
  const ex = exampleAfter("EXAMPLE 15b — ");
  const pictures = exampleAfter("EXAMPLE 15 — ");
  const reply = { sections: [{ name: SECTION, questions: [structuredClone(ex), structuredClone(pictures)] }] };
  same(dropLabelOnlyOptions(reply), 0, "the Qwen path repaired or flagged a picture-option question");
  same(reply.sections[0].questions[0].options, ex.options);
  same(reply.sections[0].questions[0].correct_answer, ex.correct_answer);
  same(reply.sections[0].questions[1].options, pictures.options);
  ok(reply._extraction_summary === undefined, "a review note was added to a correct question");
  // …and the check itself still does its job on labels with nothing behind them.
  const bare = { sections: [{ name: SECTION, questions: [{ q_no: 3, options: ["(a)", "(b)", "(c)", "(d)"], correct_answer: "1" }] }] };
  same(dropLabelOnlyOptions(bare), 1);
  ok(/"Figure \(1\)", "Figure \(2\)"/.test(P) && !/write each option as its printed label/.test(P), "the fallback is back to bare labels");
  ok(/Choices printed as PICTURES[^.]*ARE printed\s+choices — never a placeholder for them/.test(OPTIONS_RULE), "the Qwen path's last rule still sends picture options to the placeholder");
});

test("EXAMPLE 10 — a passage set's placeholder is pointed at the passage field", () => {
  const intro = P.slice(at("EXAMPLE 10 — "), at("EXAMPLE 10b — "));
  ok(/SAME passage_image_region as its\s+siblings/.test(intro), "the example still names image_region for a set's figure");
  ok(!/the image_region\b/.test(intro));
});

test("EXAMPLE 11 — a question's own figure parses clean", () => {
  const ex = exampleAfter("EXAMPLE 11 — ");
  const { sec } = parse([ex]);
  same(sec.warnings, []);
  ok(sec.accepted[0].imageRegions.length === 1 && !("passageImageRegions" in sec.accepted[0]));
});

test("EXAMPLE 12 — a shared passage figure parses to the passage, not the question", () => {
  const ex = exampleAfter("EXAMPLE 12 — ");
  const { sec } = parse([ex]);
  same(sec.warnings, []);
  same(sec.accepted[0].passageImageRegions, [N(15, 50, 80, 950, 480)]);
  ok(sec.accepted[0].imageRegion === undefined);
});

test("EXAMPLE 15 — picture options parse to four options, four regions, the keyed answer", () => {
  const ex = exampleAfter("EXAMPLE 15 — ");
  const { sec } = parse([ex]);
  same(sec.warnings, []);
  const q = sec.accepted[0];
  same(q.options.length, 4);
  ok(q.options.every(isFigureOptionText));
  same(q.optionImageRegions.filter(Boolean).length, 4);
  same(q.correct_answer, "2");
  same(q.imageRegions.length, 1, "the problem figure is the question's own");
  // Its option boxes must not overlap each other — the prompt teaches by example.
  const boxes = q.optionImageRegions.map((r) => r.bbox);
  for (let i = 1; i < boxes.length; i++) ok(boxes[i].xMin >= boxes[i - 1].xMax, "the example's own option boxes overlap");
});

test("EXAMPLE 15b — the fallback parses to a labelled-figure MCQ with no option pictures", () => {
  const ex = exampleAfter("EXAMPLE 15b — ");
  const { sec } = parse([ex]);
  same(sec.warnings, []);
  const q = sec.accepted[0];
  same(q.options, ["Figure (a)", "Figure (b)", "Figure (c)", "Figure (d)"]);
  ok(!q.options.some(isFigureOptionText), "a fallback option would be blanked as a picture stand-in");
  same(q.imageRegions.length, 2);
  ok(!("optionImageRegions" in q));
  same(q.correct_answer, "1");
});

test("EXAMPLE 16 — two figures of one question parse to two regions in order", () => {
  const ex = exampleAfter("EXAMPLE 16 — ");
  const { sec } = parse([ex]);
  same(sec.warnings, []);
  same(sec.accepted[0].imageRegions.map((r) => r.page), [7, 8]);
});

test("every region written anywhere in the prompt is one the parser accepts whole", () => {
  // A worked example with a bad box would teach the model the bad box.
  const re = /\{\s*"page":\s*(\d+),\s*"x_min":\s*(\d+),\s*"y_min":\s*(\d+),\s*"x_max":\s*(\d+),\s*"y_max":\s*(\d+)\s*\}/g;
  let n = 0;
  for (const m of P.matchAll(re)) {
    const [page, x0, y0, x1, y1] = m.slice(1).map(Number);
    ok(page >= 1 && x0 >= 0 && y0 >= 0 && x1 <= 1000 && y1 <= 1000 && x0 < x1 && y0 < y1, `bad region in the prompt: ${m[0]}`);
    ok(!(x0 === 0 && y0 === 0 && x1 === 1000 && y1 === 1000), "the prompt demonstrates the whole-page sentinel");
    n++;
  }
  ok(n >= 12, `only ${n} inline regions found — did the examples lose their boxes?`);
});

test("a parallel worker's chunk-relative pages are shifted inside the new fields too", () => {
  const reply = {
    sections: [{
      questions: [{
        q_no: 21,
        image_regions: [{ page: 2 }, { page: 3 }],
        passage_image_region: { page: 1 },
        option_image_regions: [{ page: 4 }, null, { page: 4 }, { page: 6 }],
      }],
    }],
  };
  fixChunkPageNumbers(reply, { from: 11, to: 15, ctxTo: 16 });
  const q = reply.sections[0].questions[0];
  same(q.image_regions.map((r) => r.page), [12, 13]);
  same(q.passage_image_region.page, 11);
  same(q.option_image_regions.map((r) => r?.page ?? null), [14, null, 14, 16]);
  const addendum = read("supabase/functions/ai-pdf-import/prompts.ts");
  ok(/option_image_regions\), "skipped\[\]\.page"/.test(addendum), "the parallel addendum no longer names the new page-bearing fields");
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n9. Both dialogs and both commits use the one reader");

test("both import dialogs ask the shared reader what to cut", () => {
  for (const f of ["src/components/JsonUploadDialog.tsx", "src/components/AiPdfImportDialog.tsx"]) {
    const src = read(f);
    ok(src.includes('import { collectImageRequests } from "@/lib/importImages.js";'), `${f} does not import the reader`);
    ok(src.includes("collectImageRequests(report).requests"), `${f} builds its own request list`);
    ok(!/if \(!q\.imageRegion\) return;/.test(src), `${f} still walks questions for a single region — extra figures would never be cut`);
  }
});

test("both commits store what the shared reader resolves", () => {
  const mock = read("src/pages/ExamDetail.tsx");
  const live = read("src/pages/LiveExamDetail.tsx");
  for (const [name, src, table] of [["ExamDetail", mock, "parsed_questions"], ["LiveExamDetail", live, "live_questions"]]) {
    ok(src.includes("resolveQuestionImages(sec.jsonName, i, aq, extras?.snipUrls, {"), `${name} does not resolve pictures through the reader`);
    ok(!/extras\?\.snipUrls\?\.get\(/.test(src), `${name} still looks a single snip up by hand`);
    ok(src.includes(`await tableHasColumn("${table}", "option_image_urls")`), `${name} writes option pictures without checking the column exists`);
    ok(src.includes("optionImages: supportsOptionImages"), `${name} does not tell the reader whether option pictures can be stored`);
    ok(src.includes("missingOptionPictures"), `${name} no longer reports option pictures that never arrived`);
  }
  ok(mock.includes("image_urls: pics.imageUrls.length > 0 ? pics.imageUrls : null,"), "the mock insert no longer stores every figure");
  ok(live.includes("image_urls: pics.imageUrls,"), "the live insert no longer stores every figure");
});

test("both second-language writes hand the reader the row they are about to update", () => {
  // The behaviour is tested above (section 6); this holds the wiring.
  const mock = read("src/pages/ExamDetail.tsx");
  ok(mock.includes('.select(supportsOptionImages ? "id, text, option_image_urls" : "id, text")'), "the mock commit no longer reads what the row already shows");
  ok(mock.includes("existing: existingRow as any,"), "the mock commit does not pass the row on");
  ok(read("src/pages/LiveExamDetail.tsx").includes("existing: existingRow,"), "the live commit does not pass the row on");
  for (const src of [mock, read("src/pages/LiveExamDetail.tsx")]) {
    ok(!/hasPictureOptions && extras\?\.snipUrls/.test(src), "with images skipped the row's option pictures are never read — stand-ins would be stored beside them");
  }
});

test("a secondary import never blanks a picture it did not bring", () => {
  const mock = read("src/pages/ExamDetail.tsx");
  ok(mock.includes("if (pics.imageUrls.length > 0) {\n              payload.image_urls = pics.imageUrls;"), "the mock secondary write could null existing images");
  ok(mock.includes("if (pics.optionImageUrls && twinOptions.length === pics.optionImageUrls.length) {"), "option pictures could be written against options of a different length");
  const live = read("src/pages/LiveExamDetail.tsx");
  ok(live.includes("if (pics.imageUrls.length > 0) updates.image_urls = pics.imageUrls;"), "the live secondary write could blank existing images");
});

test("re-snip rebuilds every figure the import recorded", () => {
  const mock = read("src/pages/ExamDetail.tsx");
  ok(mock.includes("// ─── Auto-snip retry from the persisted image_region ───"));
  ok(mock.includes("const parts = storedRegionParts(region);"), "re-snip reads one region and would drop the others");
  ok(mock.includes("const nextUrls = [...newUrls, ...existing];"), "re-snip keeps only one of the new crops");
  ok(mock.includes("storedImageRegion(aq, {"), "the import no longer records every figure for re-snip");
  // All or nothing: the new crops replace the old ones, so one failure must change nothing.
  const resnip = mock.slice(mock.indexOf("const handleAutoResnip = async"), mock.indexOf("const sectionPdfFileName"));
  ok(resnip.indexOf("if (good.length < results.length) {") > 0, "a two-figure question could come back with one figure");
  ok(resnip.indexOf("if (good.length < results.length) {") < resnip.indexOf("uploadQuestionImage("), "the check must come before anything is uploaded or stored");
  ok(resnip.includes("Nothing was changed."));
});

test("crops do not outlive the JSON they were cut for", () => {
  // Back, then a corrected paste: a picture whose box changed has a new key.
  // Left in place, the old crops blocked the re-cut and it imported bare.
  const dialog = read("src/components/JsonUploadDialog.tsx");
  const open = dialog.slice(dialog.indexOf("const openPreview = ("), dialog.indexOf("const handleUploadClick"));
  ok(open.includes("if (snipSourceTextRef.current !== text) {"), "a different JSON inherits the previous one's crops");
  ok(open.includes("return new Map();") && open.includes("URL.revokeObjectURL"), "the stale crops are not cleared");
});

test("the snipper stacks a request's extra regions into its one picture", () => {
  const snipper = read("src/services/autoSnipper.ts");
  ok(/more\?: \{ page: number; bbox\?:/.test(snipper), "SnipRequest lost `more` — a two-figure passage would keep one");
  ok(snipper.includes("await stackCrops(req.key, parts)"), "extra regions are cut but never joined");
});

test("two keys that clean to the same text cannot land on one upload path", () => {
  // uploadQuestionImage upserts: the same path twice is one picture overwritten.
  ok(read("src/components/JsonUploadDialog.tsx").includes("auto-snip-${uploadedCount + 1}-${safeKey}-${Date.now()}.png"));
  ok(read("src/components/AiPdfImportDialog.tsx").includes("auto-snip-${done + 1}-${safeKey}-${Date.now()}.png"));
  ok(/upsert: true/.test(read("src/lib/questionImageUpload.ts")), "the uploader no longer upserts — this guard can be relaxed");
});

rmSync(OUT, { force: true });
rmSync(OUT_PAGES, { force: true });
rmSync(OUT_SNAP, { force: true });

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
