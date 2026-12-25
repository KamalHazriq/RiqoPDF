"use client";

import { useEffect, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { TriangleAlert } from "lucide-react";
import { Field, PagesField, inputClass } from "@/components/fields";
import { PageStage, PreviewStatus, dragBox, type StagePoint } from "@/components/page-stage";
import { PlacedBox } from "@/components/placed-box";
import { ProcessFlow } from "@/components/process-flow";
import { ToolPageShell } from "@/components/tool-page-shell";
import { Uploader } from "@/components/uploader";
import { Button } from "@/components/ui/button";
import { callTool } from "@/lib/api";
import { toFormData } from "@/lib/form-data";
import type { ViewBox } from "@/lib/page-geometry";
import { scanForPersonalData, type FoundData } from "@/lib/personal-data";
import { usePdfPreview } from "@/lib/use-pdf-preview";

interface MarkedArea extends ViewBox {
  id: number;
  page: number;
}

const linesOf = (text: string) => text.split("\n").map((line) => line.trim()).filter(Boolean);

export default function RedactPdfPage() {
  const [files, setFiles] = useState<File[]>([]);
  const { doc, error, opening } = usePdfPreview(files[0]);
  const [page, setPage] = useState(0);
  const [searchText, setSearchText] = useState("");
  const [pages, setPages] = useState("");
  const [areas, setAreas] = useState<MarkedArea[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [drawing, setDrawing] = useState<StagePoint[] | null>(null);

  const terms = linesOf(searchText);
  const fields = {
    search_text: terms.join("\n"),
    pages,
    areas: areas.length
      ? JSON.stringify(areas.map(({ page, xPct, yPct, wPct, hPct }) => ({ page: page + 1, x: xPct, y: yPct, width: wPct, height: hPct })))
      : "",
  };

  function toggleTerm(term: string) {
    setSearchText((terms.includes(term) ? terms.filter((other) => other !== term) : [...terms, term]).join("\n"));
  }

  return (
    <ToolPageShell
      wide
      title="Redact PDF"
      description="Permanently remove text, pictures, or whole areas. What you mark is deleted from the file, not just covered."
    >
      <Uploader
        accept="application/pdf"
        files={files}
        onFilesChange={(next) => {
          setFiles(next);
          setPage(0);
          setAreas([]);
        }}
        label="Drag & drop a PDF, or click to upload"
      />
      <PreviewStatus opening={opening} error={error} />

      {files.length > 0 && !opening && (
        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="flex min-w-0 flex-col gap-5 lg:order-2">
            <Field
              label="Text to remove"
              hint="One per line. It's also removed from comments, form fields, bookmarks, links, and document details."
            >
              {(ids) => (
                <textarea
                  {...ids}
                  rows={4}
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder={"Jane Smith\n+60 12-345 6789"}
                  className={inputClass}
                />
              )}
            </Field>
            {doc && <Suggestions doc={doc} terms={terms} onToggle={toggleTerm} />}
            <PagesField label="Pages to search (leave empty for all)" value={pages} onChange={setPages} />
            <div>
              <p className="text-sm font-medium">Areas to remove</p>
              <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                Drag over anything on the page: a signature, a photo, part of a scan.
              </p>
              {areas.length > 0 && (
                <div className="mt-2 flex items-center gap-2">
                  <p role="status" className="text-sm">
                    {areas.length} marked
                  </p>
                  <Button variant="ghost" size="sm" onClick={() => setAreas([])}>
                    Clear
                  </Button>
                </div>
              )}
            </div>
          </div>

          {doc && (
            <PageStage
              doc={doc}
              page={page}
              onPageChange={setPage}
              label={files[0].name}
              cursor="crosshair"
              onDraw={(points, done) => {
                setDrawing(done ? null : points);
                const box = dragBox(points);
                if (!done || box.wPct < 0.5 || box.hPct < 0.3) return;
                const id = (areas.at(-1)?.id ?? 0) + 1;
                setAreas([...areas, { id, page, ...box }]);
                setSelected(id);
              }}
            >
              {() => (
                <>
                  {areas
                    .filter((area) => area.page === page)
                    .map((area, i) => (
                      <PlacedBox
                        key={area.id}
                        box={area}
                        label={`Area to remove ${i + 1}`}
                        selected={area.id === selected}
                        onSelect={() => setSelected(area.id)}
                        onChange={(box) => setAreas(areas.map((other) => (other.id === area.id ? { ...other, ...box } : other)))}
                        onDelete={() => setAreas(areas.filter((other) => other.id !== area.id))}
                        // See-through until it's final, so you can check what's under it.
                        className="bg-black/60"
                      />
                    ))}
                  {drawing && <DrawnArea box={dragBox(drawing)} />}
                </>
              )}
            </PageStage>
          )}
        </div>
      )}

      <div className="mx-auto mt-8 max-w-2xl">
        <ProcessFlow
          tool="redact-pdf"
          files={files}
          inputs={JSON.stringify(fields)}
          canRun={files.length === 1 && (terms.length > 0 || areas.length > 0)}
          fallbackFilename="redacted.pdf"
          runLabel="Redact PDF"
          run={(file) => callTool("redact-pdf", toFormData({ file, ...fields }))}
          renderResultInfo={(res) => {
            const count = Number(res.headers.get("x-redaction-count"));
            const attachments = Number(res.headers.get("x-unchecked-attachments"));
            if (!count) return null;
            return (
              <div className="flex flex-col items-center gap-1 text-center">
                <p className="text-sm text-neutral-500 dark:text-neutral-400">
                  Removed from {count} {count === 1 ? "place" : "places"}. Look through the file before you share it.
                </p>
                {attachments > 0 && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    This PDF has {attachments} attached {attachments === 1 ? "file" : "files"}, which we didn&apos;t search.
                  </p>
                )}
              </div>
            );
          }}
        />
      </div>
    </ToolPageShell>
  );
}

function DrawnArea({ box }: { box: ViewBox }) {
  return (
    <div
      className="pointer-events-none absolute border-2 border-dashed border-primary bg-black/40"
      style={{ left: `${box.xPct}%`, top: `${box.yPct}%`, width: `${box.wPct}%`, height: `${box.hPct}%` }}
    />
  );
}

/** Things that look private, found on this device, one click away from being removed. */
function Suggestions({ doc, terms, onToggle }: { doc: PDFDocumentProxy; terms: string[]; onToggle: (term: string) => void }) {
  const [scan, setScan] = useState<{ doc: PDFDocumentProxy; found: FoundData[]; hasText: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    scanForPersonalData(doc).then(
      (result) => !cancelled && setScan({ doc, ...result }),
      () => {}, // The document was closed, or can't be read: no suggestions.
    );
    return () => {
      cancelled = true;
    };
  }, [doc]);

  if (scan?.doc !== doc) return null;
  if (!scan.hasText) {
    return (
      <p className="flex gap-2 text-sm text-amber-900 dark:text-amber-200">
        <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden />
        This looks like a scan, so there&apos;s no text to search. Mark areas on the page instead, or run OCR PDF first.
      </p>
    );
  }
  if (!scan.found.length) return null;
  return (
    <fieldset>
      <legend className="text-sm font-medium">Found in this PDF</legend>
      <p className="mt-1 mb-2 text-xs text-neutral-500 dark:text-neutral-400">
        Tap to add. This only spots common patterns, so check for names and addresses yourself.
      </p>
      <div className="flex max-h-48 flex-wrap gap-2 overflow-y-auto p-0.5">
        {scan.found.map(({ kind, text }) => (
          <label
            key={text}
            title={kind}
            className="cursor-pointer rounded-full border border-neutral-200 px-3 py-1 text-xs transition-colors has-[:checked]:border-primary has-[:checked]:bg-primary-tint has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary dark:border-neutral-800 dark:has-[:checked]:border-primary"
          >
            <input type="checkbox" aria-label={`${kind}: ${text}`} checked={terms.includes(text)} onChange={() => onToggle(text)} className="sr-only" />
            <span translate="no">{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
