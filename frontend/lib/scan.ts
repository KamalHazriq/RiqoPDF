/** Turning a photo of a piece of paper into a flat, clean page. All in the browser. */

export interface Point {
  x: number;
  y: number;
}
/** Top left, top right, bottom right, bottom left, as shares of the photo (0 to 1). */
export type Corners = [Point, Point, Point, Point];
export type Look = "color" | "grey" | "ink";

export type PaperSize = "a4" | "letter";
/** Height over width. */
const PAPER_SHAPES: Record<PaperSize, number> = { a4: Math.SQRT2, letter: 11 / 8.5 };

export const WHOLE_PHOTO: Corners = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];

/** About 250 DPI for an A4 page: sharp enough to read and to run OCR on. */
const MAX_SIDE = 2900;

function canvasOf(width: number, height: number) {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [Math.max(1, Math.round(width)), Math.max(1, Math.round(height))];
  return canvas.getContext("2d", { willReadFrequently: true })!;
}

export async function loadPhoto(file: File): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const shrink = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const context = canvasOf(bitmap.width * shrink, bitmap.height * shrink);
  context.drawImage(bitmap, 0, 0, context.canvas.width, context.canvas.height);
  bitmap.close();
  return context.canvas;
}

function greyLevels({ data }: ImageData): Uint8Array {
  const grey = new Uint8Array(data.length / 4);
  for (let i = 0; i < grey.length; i++) grey[i] = 0.3 * data[i * 4] + 0.59 * data[i * 4 + 1] + 0.11 * data[i * 4 + 2];
  return grey;
}

/** The brightness that best separates light from dark (Otsu's method). */
function threshold(grey: Uint8Array): number {
  const histogram = new Array(256).fill(0);
  for (const level of grey) histogram[level]++;
  const total = grey.length;
  const sum = histogram.reduce((acc, count, level) => acc + count * level, 0);
  let [best, bestSpread, dark, darkSum] = [128, -1, 0, 0];
  for (let level = 0; level < 256; level++) {
    dark += histogram[level];
    darkSum += level * histogram[level];
    if (!dark || dark === total) continue;
    const gap = darkSum / dark - (sum - darkSum) / (total - dark);
    const spread = dark * (total - dark) * gap * gap;
    if (spread > bestSpread) [best, bestSpread] = [level, spread];
  }
  return best;
}

function areaOf(corners: Corners): number {
  return Math.abs(corners.reduce((sum, p, i) => sum + p.x * corners[(i + 1) % 4].y - corners[(i + 1) % 4].x * p.y, 0)) / 2;
}

/** Guess where the paper is: the largest light patch. The whole photo when that isn't clear. */
export function findPaper(photo: HTMLCanvasElement): Corners {
  const scale = 240 / Math.max(photo.width, photo.height);
  const context = canvasOf(photo.width * scale, photo.height * scale);
  const { width, height } = context.canvas;
  context.filter = "blur(1.5px)"; // So writing doesn't cut the paper into pieces.
  context.drawImage(photo, 0, 0, width, height);
  const grey = greyLevels(context.getImageData(0, 0, width, height));
  const light = threshold(grey);

  const seen = new Uint8Array(grey.length);
  let paper: number[] = [];
  for (let start = 0; start < grey.length; start++) {
    if (seen[start] || grey[start] <= light) continue;
    const patch = [start];
    seen[start] = 1;
    for (let i = 0; i < patch.length; i++) {
      const [x, y] = [patch[i] % width, Math.floor(patch[i] / width)];
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        const next = ny * width + nx;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height || seen[next] || grey[next] <= light) continue;
        seen[next] = 1;
        patch.push(next);
      }
    }
    if (patch.length > paper.length) paper = patch;
  }
  if (!paper.length) return WHOLE_PHOTO;

  // Its corners are the points furthest along the diagonals.
  const furthest = (score: (x: number, y: number) => number): Point => {
    let [best, bestScore] = [paper[0], -Infinity];
    for (const pixel of paper) {
      const value = score(pixel % width, Math.floor(pixel / width));
      if (value > bestScore) [best, bestScore] = [pixel, value];
    }
    return { x: (best % width) / (width - 1), y: Math.floor(best / width) / (height - 1) };
  };
  const corners: Corners = [furthest((x, y) => -x - y), furthest((x, y) => x - y), furthest((x, y) => x + y), furthest((x, y) => y - x)];
  const area = areaOf(corners);
  // A sheet fills its four corners; a lamp or a hand doesn't.
  const filled = paper.length / grey.length / area;
  if (area < 0.15 || area > 0.97 || filled < 0.8) return WHOLE_PHOTO;
  // A hair inside the edge, so no sliver of the table shows.
  const middle = { x: corners.reduce((sum, p) => sum + p.x / 4, 0), y: corners.reduce((sum, p) => sum + p.y / 4, 0) };
  return corners.map((p) => ({ x: p.x + (middle.x - p.x) * 0.012, y: p.y + (middle.y - p.y) * 0.012 })) as Corners;
}

/** The 8 numbers of the perspective that maps the unit square onto four points. */
function perspective([p0, p1, p2, p3]: Corners): number[] {
  const [dx1, dx2, sx] = [p1.x - p2.x, p3.x - p2.x, p0.x - p1.x + p2.x - p3.x];
  const [dy1, dy2, sy] = [p1.y - p2.y, p3.y - p2.y, p0.y - p1.y + p2.y - p3.y];
  const det = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (sx * dy2 - dx2 * sy) / det;
  const h = (dx1 * sy - sx * dy1) / det;
  return [p1.x - p0.x + g * p1.x, p3.x - p0.x + h * p3.x, p0.x, p1.y - p0.y + g * p1.y, p3.y - p0.y + h * p3.y, p0.y, g, h];
}

function flatten(photo: HTMLCanvasElement, corners: Corners, paper?: PaperSize): CanvasRenderingContext2D {
  const { width: photoWidth, height: photoHeight } = photo;
  const points = corners.map(({ x, y }) => ({ x: x * (photoWidth - 1), y: y * (photoHeight - 1) })) as Corners;
  const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  let width = Math.round(Math.max(distance(points[0], points[1]), distance(points[3], points[2]))) + 1;
  let height = Math.round(Math.max(distance(points[0], points[3]), distance(points[1], points[2]))) + 1;
  // A photo taken at an angle squashes the sheet. If it could be the chosen paper, give it that shape back.
  if (paper && corners !== WHOLE_PHOTO) {
    const shape = height > width ? PAPER_SHAPES[paper] : 1 / PAPER_SHAPES[paper];
    const stretch = shape / (height / width);
    if (stretch > 1 && stretch < 1.25) height = Math.round(height * stretch);
    else if (stretch < 1 && stretch > 0.8) width = Math.round(width / stretch);
  }
  const source = photo.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, photoWidth, photoHeight).data;
  const context = canvasOf(width, height);
  const out = context.createImageData(width, height);
  const [a, b, c, d, e, f, g, h] = perspective(points);
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const [u, v] = [column / (width - 1), row / (height - 1)];
      const w = g * u + h * v + 1;
      const x = Math.min(photoWidth - 1.001, Math.max(0, (a * u + b * v + c) / w));
      const y = Math.min(photoHeight - 1.001, Math.max(0, (d * u + e * v + f) / w));
      const [x0, y0] = [Math.floor(x), Math.floor(y)];
      const [fx, fy] = [x - x0, y - y0];
      const from = (y0 * photoWidth + x0) * 4;
      const to = (row * width + column) * 4;
      for (let channel = 0; channel < 3; channel++) {
        const i = from + channel;
        out.data[to + channel] =
          (source[i] * (1 - fx) + source[i + 4] * fx) * (1 - fy) +
          (source[i + photoWidth * 4] * (1 - fx) + source[i + photoWidth * 4 + 4] * fx) * fy;
      }
      out.data[to + 3] = 255;
    }
  }
  context.putImageData(out, 0, 0);
  return context;
}

/** Up to about a quarter of the page across, a dark patch is something printed, not a shadow. */
const PATCH_CELLS = 8;

/** Give dark patches the brightness of the paper around them: grow the light areas, then shrink them back. */
function fillDarkPatches({ data, width, height }: ImageData) {
  const sweep = (pick: (...values: number[]) => number, stride: number, count: number, lines: number, lineStride: number) => {
    for (let channel = 0; channel < 3; channel++) {
      for (let line = 0; line < lines; line++) {
        const at = (i: number) => (line * lineStride + i * stride) * 4 + channel;
        const values = Array.from({ length: count }, (_, i) => data[at(i)]);
        for (let i = 0; i < count; i++) data[at(i)] = pick(...values.slice(Math.max(0, i - PATCH_CELLS), i + PATCH_CELLS + 1));
      }
    }
  };
  const measured = data.slice();
  for (const pick of [Math.max, Math.min]) {
    sweep(pick, 1, width, height, width);
    sweep(pick, width, height, width, 1);
  }
  // Anything close to the paper around it is paper in a softer light: keep what was measured.
  for (let i = 0; i < data.length; i++) if (measured[i] > data[i] * 0.88) data[i] = measured[i];
}

/** The paper's own brightness around each spot, so shadows can be divided away. */
function lighting(page: HTMLCanvasElement): Uint8ClampedArray {
  const { width, height } = page;
  const cell = Math.max(8, Math.round(Math.max(width, height) / 60));
  const [columns, rows] = [Math.ceil(width / cell), Math.ceil(height / cell)];
  const { data } = page.getContext("2d")!.getImageData(0, 0, width, height);
  const small = canvasOf(columns, rows);
  const cells = small.createImageData(columns, rows);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      // The light end of each cell is paper, unless it's all ink.
      const levels: number[][] = [[], [], []];
      for (let y = row * cell; y < Math.min(height, (row + 1) * cell); y += 2) {
        for (let x = column * cell; x < Math.min(width, (column + 1) * cell); x += 2) {
          for (let channel = 0; channel < 3; channel++) levels[channel].push(data[(y * width + x) * 4 + channel]);
        }
      }
      for (let channel = 0; channel < 3; channel++) {
        const sorted = levels[channel].sort((p, q) => p - q);
        cells.data[(row * columns + column) * 4 + channel] = sorted[Math.floor(sorted.length * 0.9)];
      }
      cells.data[(row * columns + column) * 4 + 3] = 255;
    }
  }
  fillDarkPatches(cells);
  small.putImageData(cells, 0, 0);
  const big = canvasOf(width, height);
  big.imageSmoothingQuality = "high";
  big.filter = `blur(${cell / 2}px)`;
  // Drawn a little larger, so the blur doesn't fade the edges.
  big.drawImage(small.canvas, -cell, -cell, width + 2 * cell, height + 2 * cell);
  return big.getImageData(0, 0, width, height).data;
}

function clean(page: CanvasRenderingContext2D, look: Look) {
  const { width, height } = page.canvas;
  const light = lighting(page.canvas);
  const image = page.getImageData(0, 0, width, height);
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    const even = [0, 1, 2].map((channel) => (data[i + channel] / Math.max(light[i + channel], 40)) * 255);
    if (look === "color") {
      for (let channel = 0; channel < 3; channel++) data[i + channel] = (even[channel] - 12) * 1.1;
      continue;
    }
    const grey = 0.3 * even[0] + 0.59 * even[1] + 0.11 * even[2];
    // "ink" is near black and white; a soft step keeps letters smooth.
    data[i] = data[i + 1] = data[i + 2] = look === "ink" ? (grey - 150) * 4 : (grey - 12) * 1.1;
  }
  page.putImageData(image, 0, 0);
}

/** `quarterTurns` are clockwise. */
export function makePage(photo: HTMLCanvasElement, corners: Corners, look: Look | "photo", quarterTurns: number, paper?: PaperSize): HTMLCanvasElement {
  const page = flatten(photo, corners, paper);
  if (look !== "photo") clean(page, look);
  const turns = ((quarterTurns % 4) + 4) % 4;
  if (!turns) return page.canvas;
  const { width, height } = page.canvas;
  const turned = canvasOf(turns % 2 ? height : width, turns % 2 ? width : height);
  turned.translate(turned.canvas.width / 2, turned.canvas.height / 2);
  turned.rotate((turns * Math.PI) / 2);
  turned.drawImage(page.canvas, -width / 2, -height / 2);
  return turned.canvas;
}

export async function toJpeg(canvas: HTMLCanvasElement, name: string): Promise<File> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  return new File([blob!], name, { type: "image/jpeg" });
}
