"use client";

import { ConvertTool } from "@/components/convert-tool";

export default function RepairPdfPage() {
  return (
    <ConvertTool
      tool="repair-pdf"
      title="Repair PDF"
      description="Rebuild a damaged PDF's internal structure and recover whatever pages remain readable."
      runLabel="Repair PDF"
      fallbackFilename="repaired.pdf"
      renderResultInfo={(res) => {
        const pages = Number(res.headers.get("x-recovered-pages"));
        if (!pages) return null;
        return (
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            {pages} {pages === 1 ? "page" : "pages"} recovered
          </p>
        );
      }}
    />
  );
}
