import { diffArrays } from "diff";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { ViewBox } from "./page-geometry";
import { loadPdfjs } from "./pdf-thumbnail";

export interface Word extends ViewBox {
  text: string;
  page: number; // 0-based
}

export interface Change {
  kind: "added" | "removed" | "changed";
  before: Word[];
  after: Word[];
  /** The page to show on each side, also where a side has nothing. */
  beforePage: number;
  afterPage: number;
}

/** Give up on documents with almost nothing in common, rather than freeze. */
const TIME_LIMIT_MS = 8000;

function union(a: ViewBox, b: ViewBox): ViewBox {
  const [xPct, yPct] = [Math.min(a.xPct, b.xPct), Math.min(a.yPct, b.yPct)];
  return {
    xPct,
    yPct,
    wPct: Math.max(a.xPct + a.wPct, b.xPct + b.wPct) - xPct,
    hPct: Math.max(a.yPct + a.hPct, b.yPct + b.hPct) - yPct,
  };
}

/** How far along its line each character starts, going by a typical font. */
function lineMeter(text: string, context: CanvasRenderingContext2D): (index: number) => number {
  const total = context.measureText(text).width || 1;
  return (index) => context.measureText(text.slice(0, index)).width / total;
}

/** Every word in the document, in reading order, and where it is. */
export async function readWords(doc: PDFDocumentProxy): Promise<Word[]> {
  const { Util } = await loadPdfjs();
  const words: Word[] = [];
  const context = document.createElement("canvas").getContext("2d")!;
  context.font = "100px Helvetica, Arial, sans-serif";
  for (let page = 0; page < doc.numPages; page++) {
    const proxy = await doc.getPage(page + 1);
    const viewport = proxy.getViewport({ scale: 1 });
    const { items } = await proxy.getTextContent();
    let unfinished = false; // PDFs often cut a word into several pieces.
    for (const item of items) {
      if (!("str" in item)) continue;
      const [a, b, c, d, x, y] = Util.transform(viewport.transform, item.transform);
      // Unit vectors along the line and up from it, however the text is turned.
      const [along, up] = [Math.hypot(a, b) || 1, Math.hypot(c, d) || 1];
      const height = item.height || up;
      const boxOf = (from: number, to: number): ViewBox => {
        const corners = [from, to].flatMap((share) =>
          [-0.2, 0.9].map((rise) => [
            x + (a / along) * item.width * share + (c / up) * height * rise,
            y + (b / along) * item.width * share + (d / up) * height * rise,
          ]),
        );
        const [xs, ys] = [corners.map((p) => p[0]), corners.map((p) => p[1])];
        const [left, top] = [Math.min(...xs), Math.min(...ys)];
        return {
          xPct: (left / viewport.width) * 100,
          yPct: (top / viewport.height) * 100,
          wPct: ((Math.max(...xs) - left) / viewport.width) * 100,
          hPct: ((Math.max(...ys) - top) / viewport.height) * 100,
        };
      };
      const shareAt = lineMeter(item.str, context);
      for (const match of item.str.matchAll(/\S+/g)) {
        const [from, to] = [shareAt(match.index), shareAt(match.index + match[0].length)];
        const last = words.at(-1);
        if (unfinished && match.index === 0 && last) {
          Object.assign(last, union(last, boxOf(from, to)), { text: last.text + match[0].normalize("NFKC") });
        } else {
          words.push({ text: match[0].normalize("NFKC"), page, ...boxOf(from, to) });
        }
      }
      if (item.str) unfinished = /\S$/.test(item.str);
      if (item.hasEOL) unfinished = false;
    }
  }
  return words;
}

/** What changed between two documents, or null when they have too little in common. */
export function compareWords(before: Word[], after: Word[]): Change[] | null {
  const parts = diffArrays(
    before.map((word) => word.text),
    after.map((word) => word.text),
    { timeout: TIME_LIMIT_MS },
  );
  if (!parts) return null;

  const changes: Change[] = [];
  let [i, j] = [0, 0];
  let current: Change | null = null;
  for (const { added, removed, count } of parts) {
    if (!added && !removed) {
      current = null;
      i += count;
      j += count;
      continue;
    }
    if (!current) {
      const pageAt = (words: Word[], index: number) => (words[index] ?? words.at(-1))?.page ?? 0;
      current = { kind: "changed", before: [], after: [], beforePage: pageAt(before, i), afterPage: pageAt(after, j) };
      changes.push(current);
    }
    if (removed) current.before = before.slice(i, (i += count));
    else current.after = after.slice(j, (j += count));
    current.kind = !current.after.length ? "removed" : !current.before.length ? "added" : "changed";
  }
  return changes;
}

/** Symbol fonts use private character codes, mostly for bullets, that nothing else can show. */
const textOf = (words: Word[]) => words.map((word) => word.text.replace(/[\ue000-\uf8ff]/g, "•")).join(" ");

export function describeChange({ kind, before, after }: Change): { before: string; after: string; label: string } {
  return { before: textOf(before), after: textOf(after), label: { added: "Added", removed: "Removed", changed: "Changed" }[kind] };
}

export function changeReport(beforeName: string, afterName: string, changes: Change[]): string {
  const entries = changes.map((change, i) => {
    const { before, after, label } = describeChange(change);
    const lines = [`${i + 1}. ${label} (page ${change.beforePage + 1} of the original, page ${change.afterPage + 1} of the new version)`];
    if (before) lines.push(`   - ${before}`);
    if (after) lines.push(`   + ${after}`);
    return lines.join("\n");
  });
  return [`Original: ${beforeName}`, `New version: ${afterName}`, `Changes in the text: ${changes.length}`, "", ...entries, ""].join("\n");
}

/** Both pages in one picture: only in the original is red, only in the new version is blue. */
export async function overlayPages(before: PDFDocumentProxy, after: PDFDocumentProxy, page: number, width: number): Promise<string> {
  const layers = await Promise.all(
    [before, after].map(async (doc) => {
      if (page >= doc.numPages) return null;
      const proxy = await doc.getPage(page + 1);
      const viewport = proxy.getViewport({ scale: width / proxy.getViewport({ scale: 1 }).width });
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [width, viewport.height];
      await proxy.render({ canvasContext: canvas.getContext("2d")!, viewport }).promise;
      return canvas;
    }),
  );
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [width, Math.max(...layers.map((layer) => layer?.height ?? 0))];
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  const [a, b] = layers.map((layer) => {
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    if (layer) context.drawImage(layer, 0, 0);
    return context.getImageData(0, 0, canvas.width, canvas.height);
  });
  const out = context.createImageData(canvas.width, canvas.height);
  const light = (data: Uint8ClampedArray, i: number) => 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];
  for (let i = 0; i < out.data.length; i += 4) {
    const [inBefore, inAfter] = [light(a.data, i), light(b.data, i)];
    out.data[i] = inAfter;
    out.data[i + 1] = Math.min(inBefore, inAfter);
    out.data[i + 2] = inBefore;
    out.data[i + 3] = 255;
  }
  context.putImageData(out, 0, 0);
  return canvas.toDataURL("image/png");
}
