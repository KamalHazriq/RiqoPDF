import {
  BlendMode,
  LineCapStyle,
  LineJoinStyle,
  PDFDocument,
  type PDFImage,
  type PDFPage,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  setLineCap,
  setLineJoin,
  setLineWidth,
  setStrokingColor,
  stroke,
} from "pdf-lib";
import { boxInPoints, boxOnPage, placeOnView } from "./page-geometry";
import { DEFAULT_THICKNESS, type Annotation } from "./pdf-editor-types";
import { hexColor, imageStamp, textStamp } from "./stamps";

/** A stroke through points given in points from the bottom left of the page as seen. */
function drawStroke(page: PDFPage, points: [number, number][], color: string, thickness: number) {
  if (!points.length) return;
  const onPage = points.map(([right, up]) => placeOnView(page, right, up));
  const [first, ...rest] = onPage;
  page.pushOperators(
    pushGraphicsState(),
    setLineWidth(thickness),
    setStrokingColor(hexColor(color)),
    setLineCap(LineCapStyle.Round),
    setLineJoin(LineJoinStyle.Round),
    moveTo(first.x, first.y),
    // A stroke with no length still draws its round cap, which makes a dot.
    ...(rest.length ? rest : [first]).map(({ x, y }) => lineTo(x, y)),
    stroke(),
    popGraphicsState(),
  );
}

/** The two short strokes at the end of an arrow. */
export function arrowHead([x0, y0]: [number, number], [x1, y1]: [number, number], thickness: number): [number, number][] {
  const direction = Math.atan2(y1 - y0, x1 - x0);
  const size = Math.min(8 + thickness * 3, Math.hypot(x1 - x0, y1 - y0) / 2);
  const wing = (side: number): [number, number] => [
    x1 - size * Math.cos(direction + (side * Math.PI) / 6),
    y1 - size * Math.sin(direction + (side * Math.PI) / 6),
  ];
  return [wing(1), [x1, y1], wing(-1)];
}

/** Draws annotations onto a PDF, where the reader placed them, on any page rotation. */
export async function annotate(doc: PDFDocument, annotations: Annotation[]): Promise<void> {
  const pages = doc.getPages();
  // The same signature on twenty pages should be in the file once.
  const images = new Map<string, Promise<PDFImage>>();

  for (const ann of annotations) {
    const page = pages[ann.page];
    if (!page) continue;
    const { right, up, width, height } = boxInPoints(page, ann);

    if (ann.type === "text") {
      if (!ann.text.trim()) continue;
      const stamp = await textStamp(doc, ann.text, { ...ann, size: ann.fontSize }, width);
      stamp.draw(page, right, up + height - stamp.height);
    } else if (ann.type === "image") {
      let image = images.get(ann.dataUrl);
      if (!image) {
        image = ann.dataUrl.startsWith("data:image/png") ? doc.embedPng(ann.dataUrl) : doc.embedJpg(ann.dataUrl);
        images.set(ann.dataUrl, image);
      }
      imageStamp(await image, width, height).draw(page, right, up);
    } else if (ann.type === "draw") {
      const points = ann.points.map(([x, y]): [number, number] => [right + x * width, up + height - y * height]);
      drawStroke(page, points, ann.color, ann.thickness);
    } else if (ann.type === "line" || ann.type === "arrow") {
      const [bottom, top] = [up, up + height];
      let start: [number, number] = [right, ann.rising ? bottom : top];
      let end: [number, number] = [right + width, ann.rising ? top : bottom];
      if (ann.leftward) [start, end] = [end, start];
      const thickness = ann.thickness ?? DEFAULT_THICKNESS;
      drawStroke(page, [start, end], ann.color, thickness);
      if (ann.type === "arrow") drawStroke(page, arrowHead(start, end, thickness), ann.color, thickness);
    } else {
      const box = boxOnPage(page, ann);
      const color = hexColor(ann.color);
      const borderWidth = ann.thickness ?? DEFAULT_THICKNESS;
      if (ann.type === "highlight") {
        // Multiply tints the paper but leaves the text its full colour, like a real highlighter.
        page.drawRectangle({ ...box, color, blendMode: BlendMode.Multiply });
      } else if (ann.type === "cover") {
        page.drawRectangle({ ...box, color });
      } else if (ann.type === "rectangle") {
        page.drawRectangle({ ...box, borderColor: color, borderWidth });
      } else {
        page.drawEllipse({
          x: box.x + box.width / 2,
          y: box.y + box.height / 2,
          xScale: box.width / 2,
          yScale: box.height / 2,
          borderColor: color,
          borderWidth,
        });
      }
    }
  }
}
