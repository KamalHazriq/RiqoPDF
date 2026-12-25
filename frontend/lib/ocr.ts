import { PDFDocument, degrees, type PDFPage } from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { RecognizeResult, Scheduler } from "tesseract.js";
import { ApiError } from "./api";
import { placeOnView, viewSize } from "./page-geometry";
import { openPdfForPreview } from "./pdf-thumbnail";
import { drawPage } from "./pdf-to-images";
import { reportProgress } from "./progress";
import { VENDOR } from "./vendor";

/** Tesseract reads best at about 300 dots per inch. */
const READING_DPI = 300;
/** Big plans and posters: phones can't hold a larger picture than this. */
const MAX_PIXELS = 16_000_000;
const MAX_WORKERS = 4;
/** Below this, out of 100, the page may be sideways or upside down. */
const UNSURE = 60;
/** The library's own default takes the page for one block of text, and then misses headings. */
const SETTINGS = { tessedit_pageseg_mode: "3", user_defined_dpi: String(READING_DPI) };
/** Trying every direction only needs a rough look, by the mode that can't read sideways text. */
const ROUGH_SCALE = 0.5;
const ONLY_UPRIGHT = { ...SETTINGS, tessedit_pageseg_mode: "6" };

type Turn = 0 | 90 | 180 | 270;

async function startReaders(languages: string[], count: number): Promise<Scheduler> {
  const { createScheduler, createWorker, OEM } = await import("tesseract.js");
  const scheduler = createScheduler();
  const start = async () => {
    scheduler.addWorker(
      await createWorker(languages, OEM.LSTM_ONLY, {
        workerPath: `${VENDOR}/tesseract/worker.min.js`,
        corePath: `${VENDOR}/tesseract`,
        langPath: `${VENDOR}/tesseract/languages`,
        workerBlobURL: false,
        errorHandler: () => {}, // Reported through the promise instead.
      }),
    );
  };
  try {
    await start(); // The first one downloads the language; the rest reuse it.
    await Promise.all(Array.from({ length: count - 1 }, start));
  } catch {
    await scheduler.terminate();
    throw new ApiError("Couldn't load text recognition. Check your connection and try again.");
  }
  return scheduler;
}

/** The pages (0-based) without any text. */
export async function pagesWithoutText(file: File): Promise<number[]> {
  const doc = await openPdfForPreview(file);
  try {
    const pages: number[] = [];
    for (let i = 0; i < doc.numPages; i++) if (!(await hasText(doc, i + 1))) pages.push(i);
    return pages;
  } finally {
    doc.destroy();
  }
}

async function hasText(doc: PDFDocumentProxy, pageNumber: number): Promise<boolean> {
  const { items } = await (await doc.getPage(pageNumber)).getTextContent();
  return items.some((item) => "str" in item && item.str.trim());
}

/** The picture turned clockwise, and scaled. */
function turned(canvas: HTMLCanvasElement, turn: Turn, scale = 1): HTMLCanvasElement {
  const [width, height] = [canvas.width * scale, canvas.height * scale];
  const out = document.createElement("canvas");
  [out.width, out.height] = turn % 180 ? [height, width] : [width, height];
  const context = out.getContext("2d")!;
  context.translate(out.width / 2, out.height / 2);
  context.rotate((turn * Math.PI) / 180);
  context.drawImage(canvas, -width / 2, -height / 2, width, height);
  return out;
}

/** How much was read, and how surely: turned the wrong way, both drop. */
function score({ data }: RecognizeResult): number {
  return data.confidence * Math.log(1 + data.text.replace(/\s/g, "").length);
}

async function uprightTurn(readers: Scheduler, canvas: HTMLCanvasElement): Promise<Turn> {
  const turns: Turn[] = [0, 90, 180, 270];
  const tries = await Promise.all(turns.map((turn) => readers.addJob("recognize", turned(canvas, turn, ROUGH_SCALE), ONLY_UPRIGHT as object)));
  const scores = tries.map(score);
  const best = scores.indexOf(Math.max(...scores));
  // Only turn a page when it's clearly better that way.
  return scores[best] > scores[0] * 1.2 ? turns[best] : 0;
}

/** Lines of text are wide, unless the page lies on its side. */
function isSideways({ data }: RecognizeResult): boolean {
  let [across, down] = [0, 0];
  for (const { bbox } of (data.blocks ?? []).flatMap((block) => block.paragraphs.flatMap(({ lines }) => lines))) {
    across += bbox.x1 - bbox.x0;
    down += bbox.y1 - bbox.y0;
  }
  return down > across;
}

interface Reading {
  /** A one-page PDF with nothing but invisible text, the size of the picture. */
  layer: Uint8Array;
  turn: Turn;
  /** How far the scan leans, in radians. */
  lean: number;
}

async function readPage(readers: Scheduler, canvas: HTMLCanvasElement, straighten: boolean): Promise<Reading | null> {
  const read = (picture: HTMLCanvasElement) =>
    readers.addJob(
      "recognize",
      picture,
      { ...SETTINGS, rotateAuto: straighten, pdfTextOnly: true } as object,
      { text: true, pdf: true, blocks: true },
    );
  let turn: Turn = 0;
  let result = await read(canvas);
  if (straighten && (result.data.confidence < UNSURE || isSideways(result))) {
    turn = await uprightTurn(readers, canvas);
    if (turn) result = await read(turned(canvas, turn));
  }
  const { data } = result;
  if (!data.text.trim() || !data.pdf) return null;
  return { layer: Uint8Array.from(data.pdf), turn, lean: data.rotateRadians ?? 0 };
}

/** Turn what's on the page by a small angle around its middle. The scan itself isn't redrawn, so it stays as sharp. */
function straightenContent(page: PDFPage, radians: number) {
  const box = page.getCropBox();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const [cos, sin] = [Math.cos(radians), Math.sin(radians)];
  const matrix = [cos, sin, -sin, cos, x - x * cos + y * sin, y - x * sin - y * cos].map((v) => v.toFixed(6)).join(" ");
  const { context } = page.doc;
  page.node.normalize();
  page.node.wrapContentStreams(
    context.register(context.stream(`q ${matrix} cm\n`)),
    context.register(context.stream("\nQ")),
  );
}

export interface OcrResult {
  bytes: Uint8Array<ArrayBuffer>;
  pagesRead: number;
}

/** Make these pages (0-based) of a PDF searchable. */
export async function addTextLayer(file: File, scans: number[], languages: string[], straighten: boolean): Promise<OcrResult> {
  const preview = await openPdfForPreview(file);
  let readers: Scheduler | undefined;
  try {
    const doc = await PDFDocument.load(await file.arrayBuffer());
    // Leave a processor free, so the page stays responsive.
    const count = Math.max(1, Math.min(MAX_WORKERS, scans.length, (navigator.hardwareConcurrency || 2) - 1));
    reportProgress("Getting text recognition ready…");
    const scheduler = await startReaders(languages, count);
    readers = scheduler;

    const readings = new Map<number, Reading>();
    const waiting = [...scans];
    let finished = 0;
    reportProgress(`Reading ${scans.length === 1 ? "the page" : `${scans.length} pages`}…`);
    // Only as many pages in memory as there are readers.
    const work = async () => {
      for (let index = waiting.shift(); index !== undefined; index = waiting.shift()) {
        const [width, height] = viewSize(doc.getPage(index));
        const scale = Math.min(READING_DPI / 72, Math.sqrt(MAX_PIXELS / (width * height)));
        const canvas = await drawPage(preview, index + 1, scale);
        const reading = await readPage(scheduler, canvas, straighten);
        canvas.width = canvas.height = 0;
        if (reading) readings.set(index, reading);
        reportProgress(`Read ${++finished} of ${scans.length} pages…`);
      }
    };
    await Promise.all(Array.from({ length: count }, work));

    for (const [index, { layer, turn, lean }] of readings) {
      const page = doc.getPage(index);
      if (lean) straightenContent(page, -lean);
      if (turn) page.setRotation(degrees(page.getRotation().angle + turn));
      const [width, height] = viewSize(page);
      const [text] = await doc.embedPdf(layer);
      page.drawPage(text, { ...placeOnView(page, 0, 0), width, height });
    }
    return { bytes: (await doc.save()) as Uint8Array<ArrayBuffer>, pagesRead: readings.size };
  } finally {
    reportProgress("");
    await readers?.terminate();
    preview.destroy();
  }
}
