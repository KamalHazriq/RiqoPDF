import { PDFDocument, PDFFont, PDFPage, StandardFonts, degrees, rgb } from "pdf-lib";
import JSZip from "jszip";
import { ApiError } from "./api";
import { appendPages } from "./pdf-pages";
import { parsePageIndices, parsePageSequence } from "./page-spec";

/**
 * Browser-side implementations of the tools that don't need server binaries.
 * Each engine receives the same FormData the backend route would, and returns
 * a Response shaped like the backend's (content-disposition + custom headers),
 * or null to signal "fall through to the backend API".
 */

type Engine = (fd: FormData) => Promise<Response | null>;

function fileResponse(blob: Blob | Uint8Array, filename: string, extra: Record<string, string> = {}): Response {
  const body = blob instanceof Blob ? blob : new Blob([blob as BlobPart], { type: "application/pdf" });
  return new Response(body, {
    headers: { "content-disposition": `attachment; filename="${filename}"`, ...extra },
  });
}

async function loadPdf(file: File): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: false });
  } catch {
    throw new ApiError("Could not read this PDF. If it's password-protected, unlock it first.");
  }
}

const mergePdf: Engine = async (fd) => {
  const files = fd.getAll("files") as File[];
  if (files.length < 2) throw new ApiError("Upload at least 2 PDF files to merge");
  const out = await PDFDocument.create();
  for (const file of files) {
    const src = await loadPdf(file);
    await appendPages(out, src, src.getPageIndices());
  }
  return fileResponse(await out.save(), "merged.pdf");
};

const splitPdf: Engine = async (fd) => {
  const file = fd.get("file") as File;
  const mode = (fd.get("mode") as string) || "every-page";
  const src = await loadPdf(file);
  const pageCount = src.getPageCount();

  if (mode === "pages") {
    const spec = (fd.get("pages") as string) || "";
    if (!spec) throw new ApiError("Provide a page range, e.g. '1,3,5-7'");
    const indices = parsePageIndices(spec, pageCount);
    const out = await PDFDocument.create();
    await appendPages(out, src, indices);
    return fileResponse(await out.save(), "split.pdf");
  }

  const zip = new JSZip();
  for (let i = 0; i < pageCount; i++) {
    const out = await PDFDocument.create();
    await appendPages(out, src, [i]);
    zip.file(`page_${i + 1}.pdf`, await out.save());
  }
  const blob = await zip.generateAsync({ type: "blob" });
  return fileResponse(blob, "split_pages.zip");
};

function turnPage(page: PDFPage, turn: number) {
  page.setRotation(degrees((((page.getRotation().angle + turn) % 360) + 360) % 360));
}

const rotatePdf: Engine = async (fd) => {
  const file = fd.get("file") as File;
  const deg = parseInt((fd.get("degrees") as string) || "90", 10);
  if (deg % 90 !== 0) throw new ApiError("degrees must be a multiple of 90");
  const spec = (fd.get("pages") as string) || "";
  const doc = await loadPdf(file);
  const targets = spec ? new Set(parsePageIndices(spec, doc.getPageCount())) : null;
  doc.getPages().forEach((page, i) => {
    if (targets && !targets.has(i)) return;
    turnPage(page, deg);
  });
  return fileResponse(await doc.save(), "rotated.pdf");
};

const organizePdf: Engine = async (fd) => {
  const file = fd.get("file") as File;
  // The exact pages to output, e.g. "3,1,2": leave one out to delete it,
  // repeat it to duplicate it. `rotations` lines up with it, e.g. "0,90,0".
  const order = (fd.get("order") as string) || "";
  const rotations = (fd.get("rotations") as string) || "";
  const deleteSpec = (fd.get("delete_pages") as string) || "";
  const src = await loadPdf(file);
  const pageCount = src.getPageCount();

  let keep: number[];
  if (order) {
    keep = parsePageSequence(order, pageCount);
    if (!keep.length) throw new ApiError("Keep at least one page");
  } else {
    const toDelete = new Set(deleteSpec ? parsePageIndices(deleteSpec, pageCount) : []);
    if (toDelete.size === pageCount) throw new ApiError("Cannot delete every page");
    keep = src.getPageIndices().filter((i) => !toDelete.has(i));
  }

  const out = await PDFDocument.create();
  const pages = await appendPages(out, src, keep);
  if (rotations) {
    const turns = rotations.split(",").map(Number);
    if (turns.length !== pages.length) throw new ApiError("rotations must list one value per page in order");
    if (turns.some((turn) => turn % 90 !== 0)) throw new ApiError("Each rotation must be a multiple of 90");
    pages.forEach((page, i) => turnPage(page, turns[i]));
  }
  return fileResponse(await out.save(), "organized.pdf");
};

const jpgToPdf: Engine = async (fd) => {
  const files = fd.getAll("files") as File[];
  if (!files.length) throw new ApiError("Upload at least one image");
  const out = await PDFDocument.create();
  for (const file of files) {
    const bytes = await file.arrayBuffer();
    const isPng = file.type === "image/png" || file.name.toLowerCase().endsWith(".png");
    const img = isPng ? await out.embedPng(bytes) : await out.embedJpg(bytes);
    const page = out.addPage([img.width, img.height]);
    page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
  }
  return fileResponse(await out.save(), "converted.pdf");
};

const cropPdf: Engine = async (fd) => {
  const file = fd.get("file") as File;
  const top = parseFloat((fd.get("top_percent") as string) || "0");
  const bottom = parseFloat((fd.get("bottom_percent") as string) || "0");
  const left = parseFloat((fd.get("left_percent") as string) || "0");
  const right = parseFloat((fd.get("right_percent") as string) || "0");
  for (const v of [top, bottom, left, right]) {
    if (v < 0 || v >= 50) throw new ApiError("Each margin must be between 0 and 50 percent");
  }
  if (!(top || bottom || left || right)) throw new ApiError("Set at least one margin to crop");
  const spec = (fd.get("pages") as string) || "";
  const doc = await loadPdf(file);
  const targets = spec ? new Set(parsePageIndices(spec, doc.getPageCount())) : null;

  doc.getPages().forEach((page, i) => {
    if (targets && !targets.has(i)) return;
    const { x, y, width, height } = page.getMediaBox();
    // pdf-lib's origin is bottom-left, so the top trim comes off (y + height)
    page.setCropBox(
      x + (width * left) / 100,
      y + (height * bottom) / 100,
      width * (1 - (left + right) / 100),
      height * (1 - (top + bottom) / 100),
    );
  });
  return fileResponse(await doc.save(), "cropped.pdf");
};

const MARGIN = 28;

function textX(align: string, pageWidth: number, textWidth: number): number {
  if (align === "left") return MARGIN;
  if (align === "right") return pageWidth - MARGIN - textWidth;
  return (pageWidth - textWidth) / 2;
}

const pageNumbers: Engine = async (fd) => {
  const file = fd.get("file") as File;
  const position = (fd.get("position") as string) || "bottom-center";
  const startAt = parseInt((fd.get("start_at") as string) || "1", 10);
  const template = (fd.get("template") as string) || "{n}";
  const fontSize = parseInt((fd.get("font_size") as string) || "11", 10);
  if (fontSize < 6 || fontSize > 36) throw new ApiError("font_size must be between 6 and 36");

  const doc = await loadPdf(file);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  requireLatinText(font, template);
  const total = doc.getPageCount();
  const [vert, horiz] = position.split("-");

  doc.getPages().forEach((page, i) => {
    const label = template.replaceAll("{n}", String(startAt + i)).replaceAll("{total}", String(total));
    const { width, height } = page.getSize();
    const tw = font.widthOfTextAtSize(label, fontSize);
    const y = vert === "top" ? height - MARGIN - fontSize : MARGIN;
    page.drawText(label, {
      x: textX(horiz, width, tw),
      y,
      size: fontSize,
      font,
      color: rgb(0.2, 0.2, 0.2),
    });
  });
  return fileResponse(await doc.save(), "numbered.pdf");
};

/** The built-in PDF fonts only cover Latin text; say so instead of failing vaguely. */
function requireLatinText(font: PDFFont, text: string) {
  try {
    font.encodeText(text);
  } catch {
    throw new ApiError("This tool can only draw Latin letters, numbers, and common symbols. Try different text.");
  }
}

const WATERMARK_MARGIN = 36;

/** Where drawText must start so the rotated text's bounding box lands at `position`. */
function watermarkOrigin(position: string, rotation: number, page: [number, number], text: [number, number]) {
  const turn = ((rotation % 360) + 360) % 360;
  const [textWidth, textHeight] = text;
  const [boxWidth, boxHeight] = turn % 180 ? [textHeight, textWidth] : [textWidth, textHeight];
  const right = page[0] - WATERMARK_MARGIN - boxWidth;
  const top = page[1] - WATERMARK_MARGIN - boxHeight;
  const corners: Record<string, [number, number]> = {
    "top-left": [WATERMARK_MARGIN, top],
    "top-right": [right, top],
    "bottom-left": [WATERMARK_MARGIN, WATERMARK_MARGIN],
    "bottom-right": [right, WATERMARK_MARGIN],
  };
  const [x, y] = corners[position] ?? [(page[0] - boxWidth) / 2, (page[1] - boxHeight) / 2];
  // Text turns counter-clockwise around its start, so the start is a
  // different corner of the box for each quarter turn.
  if (turn === 90) return { x: x + boxWidth, y };
  if (turn === 180) return { x: x + boxWidth, y: y + boxHeight };
  if (turn === 270) return { x, y: y + boxHeight };
  return { x, y };
}

function drawWatermarkText(
  page: PDFPage,
  font: PDFFont,
  text: string,
  x: number,
  y: number,
  size: number,
  opacity: number,
  rotation: number,
) {
  page.drawText(text, {
    x,
    y,
    size,
    font,
    color: rgb(0.5, 0.5, 0.5),
    opacity,
    rotate: degrees(rotation),
  });
}

const watermark: Engine = async (fd) => {
  if ((fd.get("watermark_type") as string) !== "text") return null; // image watermark -> backend
  const file = fd.get("file") as File;
  const text = ((fd.get("text") as string) || "").trim();
  if (!text) throw new ApiError("Provide watermark text");
  const opacity = parseFloat((fd.get("opacity") as string) || "0.4");
  const rotation = parseInt((fd.get("rotation") as string) || "0", 10);
  const tile = (fd.get("tile") as string) === "true";
  const position = (fd.get("position") as string) || "center";
  if (opacity <= 0 || opacity > 1) throw new ApiError("opacity must be between 0 and 1");
  if (rotation % 90 !== 0) throw new ApiError("rotation must be a multiple of 90");

  const doc = await loadPdf(file);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  requireLatinText(font, text);

  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    if (tile) {
      for (let gx = 0; gx < width; gx += 220) {
        for (let gy = 0; gy < height; gy += 80) {
          drawWatermarkText(page, font, text, gx, gy, 20, opacity, rotation);
        }
      }
    } else {
      // Long text shrinks to fit rather than running off the page.
      const room = (rotation % 180 ? height : width) - 2 * WATERMARK_MARGIN;
      const size = Math.min(28, (28 * room) / font.widthOfTextAtSize(text, 28));
      const { x, y } = watermarkOrigin(
        position,
        rotation,
        [width, height],
        [font.widthOfTextAtSize(text, size), font.heightAtSize(size, { descender: false })],
      );
      drawWatermarkText(page, font, text, x, y, size, opacity, rotation);
    }
  }
  return fileResponse(await doc.save(), "watermarked.pdf");
};

export const clientEngines: Record<string, Engine> = {
  "merge-pdf": mergePdf,
  "split-pdf": splitPdf,
  "rotate-pdf": rotatePdf,
  "organize-pdf": organizePdf,
  "jpg-to-pdf": jpgToPdf,
  "crop-pdf": cropPdf,
  "page-numbers": pageNumbers,
  "watermark": watermark,
};
