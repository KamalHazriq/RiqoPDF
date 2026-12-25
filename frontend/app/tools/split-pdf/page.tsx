"use client";

import { useState } from "react";
import { SelectField, TextField } from "@/components/fields";
import { PagePicker } from "@/components/page-picker";
import { PreviewStatus } from "@/components/page-stage";
import { ProcessFlow } from "@/components/process-flow";
import { ToolPageShell } from "@/components/tool-page-shell";
import { Uploader } from "@/components/uploader";
import { callTool } from "@/lib/api";
import { toFormData } from "@/lib/form-data";
import { usePdfPreview } from "@/lib/use-pdf-preview";

type Mode = "every-page" | "pages" | "ranges" | "every-n" | "size";

export default function SplitPdfPage() {
  const [files, setFiles] = useState<File[]>([]);
  const { doc, error, opening } = usePdfPreview(files[0]);
  const [mode, setMode] = useState<Mode>("every-page");
  const [picked, setPicked] = useState<number[]>([]);
  const [ranges, setRanges] = useState("");
  const [every, setEvery] = useState("2");
  const [maxMb, setMaxMb] = useState("5");

  const fields: Record<string, string> = {
    mode,
    ...(mode === "pages" && { pages: picked.map((page) => page + 1).join(",") }),
    ...(mode === "ranges" && { pages: ranges }),
    ...(mode === "every-n" && { every }),
    ...(mode === "size" && { max_mb: maxMb }),
  };
  const ready = { "every-page": true, pages: picked.length > 0, ranges: ranges.trim() !== "", "every-n": Number(every) >= 1, size: Number(maxMb) > 0 }[mode];

  return (
    <ToolPageShell wide title="Split PDF" description="Pull out the pages you need, or cut a PDF into several files.">
      <Uploader
        accept="application/pdf"
        files={files}
        onFilesChange={(next) => {
          setFiles(next);
          setPicked([]);
        }}
        label="Drag & drop a PDF, or click to upload"
      />
      <PreviewStatus opening={opening} error={error} />

      <div className="mx-auto mt-6 grid max-w-2xl gap-4 sm:grid-cols-2">
        <SelectField
          label="How to split"
          value={mode}
          onChange={setMode}
          options={[
            ["every-page", "Every page on its own"],
            ["pages", "Pick pages for one new PDF"],
            ["ranges", "By page ranges"],
            ["every-n", "Every few pages"],
            ["size", "By file size"],
          ]}
        />
        {mode === "ranges" && (
          <TextField
            label="Ranges"
            hint="Each range becomes its own PDF. End with a dash to go to the last page."
            placeholder="e.g. 1-3, 4-6, 7-"
            value={ranges}
            onChange={(e) => setRanges(e.target.value)}
          />
        )}
        {mode === "every-n" && <TextField label="Pages in each file" type="number" min={1} value={every} onChange={(e) => setEvery(e.target.value)} />}
        {mode === "size" && <TextField label="Largest file size (MB)" type="number" min={0.1} step={0.5} value={maxMb} onChange={(e) => setMaxMb(e.target.value)} />}
      </div>

      {doc && mode === "pages" && (
        <div className="mt-8">
          <PagePicker doc={doc} picked={picked} onChange={setPicked} />
        </div>
      )}

      <div className="mx-auto mt-8 max-w-2xl">
        <ProcessFlow
          tool="split-pdf"
          files={files}
          inputs={JSON.stringify(fields)}
          canRun={files.length === 1 && ready}
          fallbackFilename={mode === "pages" ? "split.pdf" : "split_pages.zip"}
          runLabel={mode === "pages" && picked.length ? `Extract ${picked.length} ${picked.length === 1 ? "page" : "pages"}` : "Split PDF"}
          run={(file) => callTool("split-pdf", toFormData({ file, ...fields }))}
        />
      </div>
    </ToolPageShell>
  );
}
