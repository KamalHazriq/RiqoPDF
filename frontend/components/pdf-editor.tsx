"use client";

import { useRef, useState, type ComponentType, type MouseEvent } from "react";
import {
  ArrowUpRight,
  Circle,
  CopyPlus,
  Eraser,
  Highlighter,
  ImagePlus,
  Minus,
  MousePointer2,
  Pencil,
  Redo2,
  Square,
  Trash2,
  Type,
  Undo2,
} from "lucide-react";
import { ANNOTATION_NAMES, AnnotationLayer, ShapeView } from "@/components/annotation-layer";
import { Checkbox, ColorField, RangeField, SelectField } from "@/components/fields";
import { PageStage, PreviewStatus, dragBox, type StagePoint } from "@/components/page-stage";
import { ProcessFlow } from "@/components/process-flow";
import { Uploader } from "@/components/uploader";
import { Button } from "@/components/ui/button";
import { callTool } from "@/lib/api";
import { IMAGE_ACCEPT, toDataUrl } from "@/lib/images";
import {
  DEFAULT_HIGHLIGHT_COLOR,
  DEFAULT_SHAPE_COLOR,
  DEFAULT_TEXT_COLOR,
  DEFAULT_THICKNESS,
  type Annotation,
  type DrawAnnotation,
  type ShapeAnnotation,
} from "@/lib/pdf-editor-types";
import { middleOfPage, useAnnotations } from "@/lib/use-annotations";
import { usePdfPreview } from "@/lib/use-pdf-preview";
import { cn } from "@/lib/utils";

type DrawnType = ShapeAnnotation["type"] | "draw";
type Tool = "select" | "text" | DrawnType;

const TOOLS: [Tool, string, ComponentType<{ size?: number }>][] = [
  ["select", "Select", MousePointer2],
  ["text", "Text", Type],
  ["draw", "Pen", Pencil],
  ["highlight", "Highlight", Highlighter],
  ["rectangle", "Rectangle", Square],
  ["ellipse", "Ellipse", Circle],
  ["line", "Line", Minus],
  ["arrow", "Arrow", ArrowUpRight],
  ["cover", "Cover up", Eraser],
];

const START_COLORS: Record<Tool, string> = {
  select: DEFAULT_TEXT_COLOR,
  text: DEFAULT_TEXT_COLOR,
  draw: "#1d4ed8",
  highlight: DEFAULT_HIGHLIGHT_COLOR,
  cover: "#ffffff",
  rectangle: DEFAULT_SHAPE_COLOR,
  ellipse: DEFAULT_SHAPE_COLOR,
  line: DEFAULT_SHAPE_COLOR,
  arrow: DEFAULT_SHAPE_COLOR,
};

const TEXT_BOX = { wPct: 35, hPct: 3 };

function outlined(type: Annotation["type"]): boolean {
  return type !== "text" && type !== "image" && type !== "highlight" && type !== "cover";
}

/** What dragging along `points` draws. */
function shapeFrom(type: DrawnType, points: StagePoint[], page: number, color: string, thickness: number): Omit<DrawAnnotation, "id"> | Omit<ShapeAnnotation, "id"> {
  if (type !== "draw") {
    const [start, end] = [points[0], points.at(-1)!];
    return {
      type,
      page,
      ...dragBox(points),
      color,
      thickness,
      leftward: end.xPct < start.xPct,
      rising: end.xPct < start.xPct ? end.yPct > start.yPct : end.yPct < start.yPct,
    };
  }
  const xs = points.map((p) => p.xPct);
  const ys = points.map((p) => p.yPct);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  // Never zero, so a dot or a straight line can still be resized.
  const [wPct, hPct] = [Math.max(Math.max(...xs) - left, 0.1), Math.max(Math.max(...ys) - top, 0.1)];
  return {
    type,
    page,
    xPct: left,
    yPct: top,
    wPct,
    hPct,
    color,
    thickness,
    points: points.map((p) => [(p.xPct - left) / wPct, (p.yPct - top) / hPct]),
  };
}

export function PdfEditor() {
  const [files, setFiles] = useState<File[]>([]);
  const file = files[0];
  const { doc, error, opening } = usePdfPreview(file);
  const [page, setPage] = useState(0);
  const [tool, setTool] = useState<Tool>("select");
  const [colors, setColors] = useState(START_COLORS);
  const [thickness, setThickness] = useState(DEFAULT_THICKNESS);
  const [drawing, setDrawing] = useState<StagePoint[] | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const placed = useAnnotations();
  const { items, selected } = placed;

  function changeFiles(next: File[]) {
    setFiles(next);
    setPage(0);
    setTool("select");
    placed.reset([]);
  }

  function addText(at: StagePoint) {
    const id = placed.add({
      type: "text",
      page,
      ...TEXT_BOX,
      xPct: Math.min(at.xPct, 100 - TEXT_BOX.wPct),
      yPct: Math.min(at.yPct, 100 - TEXT_BOX.hPct),
      text: "",
      fontSize: 14,
      color: colors.text,
    });
    placed.edit(id);
    setTool("select");
  }

  function pickTool(next: Tool, e: MouseEvent) {
    placed.select(null);
    // No pointer means this came from the keyboard, so there's no page click
    // to wait for: put one in the middle, ready to move with the arrow keys.
    if (e.detail === 0 && next !== "select" && next !== "draw") {
      if (next === "text") addText({ xPct: 32, yPct: 45 });
      else placed.add(shapeFrom(next, [{ xPct: 35, yPct: 45 }, { xPct: 65, yPct: 55 }], page, colors[next], thickness));
      return;
    }
    setTool(next);
  }

  function draw(points: StagePoint[], done: boolean) {
    if (tool === "select" || tool === "text") return;
    if (!done) return setDrawing(points);
    setDrawing(null);
    const shape = shapeFrom(tool, points, page, colors[tool], thickness);
    // A click without a drag draws nothing, except a dot with the pen.
    if (tool !== "draw" && shape.wPct < 0.5 && shape.hPct < 0.5) return;
    placed.add(shape);
    // The pen stays on, so a word can be written in several strokes.
    if (tool === "draw") placed.select(null);
    else setTool("select");
  }

  async function addImage(image: File) {
    setImageError(null);
    try {
      const { dataUrl, aspect } = await toDataUrl(image);
      const { width, height } = (await doc!.getPage(page + 1)).getViewport({ scale: 1 });
      placed.add({ type: "image", page, ...middleOfPage(35, aspect, { width, height }), dataUrl });
      setTool("select");
    } catch {
      setImageError("Your browser can't open this picture. Save it as a JPG or PNG and try again.");
    }
  }

  const drawn = drawing && tool !== "select" && tool !== "text" ? shapeFrom(tool, drawing, page, colors[tool], thickness) : null;

  return (
    <>
      <Uploader accept="application/pdf" files={files} onFilesChange={changeFiles} label="Drag & drop a PDF, or click to upload" />
      <PreviewStatus opening={opening} error={error} />

      {doc && (
        <>
          <div role="toolbar" aria-label="Editing tools" className="sticky top-0 z-20 mt-6 flex flex-wrap items-center gap-1 border-b border-neutral-200 bg-background py-2 dark:border-neutral-800">
            {TOOLS.map(([name, label, Icon]) => (
              <ToolButton key={name} label={label} active={tool === name} onClick={(e) => pickTool(name, e)}>
                <Icon size={16} />
              </ToolButton>
            ))}
            <ToolButton label="Picture" active={false} onClick={() => imageInput.current?.click()}>
              <ImagePlus size={16} />
            </ToolButton>
            <input
              ref={imageInput}
              type="file"
              accept={IMAGE_ACCEPT}
              tabIndex={-1}
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.[0]) addImage(e.target.files[0]);
                e.target.value = "";
              }}
            />
            <span className="ml-auto flex">
              <Button variant="ghost" size="sm" aria-label="Undo" disabled={!placed.canUndo} onClick={placed.undo}>
                <Undo2 size={16} />
              </Button>
              <Button variant="ghost" size="sm" aria-label="Redo" disabled={!placed.canRedo} onClick={placed.redo}>
                <Redo2 size={16} />
              </Button>
            </span>
          </div>
          {imageError && (
            <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">
              {imageError}
            </p>
          )}

          <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
            <PageStage
              doc={doc}
              page={page}
              onPageChange={setPage}
              label={file.name}
              cursor={tool === "select" ? undefined : tool === "text" ? "text" : "crosshair"}
              drawingOver={tool !== "select"}
              onDraw={tool === "select" || tool === "text" ? undefined : draw}
              onBackgroundClick={(at) => (tool === "text" ? addText(at) : placed.select(null))}
            >
              {(info) => (
                <>
                  <AnnotationLayer
                    info={info}
                    items={items.filter((item) => item.page === page)}
                    selectedId={placed.selectedId}
                    onSelect={placed.select}
                    onChange={placed.change}
                    onDelete={placed.remove}
                    editingId={placed.editingId}
                    onEdit={placed.edit}
                  />
                  {drawn && (
                    <div className="pointer-events-none absolute" style={{ left: `${drawn.xPct}%`, top: `${drawn.yPct}%`, width: `${drawn.wPct}%`, height: `${drawn.hPct}%` }}>
                      <ShapeView ann={{ ...drawn, id: "drawing" }} box={drawn} info={info} />
                    </div>
                  )}
                </>
              )}
            </PageStage>

            <aside aria-label="Options" className="flex flex-col gap-4">
              {selected ? (
                <SelectedOptions
                  item={selected}
                  onChange={(patch, key) => {
                    placed.change(selected.id, patch, `${key} ${selected.id}`);
                    // The next one starts out looking like this one.
                    if ("color" in patch && patch.color && selected.type !== "image") setColors({ ...colors, [selected.type]: patch.color });
                    if ("thickness" in patch && patch.thickness) setThickness(patch.thickness);
                  }}
                  onEditText={() => placed.edit(selected.id)}
                  onRemove={() => placed.remove(selected.id)}
                  onCopyToEveryPage={doc.numPages > 1 ? () => placed.copyToEveryPage(selected.id, doc.numPages) : undefined}
                />
              ) : tool === "select" ? (
                <p className="text-sm text-neutral-500 dark:text-neutral-400">
                  Pick a tool above to add something, or select something on the page to change it. Double-click text to edit it.
                </p>
              ) : (
                <>
                  <p className="text-sm text-neutral-500 dark:text-neutral-400">
                    {tool === "text" ? "Click where the text should start." : "Drag on the page to draw."}
                    {tool === "cover" && " This only paints over what's there. To really remove private information, use Redact PDF."}
                  </p>
                  <ColorField value={colors[tool]} onChange={(color) => setColors({ ...colors, [tool]: color })} />
                  {tool !== "text" && outlined(tool) && (
                    <RangeField label="Thickness" unit=" pt" min={1} max={20} value={thickness} onChange={setThickness} />
                  )}
                </>
              )}
            </aside>
          </div>
        </>
      )}

      <div className="mx-auto mt-8 max-w-2xl">
        <ProcessFlow
          tool="edit-pdf"
          files={files}
          inputs={items}
          canRun={files.length === 1 && items.length > 0}
          fallbackFilename="edited.pdf"
          runLabel="Save edited PDF"
          run={(source) => {
            const formData = new FormData();
            formData.append("file", source);
            formData.append("items", JSON.stringify(items));
            return callTool("edit-pdf", formData);
          }}
        />
      </div>
    </>
  );
}

function ToolButton({ label, active, onClick, children }: {
  label: string;
  active: boolean;
  onClick: (e: MouseEvent) => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      title={label}
      onClick={onClick}
      className={cn(
        "flex h-9 items-center gap-1.5 rounded-lg px-2 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        active ? "bg-primary text-white" : "hover:bg-neutral-100 dark:hover:bg-neutral-900",
      )}
    >
      {children}
      <span className="hidden lg:inline">{label}</span>
    </button>
  );
}

function SelectedOptions({ item, onChange, onEditText, onRemove, onCopyToEveryPage }: {
  item: Annotation;
  onChange: (patch: Partial<Annotation>, key: string) => void;
  onEditText: () => void;
  onRemove: () => void;
  onCopyToEveryPage?: () => void;
}) {
  return (
    <>
      <p className="text-sm font-medium">{ANNOTATION_NAMES[item.type]}</p>
      {item.type === "text" && (
        <>
          <Button variant="outline" size="sm" onClick={onEditText}>
            <Type size={14} />
            Edit text
          </Button>
          <RangeField label="Size" unit=" pt" min={6} max={72} value={item.fontSize} onChange={(fontSize) => onChange({ fontSize }, "size")} />
          <SelectField
            label="Font"
            value={item.family ?? "sans"}
            onChange={(family) => onChange({ family }, "font")}
            options={[
              ["sans", "Sans (Helvetica)"],
              ["serif", "Serif (Times)"],
              ["mono", "Typewriter (Courier)"],
            ]}
          />
          <div className="flex gap-4">
            <Checkbox checked={item.bold ?? false} onChange={(bold) => onChange({ bold }, "bold")}>
              Bold
            </Checkbox>
            <Checkbox checked={item.italic ?? false} onChange={(italic) => onChange({ italic }, "italic")}>
              Italic
            </Checkbox>
          </div>
        </>
      )}
      {item.type !== "image" && <ColorField value={item.color} onChange={(color) => onChange({ color }, "color")} />}
      {item.type !== "text" && item.type !== "image" && outlined(item.type) && (
        <RangeField label="Thickness" unit=" pt" min={1} max={20} value={item.thickness ?? DEFAULT_THICKNESS} onChange={(value) => onChange({ thickness: value }, "thickness")} />
      )}
      <div className="flex flex-wrap gap-2">
        {onCopyToEveryPage && (
          <Button variant="outline" size="sm" onClick={onCopyToEveryPage}>
            <CopyPlus size={14} />
            Put on every page
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={onRemove}>
          <Trash2 size={14} />
          Delete
        </Button>
      </div>
    </>
  );
}
