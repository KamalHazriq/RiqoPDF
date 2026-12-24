"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { renderPageImage } from "@/lib/pdf-thumbnail";

/** Twice the tile's display size, so previews stay sharp on high-density screens. */
const PREVIEW_PIXELS = 360;

const caches = new WeakMap<PDFDocumentProxy, Map<number, Promise<string>>>();

function previewOf(doc: PDFDocumentProxy, page: number): Promise<string> {
  let cache = caches.get(doc);
  if (!cache) caches.set(doc, (cache = new Map()));
  let preview = cache.get(page);
  if (!preview) cache.set(page, (preview = renderPageImage(doc, page + 1, PREVIEW_PIXELS)));
  return preview;
}

/** A small picture of one page (0-based), drawn once it's near the screen. */
export function PagePreview({ doc, page, turn = 0 }: { doc: PDFDocumentProxy; page: number; turn?: number }) {
  const frame = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!frame.current) return;
    let cancelled = false;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        previewOf(doc, page).then(
          (result) => !cancelled && setUrl(result),
          () => {}, // No preview for this page; its number still identifies it.
        );
      },
      { rootMargin: "300px" },
    );
    observer.observe(frame.current);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [doc, page]);

  return (
    <div ref={frame} className="flex aspect-square items-center justify-center p-3">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt=""
          draggable={false}
          style={{ transform: `rotate(${turn}deg)` }}
          className="max-h-full max-w-full border border-neutral-200 bg-white transition-transform motion-reduce:transition-none dark:border-neutral-700"
        />
      ) : (
        <div className="h-full w-3/4 animate-pulse rounded bg-neutral-200 motion-reduce:animate-none dark:bg-neutral-800" />
      )}
    </div>
  );
}

export function PageGrid({ children }: { children: ReactNode }) {
  return <ol className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">{children}</ol>;
}
