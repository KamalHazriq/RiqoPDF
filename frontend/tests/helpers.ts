import { clientEngines } from "../lib/client-tools";
import { PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, PDFString, StandardFonts, decodePDFRawStream, degrees } from "pdf-lib";

/** Text drawn on page 2 of samplePdf. */
export const SECRET = "SECRET-4471";

/**
 * Three pages of different widths (101, 102, 103 pt) so a test can tell them
 * apart. Page 1 links to pages 2 and 3 like a table of contents; pages 1 and
 * 2 hold widgets of the same form field.
 */
export async function samplePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = [101, 102, 103].map((width) => doc.addPage([width, 200]));
  pages.forEach((page, i) => page.drawText(`Page ${i + 1}`, { x: 10, y: 150, size: 20, font }));
  pages[1].drawText(SECRET, { x: 10, y: 100, size: 10, font });

  const field = doc.getForm().createTextField("shared");
  field.addToPage(pages[0], { x: 10, y: 20, width: 80, height: 20 });
  field.addToPage(pages[1], { x: 10, y: 20, width: 80, height: 20 });
  field.setText("typed");

  for (const target of [pages[1], pages[2]]) {
    pages[0].node.addAnnot(
      doc.context.register(
        doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [10, 140, 90, 170], Dest: [target.ref, "Fit"] }),
      ),
    );
  }
  return doc.save();
}

export function toFile(bytes: Uint8Array, name = "sample.pdf"): File {
  return new File([bytes as BlobPart], name, { type: "application/pdf" });
}

export function formData(fields: Record<string, string | File | File[]>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    for (const entry of Array.isArray(value) ? value : [value]) data.append(key, entry);
  }
  return data;
}

export async function pageWidths(bytes: Uint8Array | ArrayBuffer): Promise<number[]> {
  return (await PDFDocument.load(bytes)).getPages().map((page) => page.getWidth());
}

/** Every stream in the file, decoded, whether or not any page uses it. */
export async function allStreams(bytes: Uint8Array | ArrayBuffer): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  return doc.context
    .enumerateIndirectObjects()
    .filter((entry): entry is [PDFRef, PDFRawStream] => entry[1] instanceof PDFRawStream)
    .map(([, stream]) => Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1"))
    .join("\n");
}

/** drawText writes text as hex. */
export function drawn(text: string): string {
  return Buffer.from(text, "latin1").toString("hex").toUpperCase();
}

export async function countPageObjects(bytes: ArrayBuffer): Promise<number> {
  const doc = await PDFDocument.load(bytes);
  return doc.context
    .enumerateIndirectObjects()
    .filter(([, object]) => object instanceof PDFDict && object.get(PDFName.of("Type")) === PDFName.of("Page")).length;
}

/** Marks a PDF as digitally signed, the way a finished signature shows up in the file. */
export async function signedPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await samplePdf());
  doc.context.register(
    doc.context.obj({ Type: "Sig", Filter: "Adobe.PPKLite", ByteRange: [0, 1, 2, 3], Contents: PDFString.of("x") }),
  );
  return doc.save();
}

/** Run a browser tool and get the bytes of its result. */
export async function run(tool: string, fields: Parameters<typeof formData>[0]): Promise<ArrayBuffer> {
  return (await clientEngines[tool](formData(fields))).arrayBuffer();
}

export interface SeenText {
  page: number;
  text: string;
  /** Where the text starts, in points from the top left of the page as a viewer shows it. */
  x: number;
  y: number;
  /** Degrees counter-clockwise from upright. */
  angle: number;
  size: number;
}

/** All text, positioned the way a PDF viewer shows it: after page rotation and cropping. */
export async function seenText(bytes: ArrayBuffer): Promise<SeenText[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: bytes.slice(0), verbosity: 0 }).promise;
  const found: SeenText[] = [];
  for (let number = 1; number <= doc.numPages; number++) {
    const page = await doc.getPage(number);
    const viewport = page.getViewport({ scale: 1 });
    for (const item of (await page.getTextContent()).items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const [a, b, , , x, y] = pdfjs.Util.transform(viewport.transform, item.transform);
      found.push({ page: number, text: item.str, x, y, angle: Math.round((Math.atan2(-b, a) * 180) / Math.PI) + 0, size: Math.hypot(a, b) });
    }
  }
  return found;
}

/** A blank page stored sideways or upside down, and optionally cropped, that shows as 300 x 400. */
export async function blankPage(turn = 0, cropped = false): Promise<File> {
  const doc = await PDFDocument.create();
  const [width, height] = turn % 180 ? [400, 300] : [300, 400];
  const page = doc.addPage(cropped ? [width + 90, height + 70] : [width, height]);
  if (cropped) page.setCropBox(50, 30, width, height);
  page.setRotation(degrees(turn));
  return toFile(await doc.save());
}
