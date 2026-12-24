"use client";

import { useState } from "react";
import { ConvertTool } from "@/components/convert-tool";
import { Choices, PagesField, SelectField } from "@/components/fields";

export default function PdfToJpgPage() {
  const [mode, setMode] = useState<"pages" | "images">("pages");
  const [dpi, setDpi] = useState<"72" | "150" | "300">("150");
  const [format, setFormat] = useState<"jpg" | "png">("jpg");
  const [pages, setPages] = useState("");

  return (
    <ConvertTool
      tool="pdf-to-jpg"
      title="PDF to JPG"
      description="Save pages as images, or pull out the pictures inside a PDF."
      runLabel={mode === "pages" ? "Convert to images" : "Extract pictures"}
      fallbackFilename="pages.zip"
      fields={{ mode, pages: pages.trim(), ...(mode === "pages" && { dpi, image_format: format }) }}
    >
      <Choices
        label="What to save"
        value={mode}
        onChange={setMode}
        options={[
          ["pages", "Each page as an image"],
          ["images", "The pictures inside"],
        ]}
      />
      {mode === "pages" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Quality"
            value={dpi}
            onChange={setDpi}
            options={[
              ["72", "Small, for email (72 DPI)"],
              ["150", "Normal, for screens (150 DPI)"],
              ["300", "High, for printing (300 DPI)"],
            ]}
          />
          <SelectField
            label="Format"
            value={format}
            onChange={setFormat}
            options={[
              ["jpg", "JPG, smaller files"],
              ["png", "PNG, sharper text"],
            ]}
          />
        </div>
      )}
      <PagesField value={pages} onChange={setPages} />
    </ConvertTool>
  );
}
