import { prepare, runPrepared } from "./engine";

/** One paragraph, heading or table cell, as backend/app/engine/read_text.py lists them. */
export interface Paragraph {
  page: number;
  text: string;
  /** Simple HTML, or empty when there's nothing to translate, as in a number. */
  html: string;
  size: number;
}

export interface ReadText {
  /** The file, with its scanned pages made readable. */
  source: File;
  paragraphs: Paragraph[];
  /** Lines that were left out because they're turned on their side. */
  sideways: number;
}

/** `scanLanguage` is a Tesseract code. Without it, a file with scans is refused with `cantRead`. */
export async function readText(file: File, scanLanguage?: string, cantRead?: string): Promise<ReadText> {
  const source = await prepare("read-text", file, scanLanguage, cantRead);
  const response = await runPrepared("read-text", source, {});
  return { source, paragraphs: await response.json(), sideways: Number(response.headers.get("x-sideways-lines")) };
}
