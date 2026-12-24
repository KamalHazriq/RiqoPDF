"use client";

import { useState } from "react";
import { ConvertTool } from "@/components/convert-tool";
import { SelectField } from "@/components/fields";

export default function ExcelToPdfPage() {
  const [layout, setLayout] = useState<"printed" | "one-page">("printed");

  return (
    <ConvertTool
      tool="excel-to-pdf"
      title="Excel to PDF"
      description="Convert spreadsheets into PDFs."
      accept=".xls,.xlsx,.ods,.csv"
      uploadLabel="Drag & drop spreadsheets, or click to upload (Excel, OpenDocument, or CSV)"
      runLabel="Convert to PDF"
      fallbackFilename="converted.pdf"
      fields={{ layout }}
    >
      <SelectField
        label="Layout"
        hint="Wide sheets are cut across several pages when printed. One page per sheet keeps every column together."
        value={layout}
        onChange={setLayout}
        options={[
          ["printed", "The way it would print"],
          ["one-page", "Each sheet on one page"],
        ]}
      />
    </ConvertTool>
  );
}
