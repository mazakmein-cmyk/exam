/**
 * importImages.js — which pictures an imported question needs, and where each
 * one goes once it has been cut out of the PDF.
 *
 * WHY THIS EXISTS
 * Until 2026-12-24 an imported question could carry exactly one picture: the
 * JSON's single `image_region`, cut from the PDF and stored as the question's
 * one image. Real papers need more than that:
 *
 *   • a question with two or more figures of its own (a table on one page,
 *     a graph on the next);
 *   • answer options that ARE pictures (SSC / banking reasoning: "which
 *     answer figure completes the series?") — these used to come back as
 *     "placeholder — options malformed in PDF" and lost their answer;
 *   • a passage / data set with its own chart, which belongs inside the
 *     passage and not beside every question of the set.
 *
 * The editor and the exam screen already display all three (image_urls is an
 * array, option_image_urls holds one picture per option, a passage holds one
 * `passage-image`). Only the import could not fill them. The parser
 * (services/jsonImportParser.ts) now reads
 *
 *   image_region / image_regions                    → q.imageRegions
 *   passage_image_region / passage_image_regions    → q.passageImageRegions
 *   option_image_regions                            → q.optionImageRegions
 *
 * and this module turns those into (1) the list of crops to cut, and (2) the
 * exact row content for each question once the crops have URLs. Both import
 * dialogs and both commit handlers (mock and live) call the same functions,
 * so the four of them cannot disagree about which picture belongs where.
 *
 * ONE PICTURE, ONE KEY
 * A crop is identified by a string key. The same rectangle on the same page
 * is the same picture, so a chart shared by ten questions is cut and uploaded
 * once and its URL written to all ten rows. A whole-page region ("the figure
 * is somewhere on page 9") says nothing about WHICH figure, so those keep one
 * key per question: re-snipping one must not silently change another.
 *
 * Plain JS with JSDoc on purpose — the .mjs tests import this very file.
 */

/** A reply asking for more of a question's own figures than this is cut short. */
export const MAX_QUESTION_FIGURES = 6;
/** A passage's figures are stacked into ONE picture; more than this is cut short. */
export const MAX_PASSAGE_FIGURES = 4;

/**
 * @typedef {{ xMin: number, yMin: number, xMax: number, yMax: number }} Bbox
 * @typedef {{ page: number, bbox?: Bbox, invalidBboxFallback?: string }} Region
 * @typedef {{ page: number, bbox?: Bbox }} CropPart
 * @typedef {{ key: string, page: number, bbox?: Bbox, more?: CropPart[], tight?: boolean }} ImageRequest
 * @typedef {{
 *   key: string,
 *   kind: 'question' | 'passage' | 'option',
 *   sectionName: string,
 *   qNos: number[],
 *   optionIndex: number | null,
 *   wholePage: boolean,
 *   parts: number,
 *   figureNo: number,
 *   figureCount: number,
 *   stem: string,
 * }} ImageItem
 */

// ── Options that are pictures ───────────────────────────────────────────

/**
 * The text an option carries while it is waiting for its picture. The prompt
 * asks the AI to write it for an option that is only a figure, and the parser
 * writes it for an option the AI left empty but gave a region.
 *
 * It is never blank on purpose: the parser strips blank options, and one
 * stripped option moves every later index — and with it the correct answer.
 */
export function figureOptionText(position) {
  return `[figure ${position}]`;
}

const FIGURE_OPTION_RE = /^\[\s*(?:fig(?:ure)?\.?|image|picture|diagram)(?:\s+[^\]]{0,24})?\s*\]$/i;

/** Is this option text nothing but the "a picture goes here" stand-in? */
export function isFigureOptionText(text) {
  const plain = String(text ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .trim();
  return FIGURE_OPTION_RE.test(plain);
}

// ── Region identity ─────────────────────────────────────────────────────

/** {0,0,1000,1000} is the AI's way of saying "somewhere on this page". */
function isWholePageBbox(b) {
  return !!b && b.xMin === 0 && b.yMin === 0 && b.xMax === 1000 && b.yMax === 1000;
}

/** True when the region names a page but no usable rectangle on it. */
export function isWholePageRegion(region) {
  return !region?.bbox || isWholePageBbox(region.bbox);
}

function signature(region) {
  if (isWholePageRegion(region)) return `p${region.page}`;
  const b = region.bbox;
  return `p${region.page}:${b.xMin}-${b.yMin}-${b.xMax}-${b.yMax}`;
}

/** Same page and same rectangle (or both whole-page on the same page). */
export function sameRegion(a, b) {
  return !!a && !!b && signature(a) === signature(b);
}

/**
 * A question's own figures. Reads the list when there is one and falls back
 * to the single `imageRegion` older callers (and older tests) still set.
 * @returns {Region[]}
 */
export function questionRegionsOf(q) {
  if (Array.isArray(q?.imageRegions) && q.imageRegions.length > 0) return q.imageRegions;
  return q?.imageRegion ? [q.imageRegion] : [];
}

/** Does this question ask for any picture at all? */
export function questionHasImageRegions(q) {
  return (
    questionRegionsOf(q).length > 0 ||
    (Array.isArray(q?.passageImageRegions) && q.passageImageRegions.length > 0) ||
    (Array.isArray(q?.optionImageRegions) && q.optionImageRegions.some(Boolean))
  );
}

// ── Keys ────────────────────────────────────────────────────────────────

const PASSAGE_OPEN = '<div class="passage-section">';
const PASSAGE_RE = /^<div class="passage-section">([\s\S]*?)<\/div><div class="question-section">/;

function hashText(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

function passageOf(text) {
  const m = PASSAGE_RE.exec(String(text ?? ""));
  return m ? m[1] : "";
}

/**
 * The crop keys one question uses. Pure: the dialog that cuts the crops and
 * the commit that writes the rows both derive the same keys from the same
 * question, so no lookup table has to travel between them.
 *
 * @returns {{ question: string[], passage: string | null, options: (string | null)[] | null }}
 */
export function questionImageKeys(sectionName, qIdx, q) {
  const own = `${sectionName}::${qIdx}`;

  const question = questionRegionsOf(q).map((r, j) =>
    isWholePageRegion(r) ? `${own}::q${j}:${signature(r)}` : `fig:${signature(r)}`
  );

  // A passage shows one picture. One rectangle is that picture; anything else
  // (several figures, or a whole page) is one stacked crop shared by every
  // question that carries the same passage.
  const pr = Array.isArray(q?.passageImageRegions) ? q.passageImageRegions : [];
  let passage = null;
  if (pr.length === 1 && !isWholePageRegion(pr[0])) {
    passage = `fig:${signature(pr[0])}`;
  } else if (pr.length > 0) {
    passage = `psg:${sectionName}:${hashText(passageOf(q?.text))}:${pr.map(signature).join("+")}`;
  }

  const or = Array.isArray(q?.optionImageRegions) ? q.optionImageRegions : [];
  const options = or.map((r) => (r && !isWholePageRegion(r) ? `fig:${signature(r)}` : null));

  return { question, passage, options: options.some(Boolean) ? options : null };
}

function stemOf(text) {
  return String(text ?? "")
    .replace(/^<div class="passage-section">[\s\S]*?<\/div><div class="question-section">/, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Every crop a parse report asks for, each once.
 *
 * @param {{ perSection?: { matchedSectionId: string | null, jsonName: string, accepted: any[] }[] }} report
 * @returns {{ requests: ImageRequest[], items: ImageItem[], questionCount: number }}
 *   requests       what to hand autoSnip
 *   items          the same crops with what the review grid needs to label them
 *   questionCount  how many questions ask for at least one picture
 */
export function collectImageRequests(report) {
  /** @type {ImageRequest[]} */
  const requests = [];
  /** @type {ImageItem[]} */
  const items = [];
  /** @type {Map<string, ImageItem>} */
  const byKey = new Map();
  let questionCount = 0;

  for (const sec of report?.perSection ?? []) {
    if (!sec?.matchedSectionId) continue;
    (sec.accepted ?? []).forEach((q, qIdx) => {
      if (!questionHasImageRegions(q)) return;
      questionCount++;
      const keys = questionImageKeys(sec.jsonName, qIdx, q);

      const ownCount = keys.question.length;
      // figureNo / figureCount: where one of a question's OWN figures sits
      // among them (1 of 2), so two thumbnails of one question can be told
      // apart. Passage and option pictures carry 1 of 1.
      const add = (key, kind, regions, optionIndex, figureNo = 1, figureCount = 1) => {
        let item = byKey.get(key);
        if (!item) {
          item = {
            key,
            kind,
            sectionName: sec.jsonName,
            qNos: [],
            optionIndex,
            wholePage: regions.some(isWholePageRegion),
            parts: regions.length,
            figureNo,
            figureCount,
            stem: stemOf(q.text),
          };
          byKey.set(key, item);
          items.push(item);
          const [first, ...rest] = regions;
          requests.push({
            key,
            page: first.page,
            bbox: first.bbox,
            ...(rest.length > 0 ? { more: rest.map((r) => ({ page: r.page, bbox: r.bbox })) } : {}),
            // An option's box is one small figure: the snipper must not widen
            // it to a neighbouring option's picture.
            ...(kind === "option" ? { tight: true } : {}),
          });
        }
        if (!item.qNos.includes(q.q_no)) item.qNos.push(q.q_no);
      };

      questionRegionsOf(q).forEach((r, j) => add(keys.question[j], "question", [r], null, j + 1, ownCount));
      if (keys.passage) add(keys.passage, "passage", q.passageImageRegions, null);
      (keys.options ?? []).forEach((key, at) => {
        if (key) add(key, "option", [q.optionImageRegions[at]], at);
      });
    });
  }

  return { requests, items, questionCount };
}

// ── Row content ─────────────────────────────────────────────────────────

/**
 * Put a picture at the top of a passage, in the exact markup the editor's
 * "Passage Image" uploader writes, so every screen that already shows a
 * hand-attached passage picture shows this one too.
 *
 * @returns {string | null} null when the text has no passage to hold it.
 */
export function insertPassageImage(text, url) {
  const s = String(text ?? "");
  const u = String(url ?? "");
  if (!u || /["<>\s]/.test(u)) return null;
  if (!s.startsWith(PASSAGE_OPEN)) return null;
  return (
    `${PASSAGE_OPEN}<img src="${u}" class="passage-image mb-4 w-full h-auto rounded-lg" />` +
    s.slice(PASSAGE_OPEN.length)
  );
}

/** The picture a passage already shows, found the way every screen finds it. */
function passageImageOf(text) {
  const s = String(text ?? "");
  const m =
    s.match(/<img[^>]*src="([^"]*)"[^>]*class="[^"]*passage-image[^"]*"[^>]*>/) ||
    s.match(/<img[^>]*class="[^"]*passage-image[^"]*"[^>]*src="([^"]*)"[^>]*>/);
  return m ? m[1] : null;
}

/**
 * What one imported question stores once its crops have URLs.
 *
 * @param {string} sectionName  the section's name in the JSON
 * @param {number} qIdx         the question's place among the section's accepted questions
 * @param {{ text: string, options: string[] }} q
 * @param {Map<string, string> | null | undefined} urlByKey  crop key → uploaded URL
 * @param {{
 *   optionImages?: boolean,
 *   existing?: { text?: string | null, option_image_urls?: (string | null)[] | null } | null,
 * }} [opts]
 *   optionImages: false when the table has no option_image_urls column — the
 *   options then keep their "[figure N]" stand-ins instead of going blank.
 *   existing: the row this import is about to UPDATE (a second language
 *   landing on its twin). Pictures that row already shows and this import did
 *   not bring are kept: its passage picture, and its option pictures slot by
 *   slot. Never pass it for a fresh insert.
 * @returns {{
 *   text: string,
 *   options: string[],
 *   imageUrls: string[],
 *   optionImageUrls: (string | null)[] | null,
 *   missingOptionImages: number,
 * }}
 *   optionImageUrls is null when there is nothing to write (this import cut
 *   no option picture) — the caller then leaves the column alone.
 *   missingOptionImages counts options that end with no picture although one
 *   was expected: a region whose crop never arrived, or a "[figure N]"
 *   stand-in with nothing behind it.
 */
export function resolveQuestionImages(sectionName, qIdx, q, urlByKey, opts = {}) {
  const keys = questionImageKeys(sectionName, qIdx, q);
  const urlOf = (key) => (key && urlByKey ? urlByKey.get(key) ?? null : null);
  const existing = opts.existing && typeof opts.existing === "object" ? opts.existing : null;

  const imageUrls = [];
  for (const key of keys.question) {
    const u = urlOf(key);
    if (u && !imageUrls.includes(u)) imageUrls.push(u);
  }

  let text = q.text;
  const passageUrl = urlOf(keys.passage);
  if (passageUrl) {
    const withPicture = insertPassageImage(text, passageUrl);
    if (withPicture !== null) text = withPicture;
    else if (!imageUrls.includes(passageUrl)) imageUrls.unshift(passageUrl);
  } else if (existing && !passageImageOf(text)) {
    // This import cut no passage picture. The one the row already shows lives
    // inside the text being replaced, so it is carried into the new text.
    const kept = passageImageOf(existing.text);
    const withPicture = kept ? insertPassageImage(text, kept) : null;
    if (withPicture !== null) text = withPicture;
  }

  const options = Array.isArray(q.options) ? q.options : [];
  const canStore = opts.optionImages !== false;
  const keyAt = keys.options && keys.options.length === options.length ? keys.options : null;
  // cut: what this import brought. old: what the row already shows, usable
  // only while it lines up with these options one to one.
  const cut = canStore && keyAt ? keyAt.map((key) => urlOf(key)) : null;
  const old =
    canStore &&
    existing &&
    Array.isArray(existing.option_image_urls) &&
    existing.option_image_urls.length === options.length
      ? existing.option_image_urls
      : null;
  const broughtAny = !!cut && cut.some(Boolean);
  const shown =
    broughtAny || (old && old.some(Boolean))
      ? options.map((_, i) => (cut && cut[i]) || (old && old[i]) || null)
      : null;
  // The stand-in has done its job once a picture sits in its slot. Text the AI
  // read beside a picture ("Fig. 2", a caption) is content and stays.
  const outOptions = shown
    ? options.map((o, i) => (shown[i] && isFigureOptionText(o) ? "" : o))
    : q.options;
  const optionImageUrls = broughtAny ? shown : null;
  const missingOptionImages = options.filter(
    (o, i) => !(shown && shown[i]) && ((keyAt && keyAt[i]) || isFigureOptionText(o))
  ).length;

  return { text, options: outOptions, imageUrls, optionImageUrls, missingOptionImages };
}

// ── What is kept on the row for a later re-snip ─────────────────────────

function regionJson(r) {
  return {
    page: r.page,
    ...(r.bbox ? { x_min: r.bbox.xMin, y_min: r.bbox.yMin, x_max: r.bbox.xMax, y_max: r.bbox.yMax } : {}),
  };
}

/**
 * The value stored in `image_region` so "Re-snip image from PDF" can run again
 * after import. The first figure sits at the top level, exactly as a single
 * region always has, so anything that reads `.page` keeps working; a question
 * with several figures of its own also carries all of them under `regions`.
 *
 * Passage and option pictures are not kept: they live in the text and in
 * option_image_urls, and are replaced from the editor.
 *
 * @returns {object | null} null when the question has no figure of its own.
 */
export function storedImageRegion(q, meta = {}) {
  const list = questionRegionsOf(q).filter((r) => Number.isInteger(r?.page) && r.page >= 1);
  if (list.length === 0) return null;
  return {
    ...regionJson(list[0]),
    ...(list.length > 1 ? { regions: list.map(regionJson) } : {}),
    padding_pct: meta.paddingPct ?? 5,
    // Identity of the PDF these coordinates were measured against — if the
    // section PDF is later replaced, re-snip can warn that the page numbers
    // may no longer line up.
    source_pdf_url: meta.sourcePdfUrl ?? null,
  };
}

/**
 * The crops a stored `image_region` asks for, in order.
 * @returns {CropPart[]}
 */
export function storedRegionParts(stored) {
  if (!stored || typeof stored !== "object") return [];
  const list = Array.isArray(stored.regions) && stored.regions.length > 0 ? stored.regions : [stored];
  const out = [];
  for (const r of list) {
    const page = Number(r?.page);
    if (!Number.isInteger(page) || page < 1) continue;
    const coords = [r.x_min, r.y_min, r.x_max, r.y_max];
    const hasBbox = coords.every((v) => typeof v === "number" && Number.isFinite(v));
    out.push({
      page,
      bbox: hasBbox ? { xMin: r.x_min, yMin: r.y_min, xMax: r.x_max, yMax: r.y_max } : undefined,
    });
  }
  return out;
}
