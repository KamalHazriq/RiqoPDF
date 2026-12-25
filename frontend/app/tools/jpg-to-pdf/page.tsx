"use client";

import { useState } from "react";
import { Checkbox, Choices, SelectField } from "@/components/fields";
import { ProcessFlow } from "@/components/process-flow";
import { ToolPageShell } from "@/components/tool-page-shell";
import { Uploader } from "@/components/uploader";
import { callTool } from "@/lib/api";
import { toFormData } from "@/lib/form-data";
import { IMAGE_ACCEPT } from "@/lib/images";

export default function JpgToPdfPage() {
  const [files, setFiles] = useState<File[]>([]);
  const [pageSize, setPageSize] = useState<"fit" | "a4" | "letter">("fit");
  const [orientation, setOrientation] = useState<"auto" | "portrait" | "landscape">("auto");
  const [margin, setMargin] = useState<"none" | "small" | "big">("none");
  const [separate, setSeparate] = useState(false);

  const fields = { page_size: pageSize, orientation, margin, separate: String(separate) };

  return (
    <ToolPageShell title="JPG to PDF" description="Turn photos and pictures into a PDF: JPG, PNG, WebP, GIF, and more. Drag the list to set the order.">
      <Uploader accept={IMAGE_ACCEPT} multiple sortable thumbnails files={files} onFilesChange={setFiles} label="Drag & drop pictures, or click to upload" />

      <div className="mt-6 flex flex-col gap-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Page size"
            value={pageSize}
            onChange={setPageSize}
            options={[
              ["fit", "Same as the picture"],
              ["a4", "A4"],
              ["letter", "US Letter"],
            ]}
          />
          {pageSize !== "fit" && (
            <SelectField
              label="Direction"
              value={orientation}
              onChange={setOrientation}
              options={[
                ["auto", "Follow each picture"],
                ["portrait", "Portrait"],
                ["landscape", "Landscape"],
              ]}
            />
          )}
        </div>
        <Choices
          label="Margin"
          value={margin}
          onChange={setMargin}
          options={[
            ["none", "None"],
            ["small", "Small"],
            ["big", "Big"],
          ]}
        />
        {files.length > 1 && (
          <Checkbox checked={separate} onChange={setSeparate}>
            Make a separate PDF for each picture
          </Checkbox>
        )}
      </div>

      <div className="mt-6">
        <ProcessFlow
          tool="jpg-to-pdf"
          files={files}
          inputs={JSON.stringify(fields)}
          canRun={files.length > 0}
          fallbackFilename="converted.pdf"
          runLabel="Convert to PDF"
          run={() => callTool("jpg-to-pdf", toFormData({ files, ...fields }))}
        />
      </div>
    </ToolPageShell>
  );
}
