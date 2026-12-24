"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { ArrowLeft, ArrowRight, Copy, RotateCw, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { renderPageImage } from "@/lib/pdf-thumbnail";
import { duplicatePageAt, movePage, turnPageAt, type ArrangedPage } from "@/lib/page-arrangement";

/** Twice the tile's display size, so previews stay sharp on high-density screens. */
const PREVIEW_PIXELS = 360;

type PreviewCache = Map<number, Promise<string>>;

function PagePreview({ doc, page, cache }: { doc: PDFDocumentProxy; page: ArrangedPage; cache: PreviewCache }) {
  const frame = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(null);

  // Render only when the tile is near the screen, so long documents open fast.
  useEffect(() => {
    if (!frame.current) return;
    let cancelled = false;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        let preview = cache.get(page.source);
        if (!preview) {
          preview = renderPageImage(doc, page.source + 1, PREVIEW_PIXELS);
          cache.set(page.source, preview);
        }
        preview.then(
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
  }, [doc, page.source, cache]);

  return (
    <div ref={frame} className="flex aspect-square items-center justify-center p-3">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt=""
          draggable={false}
          style={{ transform: `rotate(${page.turn}deg)` }}
          className="max-h-full max-w-full border border-neutral-200 bg-white transition-transform motion-reduce:transition-none dark:border-neutral-700"
        />
      ) : (
        <div className="h-full w-3/4 animate-pulse rounded bg-neutral-200 motion-reduce:animate-none dark:bg-neutral-800" />
      )}
    </div>
  );
}

function TileButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-neutral-200 hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:pointer-events-none disabled:opacity-30 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
    >
      {children}
    </button>
  );
}

interface PageOrganizerProps {
  doc: PDFDocumentProxy;
  pages: ArrangedPage[];
  onChange: (pages: ArrangedPage[]) => void;
}

/** Page previews in a grid: drag a tile to reorder, or use its buttons. */
export function PageOrganizer({ doc, pages, onChange }: PageOrganizerProps) {
  const [previews] = useState<PreviewCache>(() => new Map());
  const [draggedId, setDraggedId] = useState<number | null>(null);
  const [targetId, setTargetId] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState("");

  function move(from: number, to: number) {
    onChange(movePage(pages, from, to));
    setAnnouncement(`Page ${pages[from].source + 1} moved to position ${to + 1} of ${pages.length}`);
  }

  function drop(to: number) {
    const from = pages.findIndex((page) => page.id === draggedId);
    if (from !== -1 && from !== to) move(from, to);
    setDraggedId(null);
    setTargetId(null);
  }

  return (
    <>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      <ol className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {pages.map((page, i) => {
          const name = `page ${page.source + 1}`;
          return (
            <li
              key={page.id}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", name); // Firefox won't start a drag without data.
                setDraggedId(page.id);
              }}
              onDragOver={(e) => {
                if (draggedId === null) return;
                e.preventDefault();
                setTargetId(page.id);
              }}
              onDrop={(e) => {
                e.preventDefault();
                drop(i);
              }}
              onDragEnd={() => {
                setDraggedId(null);
                setTargetId(null);
              }}
              className={cn(
                "cursor-grab rounded-xl border border-neutral-200 bg-surface shadow-[var(--shadow-resting)] active:cursor-grabbing dark:border-neutral-800",
                draggedId === page.id && "opacity-40",
                targetId === page.id && draggedId !== page.id && "border-primary ring-2 ring-primary/40 dark:border-primary",
              )}
            >
              <PagePreview doc={doc} page={page} cache={previews} />
              <p className="text-center text-xs text-neutral-500 dark:text-neutral-400">Page {page.source + 1}</p>
              <div className="flex justify-center px-1 pt-1 pb-2">
                <TileButton label={`Move ${name} earlier`} disabled={i === 0} onClick={() => move(i, i - 1)}>
                  <ArrowLeft size={15} />
                </TileButton>
                <TileButton label={`Move ${name} later`} disabled={i === pages.length - 1} onClick={() => move(i, i + 1)}>
                  <ArrowRight size={15} />
                </TileButton>
                <TileButton
                  label={`Rotate ${name}`}
                  onClick={() => {
                    onChange(turnPageAt(pages, i));
                    setAnnouncement(`Page ${page.source + 1} rotated`);
                  }}
                >
                  <RotateCw size={15} />
                </TileButton>
                <TileButton
                  label={`Duplicate ${name}`}
                  onClick={() => {
                    onChange(duplicatePageAt(pages, i));
                    setAnnouncement(`Page ${page.source + 1} duplicated`);
                  }}
                >
                  <Copy size={15} />
                </TileButton>
                <TileButton
                  label={`Delete ${name}`}
                  disabled={pages.length === 1}
                  onClick={() => {
                    onChange(pages.filter((other) => other.id !== page.id));
                    setAnnouncement(`Page ${page.source + 1} deleted`);
                  }}
                >
                  <Trash2 size={15} />
                </TileButton>
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}
