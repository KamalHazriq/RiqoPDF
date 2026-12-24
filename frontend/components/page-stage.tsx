"use client";

import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { inputClass } from "@/components/fields";
import type { ViewBox } from "@/lib/page-geometry";
import { cn } from "@/lib/utils";

export function PreviewStatus({ opening, error }: { opening: boolean; error: string | null }) {
  return (
    <div role="status">
      {opening && <p className="mt-6 text-sm text-neutral-500 dark:text-neutral-400">Opening your PDF…</p>}
      {error && <p className="mt-6 text-sm text-red-700 dark:text-red-300">{error}</p>}
    </div>
  );
}

export interface StagePoint {
  xPct: number;
  yPct: number;
}

/** What the stage tells its children about the page on show. */
export interface StageInfo {
  /** Screen pixels per PDF point, for text that has to match the real size. */
  scale: number;
  /** The page's size in points. */
  width: number;
  height: number;
}

interface PageStageProps {
  doc: PDFDocumentProxy;
  page: number; // 0-based
  onPageChange: (page: number) => void;
  children?: (info: StageInfo) => ReactNode;
  /** Turns on drawing: called while dragging, then with `done` once released. */
  onDraw?: (points: StagePoint[], done: boolean) => void;
  onBackgroundClick?: (point: StagePoint) => void;
  /** Clicks go to the page, not to what's already placed on it. */
  drawingOver?: boolean;
  cursor?: string;
  label: string;
}

/** One page, large, with things placed on top of it in percent of the page. */
export function PageStage({ doc, page, onPageChange, children, onDraw, onBackgroundClick, drawingOver, cursor, label }: PageStageProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const stroke = useRef<StagePoint[] | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null); // points
  const [shownWidth, setShownWidth] = useState(0);

  useEffect(() => {
    if (!overlay.current) return;
    const observer = new ResizeObserver(([entry]) => setShownWidth(entry.contentRect.width));
    observer.observe(overlay.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    let task: { cancel: () => void } | null = null;
    (async () => {
      const proxy = await doc.getPage(page + 1);
      const natural = proxy.getViewport({ scale: 1 });
      if (cancelled || !canvas.current) return;
      setSize({ width: natural.width, height: natural.height });
      // Drawn off screen first: a page never shows half-drawn, or another page's drawing.
      const viewport = proxy.getViewport({ scale: Math.min(1600 / natural.width, 4) });
      const buffer = document.createElement("canvas");
      buffer.width = viewport.width;
      buffer.height = viewport.height;
      const rendering = proxy.render({ canvasContext: buffer.getContext("2d")!, viewport });
      task = rendering;
      await rendering.promise;
      if (cancelled || !canvas.current) return;
      canvas.current.width = buffer.width;
      canvas.current.height = buffer.height;
      canvas.current.getContext("2d")!.drawImage(buffer, 0, 0);
    })().catch(() => {}); // Cancelled, or a page that can't be drawn: the frame stays blank.
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, page]);

  function pointFrom(e: MouseEvent): StagePoint {
    const rect = overlay.current!.getBoundingClientRect();
    const percent = (value: number, total: number) => Math.min(100, Math.max(0, (value / total) * 100));
    return { xPct: percent(e.clientX - rect.left, rect.width), yPct: percent(e.clientY - rect.top, rect.height) };
  }

  function handleDown(e: PointerEvent<HTMLDivElement>) {
    if (!onDraw || e.target !== e.currentTarget || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    stroke.current = [pointFrom(e)];
    onDraw(stroke.current, false);
  }

  function handleMove(e: PointerEvent<HTMLDivElement>) {
    if (!stroke.current || !onDraw) return;
    stroke.current = [...stroke.current, pointFrom(e)];
    onDraw(stroke.current, false);
  }

  function handleUp() {
    if (stroke.current) onDraw?.(stroke.current, true);
    stroke.current = null;
  }

  return (
    <div className="flex flex-col gap-3">
      <div
        className="relative w-full overflow-hidden rounded-lg border border-neutral-200 bg-white dark:border-neutral-800"
        style={{ aspectRatio: size ? `${size.width} / ${size.height}` : "210 / 297" }}
      >
        <canvas ref={canvas} role="img" aria-label={`${label}, page ${page + 1}`} className="block h-full w-full" />
        <div
          ref={overlay}
          data-testid="page-overlay"
          className={cn("absolute inset-0 select-none", onDraw && "touch-none", drawingOver && "[&_*]:pointer-events-none")}
          style={{ cursor }}
          onPointerDown={handleDown}
          onPointerMove={handleMove}
          onPointerUp={handleUp}
          onPointerCancel={handleUp}
          // After the whole click, so whatever it opens can keep the focus.
          onClick={(e) => !onDraw && e.target === e.currentTarget && onBackgroundClick?.(pointFrom(e))}
        >
          {size && shownWidth > 0 && children?.({ scale: shownWidth / size.width, ...size })}
        </div>
      </div>
      {doc.numPages > 1 && <PageNavigation page={page} count={doc.numPages} onChange={onPageChange} />}
    </div>
  );
}

export function PageNavigation({ page, count, onChange }: { page: number; count: number; onChange: (page: number) => void }) {
  return (
    <nav aria-label="Pages" className="flex items-center justify-center gap-2 text-sm">
      <Button variant="outline" size="sm" aria-label="Previous page" disabled={page === 0} onClick={() => onChange(page - 1)}>
        <ChevronLeft size={16} />
      </Button>
      <label className="flex items-center gap-2 text-neutral-500 dark:text-neutral-400">
        Page
        <input
          type="number"
          min={1}
          max={count}
          value={page + 1}
          onChange={(e) => {
            const wanted = Math.round(Number(e.target.value));
            if (wanted >= 1 && wanted <= count) onChange(wanted - 1);
          }}
          className={cn(inputClass, "w-16 px-2 py-1 text-center")}
        />
        of {count}
      </label>
      <Button variant="outline" size="sm" aria-label="Next page" disabled={page === count - 1} onClick={() => onChange(page + 1)}>
        <ChevronRight size={16} />
      </Button>
    </nav>
  );
}

/** The box between the first and last point of a drag. */
export function dragBox(points: StagePoint[]): ViewBox {
  const [a, b] = [points[0], points.at(-1)!];
  return {
    xPct: Math.min(a.xPct, b.xPct),
    yPct: Math.min(a.yPct, b.yPct),
    wPct: Math.abs(a.xPct - b.xPct),
    hPct: Math.abs(a.yPct - b.yPct),
  };
}
