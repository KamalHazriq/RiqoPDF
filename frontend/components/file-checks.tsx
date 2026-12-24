"use client";

import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { inspectPdf, type PdfFacts } from "@/lib/pdf-inspect";
import { toolWarnings } from "@/lib/tool-warnings";

/** Says what the tool will change about the chosen files, before it runs. */
export function FileChecks({ tool, files }: { tool: string; files: File[] }) {
  const [checked, setChecked] = useState<{ files: File[]; facts: PdfFacts[] } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const pdfs = files.filter((file) => file.name.toLowerCase().endsWith(".pdf"));
    Promise.all(pdfs.map(inspectPdf)).then((facts) => {
      if (!cancelled) setChecked({ files, facts: facts.filter((f) => f !== null) });
    });
    return () => {
      cancelled = true;
    };
  }, [files]);

  const warnings = files.length && checked?.files === files ? toolWarnings(tool, checked.facts) : [];

  return (
    <div role="status">
      {warnings.length > 0 && (
        <ul className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          {warnings.map((warning) => (
            <li key={warning} className="flex gap-2">
              <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden />
              {warning}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
