import type { PDFDocument, PDFImage } from "pdf-lib";
import { ApiError } from "./api";

export const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/gif,image/bmp,image/avif";
const ORIENTATION_TAG = 0x0112;

/**
 * How a JPEG says it should be turned: 1 is upright. Phones store photos
 * sideways with this note, which PDF viewers ignore.
 */
export function jpegOrientation(bytes: ArrayBuffer): number {
  const view = new DataView(bytes);
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return 1;
  let offset = 2;
  while (offset + 4 < view.byteLength) {
    const marker = view.getUint16(offset);
    const length = view.getUint16(offset + 2);
    if (marker === 0xffe1 && offset + 18 < view.byteLength && view.getUint32(offset + 4) === 0x45786966 /* "Exif" */) {
      const tiff = offset + 10;
      const little = view.getUint16(tiff) === 0x4949;
      const directory = tiff + view.getUint32(tiff + 4, little);
      if (directory + 2 > view.byteLength) return 1;
      const entries = view.getUint16(directory, little);
      for (let i = 0; i < entries; i++) {
        const entry = directory + 2 + i * 12;
        if (entry + 12 > view.byteLength) return 1;
        if (view.getUint16(entry, little) === ORIENTATION_TAG) return view.getUint16(entry + 8, little);
      }
      return 1;
    }
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return 1;
    offset += 2 + length;
  }
  return 1;
}

async function redraw(file: Blob, type: "image/jpeg" | "image/png"): Promise<ArrayBuffer> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new ApiError(`Your browser can't open ${file instanceof File ? file.name : "this image"}. Save it as a JPG or PNG and try again.`);
  }
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.95));
  if (!blob) throw new ApiError("This image is too large for your browser to process.");
  return blob.arrayBuffer();
}

/** A picture as a data URL pdf-lib can embed, the right way up, and its height over width. */
export async function toDataUrl(file: File): Promise<{ dataUrl: string; aspect: number }> {
  const bytes = await file.arrayBuffer();
  const isPhoto = new DataView(bytes).getUint16(0) === 0xffd8;
  const keep = isPhoto ? jpegOrientation(bytes) === 1 : file.type === "image/png";
  const type = isPhoto ? "image/jpeg" : "image/png";
  const blob = new Blob([keep ? bytes : await redraw(file, type)], { type });
  const { width, height } = await createImageBitmap(blob);
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  return { dataUrl, aspect: height / width };
}

/** Embed any image the browser can open, the right way up. JPG and PNG files keep their exact quality. */
export async function embedImage(doc: PDFDocument, file: File): Promise<PDFImage> {
  const bytes = await file.arrayBuffer();
  const start = new Uint8Array(bytes.slice(0, 4));
  try {
    // Go by the file's content: names and types are often wrong.
    if (start[0] === 0xff && start[1] === 0xd8 && jpegOrientation(bytes) === 1) return await doc.embedJpg(bytes);
    if (start[0] === 0x89 && start[1] === 0x50) return await doc.embedPng(bytes);
  } catch {
    // An unusual variant pdf-lib can't read; the browser may still manage.
  }
  const isPhoto = start[0] === 0xff && start[1] === 0xd8;
  return isPhoto ? doc.embedJpg(await redraw(file, "image/jpeg")) : doc.embedPng(await redraw(file, "image/png"));
}
