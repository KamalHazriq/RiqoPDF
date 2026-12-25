import { PDFDocument, PDFName, PDFPage, PageSizes, degrees } from "pdf-lib";
import JSZip from "jszip";
import { ApiError } from "./api";
import { addFormFields, type NewField } from "./form-builder";
import { fillForm, type FieldValue } from "./form-filler";
import { embedImage } from "./images";
import { annotate } from "./pdf-editor-export";
import type { Annotation } from "./pdf-editor-types";
import { boxOnPage, viewSize } from "./page-geometry";
import { appendPages } from "./pdf-pages";
import { parsePageGroups, parsePageIndices, parsePageSequence } from "./page-spec";
import type { Method, SummaryLength } from "./summarize";
import { SHARED_TOOLS } from "./tools-catalog";
import { centredOn, drawUnderneath, imageStamp, textStamp, turnedSize, type FontFamily, type Stamp } from "./stamps";

/**
 * Browser-side implementations of the tools that don't need server binaries.
 * Each engine receives the same FormData the backend route would, and returns
 * a Response shaped like the backend's (content-disposition + custom headers).
 */

type Engine = (fd: FormData) => Promise<Response>;

function text(fd: FormData, name: string, fallback = ""): string {
  return (fd.get(name) as string | null) || fallback;
}

function number(fd: FormData, name: string, fallback: number): number {
  const value = parseFloat(text(fd, name));
  return Number.isFinite(value) ? value : fallback;
}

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

/** The pages a tool should change: the "pages" field, or all of them. */
function targetPages(fd: FormData, doc: PDFDocument): PDFPage[] {
  const spec = text(fd, "pages").trim();
  const pages = doc.getPages();
  return spec ? parsePageIndices(spec, pages.length).map((i) => pages[i]) : pages;
}

async function pickPages(src: PDFDocument, indices: number[]): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  await appendPages(out, src, indices);
  return out.save();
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

/** Consecutive page groups that each stay under `limit` bytes. */
async function groupsUnderSize(src: PDFDocument, limit: number): Promise<number[][]> {
  const groups: number[][] = [];
  let size = 0;
  for (const index of src.getPageIndices()) {
    // Pages saved together share fonts and images, so the sum of their
    // separate sizes is an upper bound: groups never end up over the limit.
    const alone = (await pickPages(src, [index])).length;
    if (alone > limit) throw new ApiError(`Page ${index + 1} is larger than that on its own. Choose a bigger size.`);
    if (!groups.length || size + alone > limit) {
      groups.push([]);
      size = 0;
    }
    groups.at(-1)!.push(index);
    size += alone;
  }
  return groups;
}

const splitPdf: Engine = async (fd) => {
  const mode = text(fd, "mode", "every-page");
  const src = await loadPdf(fd.get("file") as File);
  const pageCount = src.getPageCount();
  const spec = text(fd, "pages");

  let groups: number[][];
  if (mode === "pages") {
    if (!spec) throw new ApiError("Provide a page range, e.g. '1,3,5-7'");
    return fileResponse(await pickPages(src, parsePageIndices(spec, pageCount)), "split.pdf");
  } else if (mode === "ranges") {
    groups = parsePageGroups(spec, pageCount);
  } else if (mode === "every-n") {
    const size = Math.floor(number(fd, "every", 0));
    if (size < 1) throw new ApiError("Choose how many pages go in each file");
    groups = Array.from({ length: Math.ceil(pageCount / size) }, (_, i) =>
      src.getPageIndices().slice(i * size, (i + 1) * size),
    );
  } else if (mode === "size") {
    const megabytes = number(fd, "max_mb", 0);
    if (megabytes <= 0) throw new ApiError("Choose a size bigger than 0 MB");
    groups = await groupsUnderSize(src, megabytes * 1024 * 1024);
  } else {
    groups = src.getPageIndices().map((i) => [i]);
  }

  const files = await Promise.all(groups.map((group) => pickPages(src, group)));
  if (files.length === 1) return fileResponse(files[0], "split.pdf");
  const digits = String(pageCount).length;
  const page = (i: number) => String(i + 1).padStart(digits, "0"); // So files sort in page order.
  const zip = new JSZip();
  groups.forEach((group, i) => {
    const [first, last] = [group[0], group.at(-1)!];
    const name = first === last ? `page_${page(first)}` : `pages_${page(first)}-${page(last)}`;
    // Ranges may repeat or overlap; never let one file replace another.
    zip.file(zip.file(`${name}.pdf`) ? `${name}_${i + 1}.pdf` : `${name}.pdf`, files[i]);
  });
  return fileResponse(await zip.generateAsync({ type: "blob" }), "split_pages.zip");
};

function turnPage(page: PDFPage, turn: number) {
  page.setRotation(degrees((((page.getRotation().angle + turn) % 360) + 360) % 360));
}

function parseTurns(spec: string, pageCount: number): number[] {
  const turns = spec.split(",").map(Number);
  if (turns.length !== pageCount) throw new ApiError("rotations must list one value per page in order");
  if (turns.some((turn) => turn % 90 !== 0)) throw new ApiError("Each rotation must be a multiple of 90");
  return turns;
}

const rotatePdf: Engine = async (fd) => {
  const doc = await loadPdf(fd.get("file") as File);
  const rotations = text(fd, "rotations"); // One value per page, e.g. "0,90,0".
  if (rotations) {
    const turns = parseTurns(rotations, doc.getPageCount());
    doc.getPages().forEach((page, i) => turnPage(page, turns[i]));
  } else {
    const turn = number(fd, "degrees", 90);
    if (turn % 90 !== 0) throw new ApiError("degrees must be a multiple of 90");
    targetPages(fd, doc).forEach((page) => turnPage(page, turn));
  }
  return fileResponse(await doc.save(), "rotated.pdf");
};

/** Pages can inherit their size, rotation and fonts from a parent they're about to leave. */
function keepInheritedSettings({ node }: PDFPage) {
  for (const key of ["Resources", "MediaBox", "CropBox", "Rotate"].map((name) => PDFName.of(name))) {
    const value = node.getInheritableAttribute(key);
    if (value && !node.has(key)) node.set(key, value);
  }
}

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

  const turns = rotations ? parseTurns(rotations, keep.length) : null;
  const samePages = keep.length === pageCount && new Set(keep).size === pageCount;
  // Moving pages within the file keeps its bookmarks and fillable fields.
  // Only build a new file when pages are left out, so nothing of them stays.
  const out = samePages ? src : await PDFDocument.create();
  if (samePages) {
    const pages = src.getPages();
    pages.forEach(keepInheritedSettings);
    for (let i = pageCount - 1; i >= 0; i--) src.removePage(i);
    keep.forEach((i) => src.addPage(pages[i]));
  } else {
    await appendPages(out, src, keep);
  }
  if (turns) out.getPages().forEach((page, i) => turnPage(page, turns[i]));
  return fileResponse(await out.save(), "organized.pdf");
};

const PAGE_SIZES: Record<string, [number, number]> = { a4: PageSizes.A4, letter: PageSizes.Letter };
const IMAGE_MARGINS: Record<string, number> = { none: 0, small: 20, big: 40 };

const jpgToPdf: Engine = async (fd) => {
  const files = fd.getAll("files") as File[];
  if (!files.length) throw new ApiError("Upload at least one image");
  const size = PAGE_SIZES[text(fd, "page_size", "fit")];
  const orientation = text(fd, "orientation", "auto");
  const margin = IMAGE_MARGINS[text(fd, "margin", "none")] ?? 0;

  async function addTo(out: PDFDocument, file: File) {
    const image = await embedImage(out, file);
    let [width, height] = size ?? [image.width + 2 * margin, image.height + 2 * margin];
    if (size && (orientation === "landscape" || (orientation === "auto" && image.width > image.height))) {
      [width, height] = [height, width];
    }
    const fitted = image.scaleToFit(width - 2 * margin, height - 2 * margin);
    out.addPage([width, height]).drawImage(image, {
      x: (width - fitted.width) / 2,
      y: (height - fitted.height) / 2,
      ...fitted,
    });
  }

  if (text(fd, "separate") === "true" && files.length > 1) {
    const zip = new JSZip();
    for (const [i, file] of files.entries()) {
      const out = await PDFDocument.create();
      await addTo(out, file);
      zip.file(`image_${String(i + 1).padStart(String(files.length).length, "0")}.pdf`, await out.save());
    }
    return fileResponse(await zip.generateAsync({ type: "blob" }), "images.zip");
  }
  const out = await PDFDocument.create();
  for (const file of files) await addTo(out, file);
  return fileResponse(await out.save(), "converted.pdf");
};

const cropPdf: Engine = async (fd) => {
  const [top, bottom, left, right] = ["top", "bottom", "left", "right"].map((side) => number(fd, `${side}_percent`, 0));
  if ([top, bottom, left, right].some((v) => v < 0) || top + bottom > 95 || left + right > 95) {
    throw new ApiError("Leave at least a small part of the page");
  }
  if (!(top || bottom || left || right)) throw new ApiError("Set at least one margin to crop");
  const doc = await loadPdf(fd.get("file") as File);
  for (const page of targetPages(fd, doc)) {
    // Sides as the reader sees them, whatever way the page is stored.
    const box = boxOnPage(page, { xPct: left, yPct: top, wPct: 100 - left - right, hPct: 100 - top - bottom });
    page.setCropBox(box.x, box.y, box.width, box.height);
  }
  return fileResponse(await doc.save(), "cropped.pdf");
};

const pageNumbers: Engine = async (fd) => {
  const startAt = Math.floor(number(fd, "start_at", 1));
  const template = text(fd, "template", "{n}");
  const size = number(fd, "font_size", 11);
  const margin = number(fd, "margin", 28);
  if (size < 6 || size > 36) throw new ApiError("font_size must be between 6 and 36");
  const [vertical, horizontal] = text(fd, "position", "bottom-center").split("-");
  const mirrored = text(fd, "facing") === "true";

  const doc = await loadPdf(fd.get("file") as File);
  const all = doc.getPages();
  const targets = targetPages(fd, doc);
  // The preview runs on one page of a longer document.
  const total = number(fd, "total_pages", startAt + targets.length - 1);
  const style = {
    size,
    color: text(fd, "color", "#333333"),
    bold: text(fd, "bold") === "true",
    family: text(fd, "family", "sans") as FontFamily,
  };

  for (const [i, page] of targets.entries()) {
    const label = template.replaceAll("{n}", String(startAt + i)).replaceAll("{total}", String(total));
    const stamp = await textStamp(doc, label, style);
    const [width, height] = viewSize(page);
    let side = horizontal;
    // In a bound book, "right" means the outer edge, which is left on even pages.
    if (mirrored && all.indexOf(page) % 2 === 1 && side !== "center") side = side === "left" ? "right" : "left";
    const x = { left: margin, right: width - margin - stamp.width }[side] ?? (width - stamp.width) / 2;
    stamp.draw(page, x, vertical === "top" ? height - margin - stamp.height : margin);
  }
  return fileResponse(await doc.save(), "numbered.pdf");
};

const WATERMARK_MARGIN = 28;
/** Space between copies, as a share of the page width. */
const TILE_GAP = 0.06;

/** Fill the page with copies in offset rows, covering every corner at any angle. */
function drawTiles(page: PDFPage, stamp: Stamp, angle: number, opacity: number, scale: number) {
  const [width, height] = viewSize(page);
  const [stepX, stepY] = turnedSize(stamp, angle, scale).map((side) => side + width * TILE_GAP);
  for (let row = 0, y = stepY / 2; y - stepY / 2 < height; row++, y += stepY) {
    for (let x = row % 2 ? 0 : stepX / 2; x - stepX / 2 < width; x += stepX) {
      stamp.draw(page, ...centredOn(x, y, stamp, angle, scale), { angle, opacity, scale });
    }
  }
}

const watermark: Engine = async (fd) => {
  const isImage = text(fd, "watermark_type", "text") === "image";
  const words = text(fd, "text").trim();
  const opacity = number(fd, "opacity", 0.4);
  const angle = number(fd, "rotation", 0);
  const sizePct = number(fd, "size_percent", isImage ? 30 : 50);
  const tile = text(fd, "tile") === "true";
  const underneath = text(fd, "layer") === "under";
  const [vertical, horizontal] = { center: ["middle", "center"] }[text(fd, "position", "center")] ?? text(fd, "position").split("-");
  if (!isImage && !words) throw new ApiError("Provide watermark text");
  if (isImage && !(fd.get("image") instanceof File)) throw new ApiError("Upload a watermark image");
  if (opacity <= 0 || opacity > 1) throw new ApiError("opacity must be between 0 and 1");
  if (sizePct < 1 || sizePct > 100) throw new ApiError("size_percent must be between 1 and 100");

  const doc = await loadPdf(fd.get("file") as File);
  const stamp = isImage
    ? imageStamp(await embedImage(doc, fd.get("image") as File), 200)
    : await textStamp(doc, words, {
        size: 48,
        color: text(fd, "color", "#808080"),
        bold: text(fd, "bold") === "true",
        family: text(fd, "family", "sans") as FontFamily,
      });

  for (const page of targetPages(fd, doc)) {
    const [width, height] = viewSize(page);
    // The chosen size is the watermark's length against the page width, less
    // if that wouldn't fit once it's turned.
    const wanted = (width * sizePct) / 100 / stamp.width;
    const [turnedWidth, turnedHeight] = turnedSize(stamp, angle);
    const scale = Math.min(
      wanted,
      (width - 2 * WATERMARK_MARGIN) / turnedWidth,
      (height - 2 * WATERMARK_MARGIN) / turnedHeight,
    );
    const draw = () => {
      if (tile) return drawTiles(page, stamp, angle, opacity, scale);
      const [halfWidth, halfHeight] = [(turnedWidth * scale) / 2, (turnedHeight * scale) / 2];
      const x = { left: WATERMARK_MARGIN + halfWidth, right: width - WATERMARK_MARGIN - halfWidth }[horizontal] ?? width / 2;
      const y = { bottom: WATERMARK_MARGIN + halfHeight, top: height - WATERMARK_MARGIN - halfHeight }[vertical] ?? height / 2;
      stamp.draw(page, ...centredOn(x, y, stamp, angle, scale), { angle, opacity, scale });
    };
    if (underneath) drawUnderneath(page, draw);
    else draw();
  }
  return fileResponse(await doc.save(), "watermarked.pdf");
};

/** Sign and Edit are the same job: draw what was placed on the pages. */
function placeItems(filename: string): Engine {
  return async (fd) => {
    const items = JSON.parse(text(fd, "items", "[]")) as Annotation[];
    if (!items.length) throw new ApiError("Add something to the page first");
    const doc = await loadPdf(fd.get("file") as File);
    await annotate(doc, items);
    return fileResponse(await doc.save({ updateFieldAppearances: false }), filename);
  };
}

const pdfForms: Engine = async (fd) => {
  const doc = await loadPdf(fd.get("file") as File);
  const values = text(fd, "values");
  if (values) {
    await fillForm(doc, JSON.parse(values) as Record<string, FieldValue>, text(fd, "finalize") === "true");
    return fileResponse(await doc.save({ updateFieldAppearances: false }), "filled.pdf");
  }
  const fields = JSON.parse(text(fd, "fields", "[]")) as NewField[];
  if (!fields.length) throw new ApiError("Add at least one field");
  await addFormFields(doc, fields);
  return fileResponse(await doc.save(), "form.pdf");
};

// These bring big libraries along, so they load when they're used.

const pdfToJpg: Engine = async (fd) => {
  const { pagesToImages, picturesInside } = await import("./pdf-to-images");
  const file = fd.get("file") as File;
  const doc = await loadPdf(file);
  const spec = text(fd, "pages").trim();
  const pages = spec ? parsePageIndices(spec, doc.getPageCount()) : doc.getPageIndices();
  const inside = text(fd, "mode") === "images";
  const pictures = inside
    ? await picturesInside(doc, pages)
    : await pagesToImages(file, pages, number(fd, "dpi", 150), text(fd, "image_format") === "png" ? "png" : "jpg");
  if (!pictures.length) {
    throw new ApiError("There are no pictures inside this PDF. Try saving its pages as images instead.");
  }
  if (pictures.length === 1) return fileResponse(pictures[0].blob, pictures[0].name);
  const zip = new JSZip();
  for (const { name, blob } of pictures) zip.file(name, blob);
  return fileResponse(await zip.generateAsync({ type: "blob" }), inside ? "images.zip" : "pages.zip");
};

const addPassword: Engine = async (fd) => {
  const { lockPdf } = await import("./encryption");
  return fileResponse(await lockPdf(fd.get("file") as File, text(fd, "password")), "protected.pdf");
};

const removePassword: Engine = async (fd) => {
  const { unlockPdf } = await import("./encryption");
  return fileResponse(await unlockPdf(fd.get("file") as File, text(fd, "password")), "unlocked.pdf");
};

const ocrPdf: Engine = async (fd) => {
  const { addTextLayer, pagesWithoutText } = await import("./ocr");
  const file = fd.get("file") as File;
  await loadPdf(file); // Says what's wrong if the file can't be opened.
  const scans = await pagesWithoutText(file);
  if (!scans.length) throw new ApiError("Every page of this PDF already has text you can search and copy.");
  const result = await addTextLayer(file, scans, text(fd, "language", "eng").split("+"), text(fd, "straighten") === "true");
  return fileResponse(result.bytes, "searchable.pdf", { "x-scanned-pages": String(result.pagesRead) });
};

/** Shared with the server: see backend/app/engine. */
const shared =
  (tool: string): Engine =>
  async (fd) => {
    const { runOnDevice } = await import("./engine");
    const file = fd.get("file") as File;
    const options = Object.fromEntries([...fd].filter((field): field is [string, string] => typeof field[1] === "string"));
    return runOnDevice(tool, file, { title: file.name.replace(/\.pdf$/i, ""), ...options });
  };

export const clientEngines: Record<string, Engine> = {
  ...Object.fromEntries(SHARED_TOOLS.map((tool) => [tool, shared(tool)])),
  "translate-pdf": async (fd) => (await import("./translate")).translatePdf(fd.get("file") as File, text(fd, "from"), text(fd, "to")),
  "summarize-pdf": async (fd) =>
    (await import("./summarize")).summarizePdf(fd.get("file") as File, text(fd, "method") as Method, text(fd, "length") as SummaryLength, text(fd, "language")),
  "ocr-pdf": ocrPdf,
  "pdf-to-jpg": pdfToJpg,
  "protect-pdf": addPassword,
  "unlock-pdf": removePassword,
  "merge-pdf": mergePdf,
  "split-pdf": splitPdf,
  "rotate-pdf": rotatePdf,
  "organize-pdf": organizePdf,
  "jpg-to-pdf": jpgToPdf,
  "scan-to-pdf": jpgToPdf,
  "crop-pdf": cropPdf,
  "page-numbers": pageNumbers,
  "watermark": watermark,
  "sign-pdf": placeItems("signed.pdf"),
  "edit-pdf": placeItems("edited.pdf"),
  "pdf-forms": pdfForms,
};
