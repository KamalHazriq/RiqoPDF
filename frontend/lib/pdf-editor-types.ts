import type { ViewBox } from "./page-geometry";
import type { FontFamily } from "./stamps";

export type AnnotationType = "text" | "image" | "draw" | "highlight" | "cover" | "rectangle" | "ellipse" | "line" | "arrow";

interface BaseAnnotation extends ViewBox {
  id: string;
  page: number; // 0-based
}

export interface TextAnnotation extends BaseAnnotation {
  type: "text";
  text: string;
  fontSize: number; // points, at the page's real size
  color: string; // hex
  bold?: boolean;
  italic?: boolean;
  family?: FontFamily;
}

export interface ShapeAnnotation extends BaseAnnotation {
  type: "rectangle" | "ellipse" | "highlight" | "cover" | "line" | "arrow";
  color: string; // hex
  thickness?: number; // points
  /** For lines: runs from the bottom left to the top right instead of top left to bottom right. */
  rising?: boolean;
  /** For lines: ends on the left. */
  leftward?: boolean;
}

export interface DrawAnnotation extends BaseAnnotation {
  type: "draw";
  color: string;
  thickness: number;
  /** Shares of the box from its top left (0 to 1), so resizing the box resizes the drawing. */
  points: [number, number][];
}

export interface ImageAnnotation extends BaseAnnotation {
  type: "image";
  dataUrl: string;
}

export type Annotation = TextAnnotation | ShapeAnnotation | DrawAnnotation | ImageAnnotation;

export const DEFAULT_TEXT_COLOR = "#111827";
export const DEFAULT_SHAPE_COLOR = "#ef4444";
export const DEFAULT_HIGHLIGHT_COLOR = "#fde047";
export const DEFAULT_THICKNESS = 2;

let lastId = 0;
export function newAnnotationId(): string {
  return `a${++lastId}`;
}
