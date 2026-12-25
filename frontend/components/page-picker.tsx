"use client";

import type { PDFDocumentProxy } from "pdfjs-dist";
import { PageGrid, PagePreview } from "@/components/page-preview";
import { Button } from "@/components/ui/button";

/** Click page previews to choose them. `picked` holds 0-based pages. */
export function PagePicker({ doc, picked, onChange }: { doc: PDFDocumentProxy; picked: number[]; onChange: (picked: number[]) => void }) {
  const all = Array.from({ length: doc.numPages }, (_, page) => page);
  return (
    <fieldset>
      <legend className="sr-only">Pages to keep</legend>
      <div className="mb-4 flex items-center justify-between">
        <p role="status" className="text-sm text-neutral-500 dark:text-neutral-400">
          {picked.length} of {doc.numPages} pages picked
        </p>
        <span className="flex gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange(all)}>
            All
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange([])}>
            None
          </Button>
        </span>
      </div>
      <PageGrid>
        {all.map((page) => {
          const checked = picked.includes(page);
          return (
            <li key={page}>
              <label className="block cursor-pointer rounded-xl border border-neutral-200 bg-surface pb-3 shadow-[var(--shadow-resting)] transition-colors has-[:checked]:border-primary has-[:checked]:bg-primary-tint has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary dark:border-neutral-800 dark:has-[:checked]:border-primary">
                <PagePreview doc={doc} page={page} />
                <span className="flex items-center justify-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onChange(checked ? picked.filter((other) => other !== page) : [...picked, page].sort((a, b) => a - b))}
                    className="accent-primary focus-visible:outline-none"
                  />
                  Page {page + 1}
                </span>
              </label>
            </li>
          );
        })}
      </PageGrid>
    </fieldset>
  );
}
