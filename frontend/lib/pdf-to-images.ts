import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef } from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { ApiError } from "./api";
import { openPdfForPreview } from "./pdf-thumbnail";

export interface Picture {
  name: string;
  blob: Blob;
}

const JPEG_QUALITY = 0.92;
/** Spacers and rule lines aren't pictures. */
const MIN_PICTURE_SIDE = 16;

const n = PDFName.of;

export function toImageBlob(canvas: HTMLCanvasElement, format: "jpg" | "png"): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new ApiError("This page is too big for your browser at that quality. Choose a lower one."))),
      format === "jpg" ? "image/jpeg" : "image/png",
      JPEG_QUALITY,
    );
  });
}

/** `see-through` leaves the page's own background out. */
export async function drawPage(doc: PDFDocumentProxy, pageNumber: number, scale: number, background = "white"): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const canvasContext = canvas.getContext("2d")!;
  await page.render({ canvasContext, viewport, background, intent: "print" }).promise;
  page.cleanup();
  return canvas;
}

/** One picture of each page (0-based). */
export async function pagesToImages(file: File, pages: number[], dpi: number, format: "jpg" | "png"): Promise<Picture[]> {
  const doc = await openPdfForPreview(file);
  try {
    const pictures: Picture[] = [];
    for (const index of pages) {
      const canvas = await drawPage(doc, index + 1, dpi / 72);
      pictures.push({ name: `page_${index + 1}.${format}`, blob: await toImageBlob(canvas, format) });
      canvas.width = canvas.height = 0; // Phones run out of canvas memory otherwise.
    }
    return pictures;
  } finally {
    doc.destroy();
  }
}

/** The pictures a page draws, including those inside grouped drawings. */
function pictureRefs(doc: PDFDocument, resources: PDFDict | undefined, found: Set<PDFRef>, visited: Set<PDFRef>) {
  const objects = resources?.lookupMaybe(n("XObject"), PDFDict);
  for (const [, ref] of objects?.entries() ?? []) {
    if (!(ref instanceof PDFRef) || visited.has(ref)) continue;
    visited.add(ref);
    const object = doc.context.lookup(ref);
    if (!(object instanceof PDFRawStream)) continue;
    const kind = object.dict.lookup(n("Subtype"));
    if (kind === n("Image")) found.add(ref);
    else if (kind === n("Form")) pictureRefs(doc, object.dict.lookupMaybe(n("Resources"), PDFDict), found, visited);
  }
}

/** A plain JPEG can be taken out as it is, without losing quality. */
function isPlainJpeg(doc: PDFDocument, { dict }: PDFRawStream): boolean {
  const filter = dict.lookup(n("Filter"));
  const only = filter instanceof PDFArray ? (filter.size() === 1 ? filter.lookup(0) : null) : filter;
  if (only !== n("DCTDecode") || dict.has(n("SMask")) || dict.has(n("Mask")) || dict.has(n("Decode"))) return false;
  const space = dict.lookup(n("ColorSpace"));
  if (space instanceof PDFArray && space.lookup(0) === n("ICCBased")) {
    const profile = doc.context.lookup(space.get(1));
    return profile instanceof PDFRawStream && profile.dict.lookup(n("N"), PDFNumber).asNumber() !== 4;
  }
  return space === n("DeviceRGB") || space === n("DeviceGray");
}

/** The pictures inside the PDF, at their original size. */
export async function picturesInside(src: PDFDocument, pages: number[]): Promise<Picture[]> {
  const found = new Set<PDFRef>();
  const visited = new Set<PDFRef>();
  for (const index of pages) pictureRefs(src, src.getPage(index).node.Resources(), found, visited);

  const pictures: Picture[] = [];
  for (const ref of found) {
    const image = src.context.lookup(ref) as PDFRawStream;
    const [width, height] = ["Width", "Height"].map((side) => image.dict.lookup(n(side), PDFNumber).asNumber());
    if (Math.min(width, height) < MIN_PICTURE_SIDE) continue;
    const name = `image_${pictures.length + 1}`;
    if (isPlainJpeg(src, image)) {
      pictures.push({ name: `${name}.jpg`, blob: new Blob([image.getContents() as BlobPart], { type: "image/jpeg" }) });
    } else {
      pictures.push({ name: `${name}.png`, blob: await redraw(src, ref, width, height) });
    }
  }
  return pictures;
}

/** Any other kind of picture: put it alone on a page of its own size, and draw that. */
async function redraw(src: PDFDocument, ref: PDFRef, width: number, height: number): Promise<Blob> {
  const page = src.addPage([width, height]);
  try {
    page.node.setXObject(n("Picture"), ref);
    page.node.set(n("Contents"), src.context.register(src.context.stream(`${width} 0 0 ${height} 0 0 cm /Picture Do`)));
    const alone = await PDFDocument.create();
    alone.addPage((await alone.copyPages(src, [src.getPageCount() - 1]))[0]);
    const doc = await openPdfForPreview(new File([(await alone.save()) as BlobPart], "picture.pdf"));
    try {
      return await toImageBlob(await drawPage(doc, 1, 1, "rgba(0,0,0,0)"), "png");
    } finally {
      doc.destroy();
    }
  } finally {
    src.removePage(src.getPageCount() - 1);
  }
}
