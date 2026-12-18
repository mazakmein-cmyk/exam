/**
 * aiImportPageImages.ts — page pictures for the NVIDIA model in "Import with AI".
 *
 * No model on NVIDIA reads a PDF, and the edge function cannot render one (its
 * CPU allowance is a couple of seconds), so the browser does it: every page is
 * drawn with PDF.js, saved as a JPEG and stored beside the uploaded PDF. The
 * function then hands each part of the paper the pictures of its own pages.
 *
 * Only the NVIDIA model uses this. The Gemini models read the PDF itself.
 */
import { pdfjs } from "react-pdf";
// Side-effect import: registers the PDF.js worker once (see src/lib/pdfWorker.ts).
import "@/lib/pdfWorker";
import { supabase } from "@/integrations/supabase/client";

/** ~1100 px wide for an A4 page: what the model read every answer correctly at in the checks. */
const TARGET_WIDTH_PX = 1100;
/** Never larger than this on either side — keeps a poster-sized page from making a huge picture. */
const MAX_SIDE_PX = 1600;
const JPEG_QUALITY = 0.8;
const PARALLEL_UPLOADS = 3;

/**
 * Where the picture of one page is stored. Keep in step with pageImagePath in
 * supabase/functions/ai-pdf-import/nvidia.ts — the function reads exactly this.
 */
export function pageImagePath(storagePath: string, page: number): string {
  return `${storagePath.replace(/\.pdf$/i, "")}.pages/p${String(page).padStart(3, "0")}.jpg`;
}

function canvasToJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob && blob.size ? resolve(blob) : reject(new Error("The page could not be turned into a picture."))),
      "image/jpeg",
      JPEG_QUALITY
    );
  });
}

/**
 * Render every page of `file` and upload it next to `storagePath`.
 * `onProgress(done, total)` is called after each page is stored.
 * Resolves with the page count; throws a sentence the dialog can show.
 */
export async function uploadAiImportPageImages(
  file: File,
  storagePath: string,
  bucket: string,
  onProgress?: (done: number, total: number) => void
): Promise<number> {
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await Promise.race<any>([
    pdfjs.getDocument({ data }).promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error("The PDF took too long to open in the browser.")), 60_000)),
  ]);
  const total: number = pdf.numPages;
  let done = 0;
  let next = 1;
  onProgress?.(0, total);

  const worker = async () => {
    while (next <= total) {
      const pageNo = next++;
      const page = await pdf.getPage(pageNo);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(TARGET_WIDTH_PX / base.width, MAX_SIDE_PX / Math.max(base.width, base.height));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext("2d", { alpha: false });
      if (!ctx) throw new Error("The browser could not draw the PDF's pages.");
      // PDF.js draws on transparent; flatten to white so the picture looks like paper.
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      const jpeg = await canvasToJpeg(canvas);
      canvas.width = canvas.height = 0; // free the bitmap before the next page
      page.cleanup?.();
      const { error } = await supabase.storage
        .from(bucket)
        .upload(pageImagePath(storagePath, pageNo), jpeg, { upsert: true, contentType: "image/jpeg" });
      if (error) throw new Error(`Couldn't upload page ${pageNo}: ${error.message}`);
      done++;
      onProgress?.(done, total);
    }
  };

  try {
    await Promise.all(Array.from({ length: Math.min(PARALLEL_UPLOADS, total) }, worker));
  } finally {
    pdf.destroy?.();
  }
  return total;
}
