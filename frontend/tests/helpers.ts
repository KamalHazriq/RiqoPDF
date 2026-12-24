import { PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, PDFString, StandardFonts, decodePDFRawStream } from "pdf-lib";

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
