"use client";

import { useState, type ReactNode } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { ArrowLeft, ArrowRight, Copy, RotateCw, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { PageGrid, PagePreview } from "@/components/page-preview";
import { duplicatePageAt, movePage, turnPageAt, type ArrangedPage } from "@/lib/page-arrangement";

export function TileButton({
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
      <PageGrid>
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
              <PagePreview doc={doc} page={page.source} turn={page.turn} />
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
      </PageGrid>
    </>
  );
}
