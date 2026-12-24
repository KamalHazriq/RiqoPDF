"use client";

import { useState } from "react";
import { ConvertTool } from "@/components/convert-tool";
import { SelectField } from "@/components/fields";

export default function PdfToPdfaPage() {
  const [level, setLevel] = useState<"1" | "2" | "3">("2");

  return (
    <ConvertTool
      tool="pdf-to-pdfa"
      title="PDF to PDF/A"
      description="Make an archive copy that will still open and look the same in decades. Courts, libraries, and government portals often ask for PDF/A."
      runLabel="Convert to PDF/A"
      fallbackFilename="archive.pdf"
      fields={{ level }}
    >
      <SelectField
        label="Version"
        hint="Pick what the place you're sending it to asks for. If they don't say, use PDF/A-2b."
        value={level}
        onChange={setLevel}
        options={[
          ["2", "PDF/A-2b (recommended)"],
          ["1", "PDF/A-1b (oldest, no transparency)"],
          ["3", "PDF/A-3b (allows attachments)"],
        ]}
      />
    </ConvertTool>
  );
}
