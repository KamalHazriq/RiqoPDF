"use client";

import { useState } from "react";
import { Choices, PagesField } from "@/components/fields";
import { PageStage, PreviewStatus, dragBox, type StagePoint } from "@/components/page-stage";
import { PlacedBox } from "@/components/placed-box";
import { ProcessFlow } from "@/components/process-flow";
import { ToolPageShell } from "@/components/tool-page-shell";
import { Uploader } from "@/components/uploader";
import { Button } from "@/components/ui/button";
import { callTool } from "@/lib/api";
import { toFormData } from "@/lib/form-data";
import type { ViewBox } from "@/lib/page-geometry";
import { targetIndices } from "@/lib/page-spec";
import { contentBox } from "@/lib/pdf-thumbnail";
import { usePdfPreview } from "@/lib/use-pdf-preview";

const WHOLE_PAGE: ViewBox = { xPct: 0, yPct: 0, wPct: 100, hPct: 100 };

export default function CropPdfPage() {
  const [files, setFiles] = useState<File[]>([]);
  const file = files[0];
  const { doc, error, opening } = usePdfPreview(file);
  const [page, setPage] = useState(0);
  const [area, setArea] = useState(WHOLE_PAGE);
  const [scope, setScope] = useState<"all" | "this" | "some">("all");
  const [pages, setPages] = useState("");
  const [finding, setFinding] = useState(false);
  const [drawing, setDrawing] = useState<StagePoint[] | null>(null);

  const spec = scope === "all" ? "" : scope === "this" ? String(page + 1) : pages;
  const shown = drawing ? dragBox(drawing) : area;
  const cropped = area.wPct < 99.9 || area.hPct < 99.9;
  const fields = {
    top_percent: String(area.yPct),
    left_percent: String(area.xPct),
    right_percent: String(Math.max(0, 100 - area.xPct - area.wPct)),
    bottom_percent: String(Math.max(0, 100 - area.yPct - area.hPct)),
    pages: spec,
  };

  async function trimMargins() {
    setFinding(true);
    // One area for all chosen pages, so nothing on any of them is cut off.
    const found = await contentBox(doc!, targetIndices(spec, doc!.numPages));
    if (found) setArea(found);
    setFinding(false);
  }

  return (
    <ToolPageShell wide title="Crop PDF" description="Drag a box around the part of the page you want to keep.">
      <Uploader
        accept="application/pdf"
        files={files}
        onFilesChange={(next) => {
          setFiles(next);
          setPage(0);
          setArea(WHOLE_PAGE);
        }}
        label="Drag & drop a PDF, or click to upload"
      />
      <PreviewStatus opening={opening} error={error} />

      {doc && (
        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <PageStage
            doc={doc}
            page={page}
            onPageChange={setPage}
            label={file.name}
            cursor="crosshair"
            onDraw={(points, done) => {
              setDrawing(done ? null : points);
              const box = dragBox(points);
              if (done && box.wPct > 2 && box.hPct > 2) setArea(box);
            }}
          >
            {() => (
              <PlacedBox
                box={shown}
                onChange={setArea}
                selected
                onSelect={() => {}}
                label="Area to keep"
                // Everything outside the area is dimmed by this box's huge shadow.
                className="shadow-[0_0_0_200vmax_rgba(0,0,0,0.5)]"
              />
            )}
          </PageStage>

          <div className="flex flex-col gap-5">
            <Choices
              label="Crop"
              value={scope}
              onChange={setScope}
              options={[
                ["all", "All pages"],
                ["this", "This page"],
                ["some", "Some pages"],
              ]}
            />
            {scope === "some" && <PagesField label="Pages" value={pages} onChange={setPages} />}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={trimMargins} disabled={finding}>
                {finding ? "Looking…" : "Trim empty margins"}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setArea(WHOLE_PAGE)} disabled={!cropped}>
                Reset
              </Button>
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Cropping hides what&apos;s outside the box, but it stays in the file. To remove private information for good, use Redact PDF.
            </p>
          </div>
        </div>
      )}

      <div className="mx-auto mt-8 max-w-2xl">
        <ProcessFlow
          tool="crop-pdf"
          files={files}
          inputs={JSON.stringify(fields)}
          canRun={files.length === 1 && cropped && (scope !== "some" || pages.trim().length > 0)}
          fallbackFilename="cropped.pdf"
          runLabel="Crop PDF"
          run={(source) => callTool("crop-pdf", toFormData({ file: source, ...fields }))}
        />
      </div>
    </ToolPageShell>
  );
}
