import type { PDFDocumentProxy } from "pdfjs-dist";
import type { ViewBox } from "./page-geometry";
import { VENDOR } from "./vendor";

let workerConfigured = false;

export async function loadPdfjs() {
  const pdfjsLib = await import("pdfjs-dist");
  if (!workerConfigured) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url,
    ).toString();
    workerConfigured = true;
  }
  return pdfjsLib;
}

/** Open a PDF for previews. Call `destroy()` on the result when done with it. */
export async function openPdfForPreview(file: File, password?: string): Promise<PDFDocumentProxy> {
  const pdfjsLib = await loadPdfjs();
  return pdfjsLib.getDocument({
    data: await file.arrayBuffer(),
    password,
    // For PDFs that don't include the fonts or character tables they use.
    cMapUrl: `${VENDOR}/pdfjs/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${VENDOR}/pdfjs/standard_fonts/`,
  }).promise;
}

/** Render one page (1-based) to a data URL whose longest side is `maxSize` pixels. */
export async function renderPageImage(doc: PDFDocumentProxy, pageNumber: number, maxSize: number): Promise<string> {
  const page = await doc.getPage(pageNumber);
  const { width, height } = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: maxSize / Math.max(width, height) });
  const canvas = document.createElement("canvas");
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const canvasContext = canvas.getContext("2d");
  if (!canvasContext) throw new Error("Canvas isn't available");
  await page.render({ canvasContext, viewport }).promise;
  return canvas.toDataURL("image/png");
}

const cache = new WeakMap<File, Promise<string | null>>();

/** Renders a PDF's first page to a small data-URL thumbnail, cached per File instance. */
export function getPdfThumbnail(file: File): Promise<string | null> {
  const cached = cache.get(file);
  if (cached) return cached;

  const promise = (async () => {
    try {
      const doc = await openPdfForPreview(file);
      const url = await renderPageImage(doc, 1, 96);
      doc.destroy();
      return url;
    } catch (err) {
      console.error("[pdf-thumbnail]", err);
      return null;
    }
  })();

  cache.set(file, promise);
  return promise;
}

const SCAN_PIXELS = 400;
const NEARLY_WHITE = 245;

/** The area that holds everything on these pages (0-based), with a little room around it. */
export async function contentBox(doc: PDFDocumentProxy, pages: number[]): Promise<ViewBox | null> {
  let [left, top, right, bottom] = [100, 100, 0, 0];
  for (const index of pages) {
    const page = await doc.getPage(index + 1);
    const natural = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: SCAN_PIXELS / Math.max(natural.width, natural.height) });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const canvasContext = canvas.getContext("2d", { willReadFrequently: true })!;
    await page.render({ canvasContext, viewport }).promise;
    const { data, width, height } = canvasContext.getImageData(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        if (Math.min(data[i], data[i + 1], data[i + 2]) >= NEARLY_WHITE) continue;
        left = Math.min(left, (x / width) * 100);
        right = Math.max(right, ((x + 1) / width) * 100);
        top = Math.min(top, (y / height) * 100);
        bottom = Math.max(bottom, ((y + 1) / height) * 100);
      }
    }
  }
  if (right <= left) return null;
  const room = 1.5;
  [left, top] = [Math.max(0, left - room), Math.max(0, top - room)];
  return { xPct: left, yPct: top, wPct: Math.min(100, right + room) - left, hPct: Math.min(100, bottom + room) - top };
}
