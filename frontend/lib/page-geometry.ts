import { degrees, type PDFPage, type Rotation } from "pdf-lib";

/** An area of a page as the reader sees it: percent of the page, from the top left. */
export interface ViewBox {
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
}

/** What's visible of a page, in PDF coordinates, and how far it's turned (clockwise). */
interface View {
  x: number;
  y: number;
  width: number;
  height: number;
  turn: 0 | 90 | 180 | 270;
}

function viewOf(page: PDFPage): View {
  const media = page.getMediaBox();
  const crop = page.getCropBox();
  // A crop box may reach outside the page; viewers only show the overlap.
  const x = Math.max(media.x, crop.x);
  const y = Math.max(media.y, crop.y);
  const right = Math.min(media.x + media.width, crop.x + crop.width);
  const top = Math.min(media.y + media.height, crop.y + crop.height);
  const turn = (((page.getRotation().angle % 360) + 360) % 360) as View["turn"];
  return { x, y, width: right - x, height: top - y, turn };
}

/** Page width and height as the reader sees them, in points. */
export function viewSize(page: PDFPage): [width: number, height: number] {
  const { width, height, turn } = viewOf(page);
  return turn % 180 ? [height, width] : [width, height];
}

/**
 * Where to draw so that something appears at (`right`, `up`) points from the
 * bottom left of the page as seen, upright, or turned `angle` degrees
 * counter-clockwise from there. Without this, drawings land sideways and in
 * the wrong corner on rotated or cropped pages.
 */
export function placeOnView(
  page: PDFPage,
  right: number,
  up: number,
  angle = 0,
): { x: number; y: number; rotate: Rotation } {
  const { x, y, width, height, turn } = viewOf(page);
  const rotate = degrees(turn + angle);
  if (turn === 90) return { x: x + width - up, y: y + right, rotate };
  if (turn === 180) return { x: x + width - right, y: y + height - up, rotate };
  if (turn === 270) return { x: x + up, y: y + height - right, rotate };
  return { x: x + right, y: y + up, rotate };
}

/** A view box in points from the bottom left of the page as seen. */
export function boxInPoints(page: PDFPage, box: ViewBox) {
  const [pageWidth, pageHeight] = viewSize(page);
  const width = (box.wPct / 100) * pageWidth;
  const height = (box.hPct / 100) * pageHeight;
  return { right: (box.xPct / 100) * pageWidth, up: pageHeight - (box.yPct / 100) * pageHeight - height, width, height };
}

/** A view box as a plain PDF rectangle, for crop boxes and form fields. */
export function boxOnPage(page: PDFPage, box: ViewBox) {
  const { right, up, width, height } = boxInPoints(page, box);
  const a = placeOnView(page, right, up);
  const b = placeOnView(page, right + width, up + height);
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

/** The reverse of boxOnPage: where a PDF rectangle shows up. */
export function boxAsSeen(page: PDFPage, rect: { x: number; y: number; width: number; height: number }): ViewBox {
  const view = viewOf(page);
  const [pageWidth, pageHeight] = viewSize(page);
  const corners = [
    [rect.x, rect.y],
    [rect.x + rect.width, rect.y + rect.height],
  ].map(([px, py]) => {
    const [dx, dy] = [px - view.x, py - view.y];
    if (view.turn === 90) return [dy, view.width - dx];
    if (view.turn === 180) return [view.width - dx, view.height - dy];
    if (view.turn === 270) return [view.height - dy, dx];
    return [dx, dy];
  });
  const [right, up] = [Math.min(corners[0][0], corners[1][0]), Math.min(corners[0][1], corners[1][1])];
  const [width, height] = [Math.abs(corners[0][0] - corners[1][0]), Math.abs(corners[0][1] - corners[1][1])];
  return {
    xPct: (right / pageWidth) * 100,
    yPct: ((pageHeight - up - height) / pageHeight) * 100,
    wPct: (width / pageWidth) * 100,
    hPct: (height / pageHeight) * 100,
  };
}
