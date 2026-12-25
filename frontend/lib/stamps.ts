import { PDFArray, PDFDocument, PDFFont, PDFName, PDFPage, StandardFonts, rgb, type PDFImage } from "pdf-lib";
import { ApiError } from "./api";
import { placeOnView } from "./page-geometry";

export type FontFamily = "sans" | "serif" | "mono";

export interface TextStyle {
  size: number; // points
  color: string; // "#rrggbb"
  bold?: boolean;
  italic?: boolean;
  family?: FontFamily;
}

export interface DrawOptions {
  /** Degrees counter-clockwise, around the bottom left corner. */
  angle?: number;
  opacity?: number;
  /** Draw larger or smaller than prepared. */
  scale?: number;
}

/** Something ready to draw on any page, upright as the reader sees it. */
export interface Stamp {
  width: number;
  height: number;
  /** `right` and `up` are points from the bottom left of the page as seen. */
  draw: (page: PDFPage, right: number, up: number, options?: DrawOptions) => void;
}

const FONTS: Record<FontFamily, [regular: StandardFonts, bold: StandardFonts, italic: StandardFonts, both: StandardFonts]> = {
  sans: [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique],
  serif: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic],
  mono: [StandardFonts.Courier, StandardFonts.CourierBold, StandardFonts.CourierOblique, StandardFonts.CourierBoldOblique],
};

/** The same choices in CSS, for previews and for text the PDF fonts can't draw. */
export const CSS_FONTS: Record<FontFamily, string> = {
  sans: "Helvetica, Arial, system-ui, sans-serif",
  serif: "'Times New Roman', Times, serif",
  mono: "'Courier New', Courier, monospace",
};

export const LINE_HEIGHT = 1.2;
/** How far below the top of its line text sits, as a share of the font size. */
const ASCENT = 0.93;
/** Pixels per point for text drawn as a picture; sharp in print too. */
const PICTURE_SCALE = 4;

export function hexColor(hex: string) {
  const value = parseInt(hex.replace("#", ""), 16);
  return rgb(((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255);
}

export function fontName({ bold, italic, family = "sans" }: Partial<TextStyle>): StandardFonts {
  return FONTS[family][(bold ? 1 : 0) + (italic ? 2 : 0)];
}

function canDraw(font: PDFFont, text: string): boolean {
  try {
    font.encodeText(text.replaceAll("\n", " "));
    return true;
  } catch {
    return false;
  }
}

/** Break lines so none is wider than `maxWidth`, between words where possible. */
export function wrapText(text: string, maxWidth: number, measure: (text: string) => number): string[] {
  return text.split("\n").flatMap((paragraph) => {
    const lines: string[] = [];
    let line = "";
    // Languages written without spaces can break between any two characters.
    for (const word of paragraph.match(/[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]|[^\s\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]+\s*|\s+/g) ?? []) {
      if (line && measure((line + word).trimEnd()) > maxWidth) {
        lines.push(line.trimEnd());
        line = "";
      }
      line += word;
      while (measure(line.trimEnd()) > maxWidth && line.length > 1) {
        let cut = line.length - 1;
        while (cut > 1 && measure(line.slice(0, cut)) > maxWidth) cut--;
        lines.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    return [...lines, line.trimEnd()];
  });
}

function rotated(right: number, up: number, angle: number, dx: number, dy: number): [number, number] {
  const radians = (angle * Math.PI) / 180;
  return [
    right + dx * Math.cos(radians) - dy * Math.sin(radians),
    up + dx * Math.sin(radians) + dy * Math.cos(radians),
  ];
}

/**
 * Text ready to draw. Latin text stays real, selectable text. PDF's built-in
 * fonts have nothing else, so other languages are drawn with the device's own
 * fonts and placed as a picture.
 */
export async function textStamp(doc: PDFDocument, text: string, style: TextStyle, maxWidth = Infinity): Promise<Stamp> {
  const font = await doc.embedFont(fontName(style));
  if (!canDraw(font, text)) return textPicture(doc, text, style, maxWidth);

  const { size } = style;
  const lines = wrapText(text, maxWidth, (part) => font.widthOfTextAtSize(part, size));
  const height = lines.length * size * LINE_HEIGHT;
  const color = hexColor(style.color);
  return {
    width: Math.max(...lines.map((line) => font.widthOfTextAtSize(line, size))),
    height,
    draw(page, right, up, { angle = 0, opacity = 1, scale = 1 } = {}) {
      lines.forEach((line, i) => {
        if (!line) return;
        const baseline = height - i * size * LINE_HEIGHT - size * ASCENT;
        const [x, y] = rotated(right, up, angle, 0, baseline * scale);
        page.drawText(line, { ...placeOnView(page, x, y, angle), size: size * scale, font, color, opacity });
      });
    },
  };
}

async function textPicture(doc: PDFDocument, text: string, style: TextStyle, maxWidth: number): Promise<Stamp> {
  const context = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
  if (!context) throw new ApiError("This text needs a font that isn't available here. Try different text.");
  const { canvas } = context;
  const cssFont = `${style.italic ? "italic " : ""}${style.bold ? "bold " : ""}${style.size}px ${CSS_FONTS[style.family ?? "sans"]}`;
  context.font = cssFont;
  const lines = wrapText(text, maxWidth, (part) => context.measureText(part).width);
  // Some scripts reach past their line, so leave room around the edges.
  const pad = style.size * 0.25;
  const width = Math.max(...lines.map((line) => context.measureText(line).width));
  const height = lines.length * style.size * LINE_HEIGHT;
  canvas.width = Math.ceil((width + 2 * pad) * PICTURE_SCALE);
  canvas.height = Math.ceil((height + 2 * pad) * PICTURE_SCALE);
  context.scale(PICTURE_SCALE, PICTURE_SCALE);
  context.font = cssFont; // Resizing a canvas resets it.
  context.fillStyle = style.color;
  lines.forEach((line, i) => context.fillText(line, pad, pad + i * style.size * LINE_HEIGHT + style.size * ASCENT));

  const picture = imageStamp(await doc.embedPng(canvas.toDataURL("image/png")), width + 2 * pad);
  return {
    width,
    height,
    draw(page, right, up, options = {}) {
      const { angle = 0, scale = 1 } = options;
      const [x, y] = rotated(right, up, angle, -pad * scale, -pad * scale);
      picture.draw(page, x, y, options);
    },
  };
}

export function imageStamp(image: PDFImage, width: number, height = (width * image.height) / image.width): Stamp {
  return {
    width,
    height,
    draw(page, right, up, { angle = 0, opacity = 1, scale = 1 } = {}) {
      page.drawImage(image, { ...placeOnView(page, right, up, angle), width: width * scale, height: height * scale, opacity });
    },
  };
}

/** Which corner of a stamp to draw from so that it's centred on (`right`, `up`) at any angle. */
export function centredOn(right: number, up: number, stamp: Stamp, angle: number, scale = 1): [number, number] {
  return rotated(right, up, angle, (-stamp.width * scale) / 2, (-stamp.height * scale) / 2);
}

/** Width and height of the upright box around a turned stamp. */
export function turnedSize(stamp: Stamp, angle: number, scale = 1): [number, number] {
  const radians = (angle * Math.PI) / 180;
  const [cos, sin] = [Math.abs(Math.cos(radians)), Math.abs(Math.sin(radians))];
  return [(stamp.width * cos + stamp.height * sin) * scale, (stamp.width * sin + stamp.height * cos) * scale];
}

/** Run some drawing, then put it underneath what the page already shows. */
export function drawUnderneath(page: PDFPage, draw: () => void) {
  page.node.normalize();
  const contents = page.node.lookup(PDFName.of("Contents"), PDFArray);
  // The page's own content is wrapped so it can't disturb what comes after;
  // starting a new stream keeps this drawing separate from anything earlier.
  page.resetPosition();
  (page as unknown as { contentStream?: unknown }).contentStream = undefined;
  const before = contents.size();
  draw();
  const added = page.node.lookup(PDFName.of("Contents"), PDFArray);
  const streams = added.asArray().slice(before);
  for (let i = 0; i < streams.length; i++) added.remove(added.size() - 1);
  streams.reverse().forEach((stream) => added.insert(0, stream));
  (page as unknown as { contentStream?: unknown }).contentStream = undefined;
}
