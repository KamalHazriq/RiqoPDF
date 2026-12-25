"use client";

import { useState } from "react";
import { CalendarDays, CopyPlus, PenLine, Redo2, Trash2, Type, Undo2 } from "lucide-react";
import { AnnotationLayer } from "@/components/annotation-layer";
import { ColorField, RangeField } from "@/components/fields";
import { PageStage, PreviewStatus } from "@/components/page-stage";
import { ProcessFlow } from "@/components/process-flow";
import { SignaturePad } from "@/components/signature-pad";
import { ToolPageShell } from "@/components/tool-page-shell";
import { Uploader } from "@/components/uploader";
import { Button } from "@/components/ui/button";
import { callTool } from "@/lib/api";
import type { SignatureImage } from "@/lib/signature-image";
import { middleOfPage, useAnnotations } from "@/lib/use-annotations";
import { usePdfPreview } from "@/lib/use-pdf-preview";

export default function SignPdfPage() {
  const [files, setFiles] = useState<File[]>([]);
  const file = files[0];
  const { doc, error, opening } = usePdfPreview(file);
  const [page, setPage] = useState(0);
  const [signature, setSignature] = useState<SignatureImage | null>(null);
  const placed = useAnnotations();
  const { items, selected } = placed;

  function changeFiles(next: File[]) {
    setFiles(next);
    setPage(0);
    placed.reset([]);
  }

  async function pageSize() {
    const { width, height } = (await doc!.getPage(page + 1)).getViewport({ scale: 1 });
    return { width, height };
  }

  async function placeSignature() {
    if (!signature) return;
    const box = middleOfPage(28, signature.aspect, await pageSize());
    // People mostly sign near the bottom.
    placed.add({ type: "image", page, ...box, yPct: Math.min(75, 98 - box.hPct), dataUrl: signature.dataUrl });
  }

  async function placeText(text: string) {
    const box = middleOfPage(26, 0.12, await pageSize());
    const id = placed.add({ type: "text", page, ...box, yPct: 70, text, fontSize: 12, color: "#111827" });
    if (!text) placed.edit(id);
  }

  return (
    <ToolPageShell wide title="Sign PDF" description="Draw, type, or upload your signature, then place it exactly where it belongs.">
      <p className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
        <strong className="font-medium">For everyday, low-stakes paperwork.</strong> This adds a picture of your
        signature. It doesn&apos;t verify who signed or lock the file against changes, so check what the other side
        accepts before using it for contracts, legal, or government documents.
      </p>

      <Uploader accept="application/pdf" files={files} onFilesChange={changeFiles} label="Drag & drop a PDF, or click to upload" />
      <PreviewStatus opening={opening} error={error} />

      {doc && (
        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="flex min-w-0 flex-col gap-3 lg:order-2">
            <SignaturePad onChange={setSignature} />
            <Button onClick={placeSignature} disabled={!signature}>
              <PenLine size={16} />
              Place on page {page + 1}
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => placeText(new Date().toLocaleDateString())}>
                <CalendarDays size={16} />
                Date
              </Button>
              <Button variant="outline" onClick={() => placeText("")}>
                <Type size={16} />
                Text
              </Button>
            </div>

            {selected && (
              <div className="mt-2 flex flex-col gap-4 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
                <p className="text-sm font-medium">{selected.type === "text" ? "Selected text" : "Selected signature"}</p>
                {selected.type === "text" && (
                  <>
                    <RangeField label="Size" unit=" pt" min={6} max={48} value={selected.fontSize} onChange={(fontSize) => placed.change(selected.id, { fontSize }, `size ${selected.id}`)} />
                    <ColorField value={selected.color} onChange={(color) => placed.change(selected.id, { color }, `color ${selected.id}`)} />
                  </>
                )}
                <div className="flex flex-wrap gap-2">
                  {doc.numPages > 1 && (
                    <Button variant="outline" size="sm" onClick={() => placed.copyToEveryPage(selected.id, doc.numPages)}>
                      <CopyPlus size={14} />
                      Put on every page
                    </Button>
                  )}
                  <Button variant="outline" size="sm" onClick={() => placed.remove(selected.id)}>
                    <Trash2 size={14} />
                    Remove
                  </Button>
                </div>
              </div>
            )}
          </div>

          <div className="min-w-0">
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                {items.length ? "Drag to move, pull a corner to resize." : "Make your signature, then place it on the page."}
              </p>
              <span className="flex">
                <Button variant="ghost" size="sm" aria-label="Undo" disabled={!placed.canUndo} onClick={placed.undo}>
                  <Undo2 size={16} />
                </Button>
                <Button variant="ghost" size="sm" aria-label="Redo" disabled={!placed.canRedo} onClick={placed.redo}>
                  <Redo2 size={16} />
                </Button>
              </span>
            </div>
            <PageStage doc={doc} page={page} onPageChange={setPage} label={file.name} onBackgroundClick={() => placed.select(null)}>
              {(info) => (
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
              )}
            </PageStage>
          </div>
        </div>
      )}

      <div className="mx-auto mt-8 max-w-2xl">
        <ProcessFlow
          tool="sign-pdf"
          files={files}
          inputs={items}
          canRun={files.length === 1 && items.length > 0}
          fallbackFilename="signed.pdf"
          runLabel="Sign PDF"
          run={(source) => {
            const formData = new FormData();
            formData.append("file", source);
            formData.append("items", JSON.stringify(items));
            return callTool("sign-pdf", formData);
          }}
        />
      </div>
    </ToolPageShell>
  );
}
