"use client";

import { useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { RotateCcw, RotateCw } from "lucide-react";
import { PageGrid, PagePreview } from "@/components/page-preview";
import { TileButton } from "@/components/page-organizer";
import { PreviewStatus } from "@/components/page-stage";
import { ProcessFlow } from "@/components/process-flow";
import { ToolPageShell } from "@/components/tool-page-shell";
import { Uploader } from "@/components/uploader";
import { Button } from "@/components/ui/button";
import { callTool } from "@/lib/api";
import { toFormData } from "@/lib/form-data";
import { usePdfPreview } from "@/lib/use-pdf-preview";

const isTurned = (turn: number) => turn % 360 !== 0;

export default function RotatePdfPage() {
  const [files, setFiles] = useState<File[]>([]);
  const several = files.length > 1;
  const { doc, error, opening } = usePdfPreview(several ? undefined : files[0]);
  // One turn per page for a single PDF, or one for everything.
  const [turns, setTurns] = useState<number[]>([]);
  const [turnedDoc, setTurnedDoc] = useState<PDFDocumentProxy | null>(null);
  const [turnAll, setTurnAll] = useState(0);

  if (doc && doc !== turnedDoc) {
    setTurnedDoc(doc);
    setTurns(Array(doc.numPages).fill(turnAll));
  }

  // Without a preview, for example of a damaged file, everything still turns together.
  const fields: Record<string, string> = doc ? { rotations: turns.join(",") } : { degrees: String(turnAll) };

  function turnEverything(by: number) {
    setTurnAll(turnAll + by);
    setTurns(turns.map((turn) => turn + by));
  }

  return (
    <ToolPageShell wide title="Rotate PDF" description="Turn whole documents at once, or single pages that came out sideways.">
      <Uploader
        accept="application/pdf"
        multiple
        files={files}
        onFilesChange={(next) => {
          setFiles(next);
          // Entirely different files start out unturned.
          if (!next.some((file) => files.includes(file))) setTurnAll(0);
        }}
        label="Drag & drop PDFs, or click to upload"
      />
      <PreviewStatus opening={opening} error={error} />

      {files.length > 0 && (
        <div className="my-6 flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => turnEverything(-90)}>
            <RotateCcw size={16} />
            {several ? "All files left" : "All pages left"}
          </Button>
          <Button variant="outline" onClick={() => turnEverything(90)}>
            <RotateCw size={16} />
            {several ? "All files right" : "All pages right"}
          </Button>
          {!doc && (
            <p role="status" className="text-sm text-neutral-500 dark:text-neutral-400">
              {isTurned(turnAll) ? `Turning ${((turnAll % 360) + 360) % 360}° clockwise` : "Not turned yet"}
            </p>
          )}
        </div>
      )}

      {doc && (
        <PageGrid>
          {turns.map((turn, page) => (
            <li key={page} className="rounded-xl border border-neutral-200 bg-surface pb-2 shadow-[var(--shadow-resting)] dark:border-neutral-800">
              <PagePreview doc={doc} page={page} turn={turn} />
              <div className="flex items-center justify-center gap-1">
                <TileButton label={`Turn page ${page + 1} left`} onClick={() => setTurns(turns.with(page, turn - 90))}>
                  <RotateCcw size={15} />
                </TileButton>
                <span className="text-xs text-neutral-500 dark:text-neutral-400">Page {page + 1}</span>
                <TileButton label={`Turn page ${page + 1} right`} onClick={() => setTurns(turns.with(page, turn + 90))}>
                  <RotateCw size={15} />
                </TileButton>
              </div>
            </li>
          ))}
        </PageGrid>
      )}

      <div className="mx-auto mt-8 max-w-2xl">
        <ProcessFlow
          tool="rotate-pdf"
          files={files}
          inputs={JSON.stringify(fields)}
          batch
          // Not while the previews open: that changes what there is to turn.
          canRun={files.length > 0 && !opening && (doc ? turns.some(isTurned) : isTurned(turnAll))}
          fallbackFilename="rotated.pdf"
          runLabel="Rotate PDF"
          run={(file) => callTool("rotate-pdf", toFormData({ file, ...fields }))}
        />
      </div>
    </ToolPageShell>
  );
}
