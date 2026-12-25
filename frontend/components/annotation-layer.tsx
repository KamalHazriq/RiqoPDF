"use client";

import type { CSSProperties } from "react";
import type { StageInfo } from "@/components/page-stage";
import { PlacedBox } from "@/components/placed-box";
import type { ViewBox } from "@/lib/page-geometry";
import { arrowHead } from "@/lib/pdf-editor-export";
import { DEFAULT_THICKNESS, type Annotation, type AnnotationType, type DrawAnnotation, type ShapeAnnotation, type TextAnnotation } from "@/lib/pdf-editor-types";
import { CSS_FONTS, LINE_HEIGHT } from "@/lib/stamps";

export const ANNOTATION_NAMES: Record<AnnotationType, string> = {
  text: "Text",
  image: "Picture",
  draw: "Drawing",
  highlight: "Highlight",
  cover: "Cover-up",
  rectangle: "Rectangle",
  ellipse: "Ellipse",
  line: "Line",
  arrow: "Arrow",
};

interface AnnotationLayerProps {
  info: StageInfo;
  /** The annotations on the page on show. */
  items: Annotation[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** `key` groups changes that should undo together, like typing. */
  onChange: (id: string, patch: Partial<Annotation>, key?: string) => void;
  onDelete: (id: string) => void;
  /** The text being typed in. */
  editingId: string | null;
  onEdit: (id: string | null) => void;
}

/** Everything placed on a page, looking the way it will in the saved PDF. */
export function AnnotationLayer({ info, items, selectedId, onSelect, onChange, onDelete, editingId, onEdit }: AnnotationLayerProps) {
  return items.map((ann) => (
    <PlacedBox
      key={ann.id}
      box={ann}
      label={ann.type === "text" ? `Text: ${ann.text || "empty"}` : ANNOTATION_NAMES[ann.type]}
      resize={ann.type === "text" ? "width" : ann.type === "image" ? "keep-shape" : "free"}
      selected={ann.id === selectedId}
      onSelect={() => onSelect(ann.id)}
      onChange={({ xPct, yPct, wPct, hPct }) => onChange(ann.id, { xPct, yPct, wPct, hPct })}
      onDelete={() => onDelete(ann.id)}
      onOpen={ann.type === "text" ? () => onEdit(ann.id) : undefined}
    >
      {(box) =>
        ann.type === "text" ? (
          <TextView
            ann={ann}
            scale={info.scale}
            editing={ann.id === editingId}
            onType={(text) => onChange(ann.id, { text }, `type ${ann.id}`)}
            onDone={() => {
              onEdit(null);
              if (!ann.text.trim()) onDelete(ann.id);
            }}
          />
        ) : ann.type === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={ann.dataUrl} alt="" draggable={false} className="h-full w-full" />
        ) : (
          <ShapeView ann={ann} box={box} info={info} />
        )
      }
    </PlacedBox>
  ));
}

function TextView({ ann, scale, editing, onType, onDone }: {
  ann: TextAnnotation;
  scale: number;
  editing: boolean;
  onType: (text: string) => void;
  onDone: () => void;
}) {
  const style: CSSProperties = {
    color: ann.color,
    fontSize: ann.fontSize * scale,
    lineHeight: LINE_HEIGHT,
    fontFamily: CSS_FONTS[ann.family ?? "sans"],
    fontWeight: ann.bold ? 700 : 400,
    fontStyle: ann.italic ? "italic" : "normal",
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  };
  return (
    <div className="relative" style={style}>
      {/* Gives the box its height. The space at the end keeps an empty last line. */}
      <div translate="no" className={editing ? "invisible" : undefined}>
        {ann.text}&#8203;
      </div>
      {editing && (
        <textarea
          autoFocus
          aria-label="Text on the page"
          value={ann.text}
          onChange={(e) => onType(e.target.value)}
          onBlur={onDone}
          onKeyDown={(e) => e.key === "Escape" && e.currentTarget.blur()}
          onFocus={(e) => e.currentTarget.select()}
          style={{ ...style, touchAction: "auto" }}
          className="absolute inset-0 h-full w-full cursor-text resize-none overflow-hidden bg-transparent p-0 outline-none"
        />
      )}
    </div>
  );
}

export function ShapeView({ ann, box, info }: { ann: ShapeAnnotation | DrawAnnotation; box: ViewBox; info: StageInfo }) {
  if (ann.type === "highlight") return <div className="h-full w-full mix-blend-multiply" style={{ backgroundColor: ann.color }} />;
  if (ann.type === "cover") return <div className="h-full w-full" style={{ backgroundColor: ann.color }} />;

  const thickness = (ann.thickness ?? DEFAULT_THICKNESS) * info.scale;
  const width = (box.wPct / 100) * info.width * info.scale;
  const height = (box.hPct / 100) * info.height * info.scale;
  const line = { fill: "none", stroke: ann.color, strokeWidth: thickness, strokeLinecap: "round", strokeLinejoin: "round" } as const;

  let shape;
  if (ann.type === "rectangle") {
    shape = <rect width={width} height={height} {...line} strokeLinejoin="miter" />;
  } else if (ann.type === "ellipse") {
    shape = <ellipse cx={width / 2} cy={height / 2} rx={width / 2} ry={height / 2} {...line} />;
  } else {
    const strokes = ann.type === "draw" ? [ann.points.map(([x, y]): [number, number] => [x * width, y * height])] : lineStrokes(ann, width, height, info.scale);
    const path = strokes.map((points) => `M${(points.length > 1 ? points : [points[0], points[0]]).map((p) => p.join(" ")).join("L")}`).join("");
    shape = (
      <>
        <path d={path} {...line} />
        {/* Wide and invisible, so a thin line is still easy to grab. */}
        <path d={path} fill="none" stroke="transparent" strokeWidth={Math.max(thickness, 16)} pointerEvents="stroke" />
      </>
    );
  }
  // A flat line has no height, and an SVG without one isn't drawn at all.
  return (
    <svg className="absolute top-0 left-0 overflow-visible" width={Math.max(width, 1)} height={Math.max(height, 1)} aria-hidden>
      {shape}
    </svg>
  );
}

function lineStrokes(ann: ShapeAnnotation, width: number, height: number, scale: number): [number, number][][] {
  let start: [number, number] = [0, ann.rising ? height : 0];
  let end: [number, number] = [width, ann.rising ? 0 : height];
  if (ann.leftward) [start, end] = [end, start];
  if (ann.type === "line") return [[start, end]];
  const inPoints = ([x, y]: [number, number]): [number, number] => [x / scale, y / scale];
  const head = arrowHead(inPoints(start), inPoints(end), ann.thickness ?? DEFAULT_THICKNESS);
  return [[start, end], head.map(([x, y]) => [x * scale, y * scale])];
}
