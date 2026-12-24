"use client";

import { useState } from "react";
import { Checkbox, Choices, ColorField, PagesField, PositionField, RangeField, SelectField, TextField, type Position } from "@/components/fields";
import { LivePreview } from "@/components/live-preview";
import { PreviewStatus } from "@/components/page-stage";
import { ProcessFlow } from "@/components/process-flow";
import { ToolPageShell } from "@/components/tool-page-shell";
import { Uploader } from "@/components/uploader";
import { callTool } from "@/lib/api";
import { toFormData } from "@/lib/form-data";
import { IMAGE_ACCEPT } from "@/lib/images";
import { targetIndices } from "@/lib/page-spec";
import type { FontFamily } from "@/lib/stamps";
import { usePdfPreview } from "@/lib/use-pdf-preview";

export default function WatermarkPage() {
  const [files, setFiles] = useState<File[]>([]);
  const [type, setType] = useState<"text" | "image">("text");
  const [text, setText] = useState("CONFIDENTIAL");
  const [images, setImages] = useState<File[]>([]);
  const [family, setFamily] = useState<FontFamily>("sans");
  const [bold, setBold] = useState(true);
  const [color, setColor] = useState("#808080");
  const [position, setPosition] = useState<Position>("center");
  const [tile, setTile] = useState(false);
  const [size, setSize] = useState(60);
  const [opacity, setOpacity] = useState(35);
  const [rotation, setRotation] = useState(45);
  const [layer, setLayer] = useState<"over" | "under">("over");
  const [pages, setPages] = useState("");
  const { doc, error, opening } = usePdfPreview(files[0]);

  const ready = type === "text" ? text.trim().length > 0 : images.length === 1;
  const fields: Record<string, string | File> = {
    watermark_type: type,
    ...(type === "text" ? { text, family, color, bold: String(bold) } : images[0] && { image: images[0] }),
    position,
    tile: String(tile),
    size_percent: String(size),
    opacity: String(opacity / 100),
    rotation: String(rotation),
    layer,
  };

  return (
    <ToolPageShell wide title="Watermark" description="Stamp text or a logo onto your PDFs, in any size, colour, angle, and place.">
      <Uploader accept="application/pdf" multiple files={files} onFilesChange={setFiles} label="Drag & drop PDFs, or click to upload" />
      <PreviewStatus opening={opening} error={error} />

      <div className="mt-6 grid gap-8 lg:grid-cols-2">
        <div className="flex flex-col gap-5">
          <Choices
            label="Watermark"
            value={type}
            onChange={setType}
            options={[
              ["text", "Text"],
              ["image", "Picture"],
            ]}
          />
          {type === "text" ? (
            <>
              <TextField label="Text" value={text} onChange={(e) => setText(e.target.value)} />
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
              <ColorField value={color} onChange={setColor} />
            </>
          ) : (
            <Uploader accept={IMAGE_ACCEPT} files={images} onFilesChange={setImages} label="Upload a logo or picture" />
          )}
          <div className="grid grid-cols-2 gap-4">
            <Choices
              label="Repeat"
              value={tile ? "tile" : "once"}
              onChange={(value) => setTile(value === "tile")}
              options={[
                ["once", "Once"],
                ["tile", "Fill the page"],
              ]}
            />
            {!tile && <PositionField value={position} onChange={setPosition} />}
          </div>
          <RangeField label="Size" unit="% of page width" min={5} max={100} step={5} value={size} onChange={setSize} />
          <RangeField label="Angle" unit="°" min={-90} max={90} step={5} value={rotation} onChange={setRotation} />
          <RangeField label="Opacity" unit="%" min={5} max={100} step={5} value={opacity} onChange={setOpacity} />
          <Choices
            label="Layer"
            value={layer}
            onChange={setLayer}
            options={[
              ["over", "Over the content"],
              ["under", "Behind the content"],
            ]}
          />
          <PagesField value={pages} onChange={setPages} />
        </div>

        <div className="flex flex-col gap-6">
          {doc && ready && <LivePreview file={files[0]} tool="watermark" pages={[targetIndices(pages, doc.numPages)[0] ?? 0]} fields={fields} />}
          <ProcessFlow
            tool="watermark"
            files={files}
            inputs={JSON.stringify({ ...fields, pages, image: images[0]?.name })}
            batch
            canRun={files.length > 0 && ready}
            fallbackFilename="watermarked.pdf"
            runLabel="Add watermark"
            run={(file) => callTool("watermark", toFormData({ file, ...fields, pages }))}
          />
        </div>
      </div>
    </ToolPageShell>
  );
}
