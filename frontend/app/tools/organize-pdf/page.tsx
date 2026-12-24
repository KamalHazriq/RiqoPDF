"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { ToolPageShell } from "@/components/tool-page-shell";
import { Uploader } from "@/components/uploader";
import { ProcessFlow } from "@/components/process-flow";
import { PageOrganizer } from "@/components/page-organizer";
import { Button } from "@/components/ui/button";
import { ApiError, callTool } from "@/lib/api";
import {
  isUnchanged,
  originalArrangement,
  removeSources,
  toOrganizeFields,
  type ArrangedPage,
} from "@/lib/page-arrangement";
import { parsePageIndices } from "@/lib/page-spec";
import { openPdfForPreview } from "@/lib/pdf-thumbnail";

type Opened = { file: File; doc: PDFDocumentProxy } | { file: File; error: string };

export default function OrganizePdfPage() {
  const [files, setFiles] = useState<File[]>([]);
  const [opened, setOpened] = useState<Opened | null>(null);
  // Every arrangement so far, newest last, so Undo is just dropping one.
  const [history, setHistory] = useState<ArrangedPage[][]>([]);
  const [rangeToDelete, setRangeToDelete] = useState("");
  const [rangeError, setRangeError] = useState<string | null>(null);

  const file = files[0];
  const current = file && opened?.file === file ? opened : null;
  const doc = current && "doc" in current ? current.doc : null;
  const pages = history.at(-1) ?? [];

  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    let openedDoc: PDFDocumentProxy | null = null;
    openPdfForPreview(file).then(
      (loaded) => {
        openedDoc = loaded;
        if (cancelled) {
          loaded.destroy();
          return;
        }
        setHistory([originalArrangement(loaded.numPages)]);
        setRangeError(null);
        setOpened({ file, doc: loaded });
      },
      (err) => {
        if (cancelled) return;
        const locked = err instanceof Error && err.name === "PasswordException";
        setOpened({
          file,
          error: locked
            ? "This PDF is password-protected. Use Unlock PDF first, then come back."
            : "Couldn't open this PDF. If it's damaged, try Repair PDF first.",
        });
      },
    );
    return () => {
      cancelled = true;
      openedDoc?.destroy();
    };
  }, [file]);

  function deleteRange(e: FormEvent) {
    e.preventDefault();
    if (!doc || !rangeToDelete.trim()) return;
    try {
      const next = removeSources(pages, parsePageIndices(rangeToDelete, doc.numPages));
      if (!next.length) throw new ApiError("Keep at least one page.");
      setHistory([...history, next]);
      setRangeToDelete("");
      setRangeError(null);
    } catch (err) {
      setRangeError(err instanceof ApiError ? err.message : "Couldn't read that page range.");
    }
  }

  const { order, rotations } = toOrganizeFields(pages);

  return (
    <ToolPageShell
      wide
      title="Organize PDF"
      description="Drag pages into the order you want, or use the buttons to move, rotate, duplicate, or delete them."
    >
      <Uploader accept="application/pdf" files={files} onFilesChange={setFiles} label="Drag & drop a PDF, or click to upload" />

      {file && !current && <p className="mt-6 text-sm text-neutral-500">Opening your PDF…</p>}
      {current && "error" in current && (
        <p role="alert" className="mt-6 text-sm text-red-700 dark:text-red-300">
          {current.error}
        </p>
      )}

      {doc && (
        <>
          <div className="my-6 flex flex-wrap items-start justify-between gap-3">
            <form onSubmit={deleteRange} className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <label htmlFor="delete-range" className="text-sm font-medium">
                  Delete pages
                </label>
                <input
                  id="delete-range"
                  type="text"
                  value={rangeToDelete}
                  onChange={(e) => setRangeToDelete(e.target.value)}
                  placeholder="e.g. 2,4-5"
                  aria-describedby={rangeError ? "delete-range-error" : undefined}
                  className="w-32 rounded-lg border border-neutral-200 px-3 py-1.5 text-sm dark:border-neutral-800 dark:bg-neutral-900"
                />
                <Button type="submit" variant="outline" size="sm" disabled={!rangeToDelete.trim()}>
                  Delete
                </Button>
              </div>
              {rangeError && (
                <p id="delete-range-error" role="alert" className="text-xs text-red-700 dark:text-red-300">
                  {rangeError}
                </p>
              )}
            </form>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" disabled={history.length < 2} onClick={() => setHistory(history.slice(0, -1))}>
                Undo
              </Button>
              <Button variant="ghost" size="sm" disabled={history.length < 2} onClick={() => setHistory(history.slice(0, 1))}>
                Start over
              </Button>
            </div>
          </div>

          <PageOrganizer doc={doc} pages={pages} onChange={(next) => setHistory([...history, next])} />

          <div className="mx-auto mt-8 max-w-2xl">
            <ProcessFlow
              key={`${order}/${rotations}`} // A new arrangement makes the last result out of date.
              tool="organize-pdf"
              files={files}
              canRun={!isUnchanged(pages, doc.numPages)}
              fallbackFilename="organized.pdf"
              runLabel={`Create PDF with ${pages.length} ${pages.length === 1 ? "page" : "pages"}`}
              run={() => {
                const formData = new FormData();
                formData.append("file", file);
                formData.append("order", order);
                formData.append("rotations", rotations);
                return callTool("organize-pdf", formData);
              }}
            />
          </div>
        </>
      )}
    </ToolPageShell>
  );
}
