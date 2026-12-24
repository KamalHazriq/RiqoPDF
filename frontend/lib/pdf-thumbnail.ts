import type { PDFDocumentProxy } from "pdfjs-dist";

let workerConfigured = false;

async function loadPdfjs() {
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
export async function openPdfForPreview(file: File): Promise<PDFDocumentProxy> {
  const pdfjsLib = await loadPdfjs();
  return pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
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
