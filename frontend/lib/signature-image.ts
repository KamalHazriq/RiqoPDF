/** Pictures of signatures: drawn, typed, or photographed, trimmed to the ink. */

function context(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas.getContext("2d", { willReadFrequently: true })!;
}

export interface SignatureImage {
  dataUrl: string;
  /** Height over width. */
  aspect: number;
}

/** Cut away empty space, so the box around a signature hugs it. Null when there's no ink. */
export function trimInk(source: HTMLCanvasElement): SignatureImage | null {
  const { width, height } = source;
  const { data } = source.getContext("2d")!.getImageData(0, 0, width, height);
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < 16) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = y;
    }
  }
  if (right < left) return null;
  const [inkWidth, inkHeight] = [right - left + 1, bottom - top + 1];
  const out = context(inkWidth, inkHeight);
  out.drawImage(source, left, top, inkWidth, inkHeight, 0, 0, inkWidth, inkHeight);
  return { dataUrl: out.canvas.toDataURL("image/png"), aspect: inkHeight / inkWidth };
}

export const HANDWRITING = '"Snell Roundhand", "Segoe Script", "Dancing Script", "Brush Script MT", "Apple Chancery", cursive';

export function typedSignature(name: string, color: string): SignatureImage | null {
  const font = `italic 160px ${HANDWRITING}`;
  const measure = context(1, 1);
  measure.font = font;
  const canvas = context(measure.measureText(name).width + 160, 360);
  canvas.font = font;
  canvas.fillStyle = color;
  canvas.fillText(name, 80, 220);
  return trimInk(canvas.canvas);
}

const MAX_SIDE = 1600;

/** `clearPaper` makes light areas see-through, for a photo of a signature on paper. */
export async function uploadedSignature(file: File, clearPaper: boolean): Promise<SignatureImage | null> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const shrink = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = context(bitmap.width * shrink, bitmap.height * shrink);
  canvas.drawImage(bitmap, 0, 0, canvas.canvas.width, canvas.canvas.height);
  bitmap.close();
  if (clearPaper) {
    const image = canvas.getImageData(0, 0, canvas.canvas.width, canvas.canvas.height);
    const { data } = image;
    const light = (i: number) => 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];
    // Compare with this photo's own paper, which is rarely pure white.
    const levels: number[] = [];
    for (let i = 0; i < data.length; i += 4 * 97) levels.push(light(i));
    const paper = levels.sort((a, b) => a - b)[Math.floor(levels.length * 0.75)];
    for (let i = 0; i < data.length; i += 4) {
      const ink = (paper * 0.85 - light(i)) / (paper * 0.35);
      data[i + 3] = Math.min(data[i + 3], Math.max(0, Math.min(1, ink)) * 255);
    }
    canvas.putImageData(image, 0, 0);
  }
  return trimInk(canvas.canvas);
}
