"use client";

import { useState } from "react";
import { Checkbox, ColorField, PagesField, PositionField, RangeField, SelectField, TextField, type Position } from "@/components/fields";
import { LivePreview } from "@/components/live-preview";
import { PreviewStatus } from "@/components/page-stage";
import { ProcessFlow } from "@/components/process-flow";
import { ToolPageShell } from "@/components/tool-page-shell";
import { Uploader } from "@/components/uploader";
import { callTool } from "@/lib/api";
import { toFormData } from "@/lib/form-data";
import { targetIndices } from "@/lib/page-spec";
import { translate } from "@/lib/i18n/translate";
import type { FontFamily } from "@/lib/stamps";
import { usePdfPreview } from "@/lib/use-pdf-preview";

const EXAMPLES = ["1", "Page 1", "1 / 10", "Page 1 of 10", "– 1 –"] as const;
const FORMATS = [...EXAMPLES.map((example) => [example, example] as const), ["custom", "Your own…"] as const];

/** The numbers go on the page in the language they were shown in. */
const templateFor = (example: string) => translate(example).replace("10", "{total}").replace("1", "{n}");

const MARGINS = [
  ["18", "Narrow"],
  ["28", "Normal"],
  ["48", "Wide"],
] as const;

export default function PageNumbersPage() {
  const [files, setFiles] = useState<File[]>([]);
  const [position, setPosition] = useState<Position>("bottom-center");
  const [format, setFormat] = useState<(typeof FORMATS)[number][0]>("1");
  const [custom, setCustom] = useState("{n}");
  const [startAt, setStartAt] = useState("1");
  const [skipFirst, setSkipFirst] = useState(false);
  const [facing, setFacing] = useState(false);
  const [margin, setMargin] = useState<(typeof MARGINS)[number][0]>("28");
  const [family, setFamily] = useState<FontFamily>("sans");
  const [size, setSize] = useState(11);
  const [bold, setBold] = useState(false);
  const [color, setColor] = useState("#111827");
  const [pages, setPages] = useState("");
  const { doc, error, opening } = usePdfPreview(files[0]);

  const template = format === "custom" ? custom : templateFor(format);
  const fields = {
    position,
    template,
    start_at: startAt || "1",
    facing: String(facing),
    margin,
    family,
    font_size: String(size),
    bold: String(bold),
    color,
  };
  // An open-ended range, so it fits every file whatever its length.
  const targets = pages.trim() || (skipFirst ? "2-" : "");

  // Pages 1 and 2, or 3 and 4: the pair a book would show side by side.
  const numbered = doc ? targetIndices(targets, doc.numPages) : [];
  const firstShown = Math.floor((numbered[0] ?? 0) / 2) * 2;
  const shown = [firstShown, firstShown + 1].filter((page) => page < (doc?.numPages ?? 0));
  const preview = {
    ...fields,
    pages: shown.flatMap((page, i) => (numbered.includes(page) ? [i + 1] : [])).join(","),
    total_pages: String(Number(fields.start_at) + numbered.length - 1),
  };

  return (
    <ToolPageShell wide title="Page Numbers" description="Add page numbers wherever you want them, in the style you want.">
      <Uploader accept="application/pdf" multiple files={files} onFilesChange={setFiles} label="Drag & drop PDFs, or click to upload" />
      <PreviewStatus opening={opening} error={error} />

      <div className="mt-6 grid gap-8 lg:grid-cols-2">
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-[auto_1fr] gap-6">
            <PositionField value={position} onChange={setPosition} edgesOnly />
            <div className="flex flex-col gap-4">
              <SelectField label="Format" value={format} onChange={setFormat} options={FORMATS} />
              {format === "custom" && (
                <TextField label="Your format" hint="{n} is the page number, {total} the last one." value={custom} onChange={(e) => setCustom(e.target.value)} />
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <TextField label="Start counting at" type="number" min={0} value={startAt} onChange={(e) => setStartAt(e.target.value)} />
            <SelectField label="Distance from the edge" value={margin} onChange={setMargin} options={MARGINS} />
          </div>
          <PagesField value={pages} onChange={setPages} />
          <div className="flex flex-col gap-3">
            {!pages.trim() && (
              <Checkbox checked={skipFirst} onChange={setSkipFirst} hint="For a cover page. Counting starts on page 2.">
                Skip the first page
              </Checkbox>
            )}
            <Checkbox checked={facing} onChange={setFacing} hint="Left and right swap on even pages, so numbers stay on the outside when it's bound.">
              Printed on both sides, like a book
            </Checkbox>
          </div>
          <div className="grid grid-cols-2 items-end gap-4">
            <SelectField
              label="Font"
              value={family}
              onChange={setFamily}
              options={[
                ["sans", "Sans"],
                ["serif", "Serif"],
                ["mono", "Typewriter"],
              ]}
            />
            <div className="pb-2.5">
              <Checkbox checked={bold} onChange={setBold}>
                Bold
              </Checkbox>
            </div>
          </div>
          <RangeField label="Text size" unit=" pt" min={6} max={36} value={size} onChange={setSize} />
          <ColorField value={color} onChange={setColor} />
        </div>

        <div className="flex flex-col gap-6">
          {doc && numbered.length > 0 && <LivePreview file={files[0]} tool="page-numbers" pages={shown} fields={preview} />}
          <ProcessFlow
            tool="page-numbers"
            files={files}
            inputs={JSON.stringify({ ...fields, targets })}
            batch
            canRun={files.length > 0 && template.includes("{n}")}
            fallbackFilename="numbered.pdf"
            runLabel="Add page numbers"
            run={(file) => callTool("page-numbers", toFormData({ file, ...fields, pages: targets }))}
          />
        </div>
      </div>
    </ToolPageShell>
  );
}
