import { PDFAcroNonTerminal, PDFDict, PDFDocument, PDFName } from "pdf-lib";

export interface PdfFacts {
  encrypted: boolean;
  signed: boolean;
  hasFormFields: boolean;
  /** Fonts the PDF names but doesn't carry, so every viewer substitutes them. */
  missingFonts: string[];
}

/** Parsing happens on the main thread, so very large files are skipped. */
const MAX_INSPECT_BYTES = 40 * 1024 * 1024;

/** Every PDF viewer ships these, or an exact-width stand-in. */
const UNIVERSAL_FONTS = /^(Helvetica|Times|Courier|Symbol|ZapfDingbats|Arial|TimesNewRoman|CourierNew)/;

function findMissingFonts(doc: PDFDocument): string[] {
  const missing = new Set<string>();
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict) || object.get(PDFName.of("Type")) !== PDFName.of("Font")) continue;
    const subtype = object.get(PDFName.of("Subtype"));
    // Type3 fonts are drawn by the PDF itself; Type0 wraps another font dict.
    if (subtype === PDFName.of("Type3") || subtype === PDFName.of("Type0")) continue;
    const baseFont = object.get(PDFName.of("BaseFont"));
    if (!(baseFont instanceof PDFName)) continue;
    const name = baseFont.decodeText().replace(/^[A-Z]{6}\+/, "");
    if (UNIVERSAL_FONTS.test(name)) continue;
    const descriptor = object.lookup(PDFName.of("FontDescriptor"));
    const embedded =
      descriptor instanceof PDFDict &&
      ["FontFile", "FontFile2", "FontFile3"].some((key) => descriptor.has(PDFName.of(key)));
    if (!embedded) missing.add(name);
  }
  return [...missing].sort();
}

function isSigned(doc: PDFDocument): boolean {
  // Only a completed signature has a ByteRange; an empty signature field doesn't.
  return doc.context
    .enumerateIndirectObjects()
    .some(([, object]) => object instanceof PDFDict && object.has(PDFName.of("ByteRange")));
}

function hasFillableFields(doc: PDFDocument): boolean {
  const fields = doc.catalog.getAcroForm()?.getAllFields() ?? [];
  return fields.some(([field]) => !(field instanceof PDFAcroNonTerminal) && field.getInheritableAttribute(PDFName.of("FT")) !== PDFName.of("Sig"));
}

async function inspect(file: File): Promise<PdfFacts | null> {
  if (file.size > MAX_INSPECT_BYTES) return null;
  try {
    const doc = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false });
    return {
      encrypted: false,
      signed: isSigned(doc),
      hasFormFields: hasFillableFields(doc),
      missingFonts: findMissingFonts(doc),
    };
  } catch (err) {
    // pdf-lib's error classes don't survive `instanceof` in its build output.
    if (err instanceof Error && /encrypted/i.test(err.message)) {
      return { encrypted: true, signed: false, hasFormFields: false, missingFonts: [] };
    }
    return null; // Unreadable: the tool itself will explain when it runs.
  }
}

const cache = new WeakMap<File, Promise<PdfFacts | null>>();

/** What's in this PDF that a tool might change. Runs in the browser; null when unknown. */
export function inspectPdf(file: File): Promise<PdfFacts | null> {
  let result = cache.get(file);
  if (!result) {
    result = inspect(file);
    cache.set(file, result);
  }
  return result;
}
