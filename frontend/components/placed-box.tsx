"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { ViewBox } from "@/lib/page-geometry";
import { cn } from "@/lib/utils";

/** Which edges a handle moves: -1 left/top, 1 right/bottom, 0 neither. */
const HANDLES = [
  [-1, -1, "nwse-resize"], [0, -1, "ns-resize"], [1, -1, "nesw-resize"], [1, 0, "ew-resize"],
  [1, 1, "nwse-resize"], [0, 1, "ns-resize"], [-1, 1, "nesw-resize"], [-1, 0, "ew-resize"],
] as const; // prettier-ignore

const MIN_SIZE = 1; // percent of the page

type Resize = "free" | "keep-shape" | "width";

interface PlacedBoxProps {
  box: ViewBox;
  /** Called once per finished move or resize. */
  onChange: (box: ViewBox) => void;
  onDelete?: () => void;
  selected: boolean;
  onSelect: () => void;
  /** What this is, for screen readers: "Signature". */
  label: string;
  /** "width": only the sides can be dragged, and the content decides the height. */
  resize?: Resize;
  /** Double click, or Enter. */
  onOpen?: () => void;
  className?: string;
  children?: ReactNode | ((box: ViewBox) => ReactNode);
}

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

function moved(box: ViewBox, dx: number, dy: number): ViewBox {
  return { ...box, xPct: clamp(box.xPct + dx, 0, 100 - box.wPct), yPct: clamp(box.yPct + dy, 0, 100 - box.hPct) };
}

function resized(box: ViewBox, [sideX, sideY]: readonly [number, number, ...unknown[]], dx: number, dy: number, mode: Resize): ViewBox {
  const [right, bottom] = [box.xPct + box.wPct, box.yPct + box.hPct];
  const maxWidth = sideX < 0 ? right : 100 - box.xPct;
  const maxHeight = sideY < 0 ? bottom : 100 - box.yPct;
  let width = clamp(box.wPct + dx * sideX, MIN_SIZE, maxWidth);
  let height = clamp(box.hPct + dy * sideY, MIN_SIZE, maxHeight);
  if (mode === "keep-shape") {
    const factor = Math.min(sideX ? width / box.wPct : height / box.hPct, maxWidth / box.wPct, maxHeight / box.hPct);
    [width, height] = [box.wPct * factor, box.hPct * factor];
  }
  return { xPct: sideX < 0 ? right - width : box.xPct, yPct: sideY < 0 ? bottom - height : box.yPct, wPct: width, hPct: height };
}

/** Something on a PageStage that can be dragged, resized, and moved with the keyboard. */
export function PlacedBox({ box, onChange, onDelete, selected, onSelect, label, resize = "free", onOpen, className, children }: PlacedBoxProps) {
  const element = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; from: ViewBox; handle: (typeof HANDLES)[number] | null } | null>(null);
  const [draft, setDraft] = useState<ViewBox | null>(null);
  const shown = draft ?? box;

  /** With a height that follows the content, the page knows it better than we do. */
  function currentBox(): ViewBox {
    if (resize !== "width" || !element.current) return box;
    return { ...box, hPct: (element.current.offsetHeight / element.current.parentElement!.offsetHeight) * 100 };
  }

  function start(e: PointerEvent, handle: (typeof HANDLES)[number] | null) {
    if (e.button !== 0) return;
    e.stopPropagation();
    onSelect();
    // Leave clicks inside a control, like a text box being typed in, to that control.
    if ((e.target as Element).closest("input, textarea, select, button")) return;
    element.current!.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, from: currentBox(), handle };
  }

  function move(e: PointerEvent) {
    if (!drag.current) return;
    const page = element.current!.parentElement!.getBoundingClientRect();
    const { x, y, from, handle } = drag.current;
    const [dx, dy] = [((e.clientX - x) / page.width) * 100, ((e.clientY - y) / page.height) * 100];
    setDraft(handle ? resized(from, handle, dx, dy, resize) : moved(from, dx, dy));
  }

  function end() {
    if (drag.current && draft) onChange(draft);
    drag.current = null;
    setDraft(null);
  }

  function handleKey(e: KeyboardEvent) {
    // Typing inside the box, for example in a form field's own controls.
    if (e.target !== e.currentTarget) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      onDelete?.();
      return;
    }
    if (e.key === "Enter" && onOpen) {
      e.preventDefault();
      onOpen();
      return;
    }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    const [dx, dy] = step.map((side) => side * (e.altKey ? 0.2 : 1));
    const from = currentBox();
    if (!e.shiftKey) onChange(moved(from, dx, dy));
    else if (resize === "keep-shape") onChange(resized(from, [1, 1], dx || dy, dy || dx, resize));
    else onChange(resized(from, [dx ? 1 : 0, dy && resize === "free" ? 1 : 0], dx, dy, resize));
  }

  const handles = HANDLES.filter(([x, y]) => (resize === "free" ? true : resize === "width" ? !y : x && y));

  return (
    <div
      ref={element}
      role="group"
      tabIndex={0}
      aria-label={`${label}. Arrow keys move it, Shift with arrow keys resizes it${onDelete ? ", Delete removes it" : ""}.`}
      onFocus={(e) => e.target === e.currentTarget && onSelect()}
      onKeyDown={handleKey}
      onDoubleClick={onOpen}
      onPointerDown={(e) => start(e, null)}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      className={cn("absolute cursor-move touch-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary", selected && "outline-2 outline-primary", className)}
      style={{ left: `${shown.xPct}%`, top: `${shown.yPct}%`, width: `${shown.wPct}%`, height: resize === "width" ? "auto" : `${shown.hPct}%` }}
    >
      {typeof children === "function" ? children(shown) : children}
      {selected &&
        handles.map((handle) => (
          <span
            key={`${handle[0]}${handle[1]}`}
            onPointerDown={(e) => start(e, handle)}
            // The visible dot is small; the area you can grab is bigger.
            className="absolute z-10 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 touch-none items-center justify-center"
            style={{ left: `${(handle[0] + 1) * 50}%`, top: `${(handle[1] + 1) * 50}%`, cursor: handle[2] }}
          >
            <span className="h-2.5 w-2.5 rounded-full border-2 border-primary bg-white" />
          </span>
        ))}
    </div>
  );
}
