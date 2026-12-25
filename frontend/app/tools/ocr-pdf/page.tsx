"use client";

import { useState } from "react";
import { ConvertTool } from "@/components/convert-tool";
import { Checkbox } from "@/components/fields";
import { LANGUAGES, MAX_LANGUAGES, type Language } from "@/lib/languages";

export default function OcrPdfPage() {
  const [languages, setLanguages] = useState<Language[]>(["eng"]);
  const [straighten, setStraighten] = useState(true);

  return (
    <ConvertTool
      tool="ocr-pdf"
      title="OCR PDF"
      description="Turn a scanned or image-only PDF into one you can search, select, and copy text from. It's read on your device."
      uploadLabel="Drag & drop scanned PDFs, or click to upload"
      runLabel="Run OCR"
      fallbackFilename="searchable.pdf"
      fields={{ language: languages.join("+"), straighten: String(straighten) }}
      ready={languages.length > 0}
    >
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Languages in the document (up to {MAX_LANGUAGES})</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {LANGUAGES.map(([code, name]) => {
            const checked = languages.includes(code);
            return (
              <label
                key={code}
                className="flex cursor-pointer items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2 text-sm transition-colors has-[:checked]:border-primary has-[:checked]:bg-primary-tint has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary dark:border-neutral-800"
              >
                <input
                  type="checkbox"
                  className="accent-primary focus-visible:outline-none"
                  checked={checked}
                  disabled={!checked && languages.length >= MAX_LANGUAGES}
                  onChange={() => setLanguages(checked ? languages.filter((l) => l !== code) : [...languages, code])}
                />
                {name}
              </label>
            );
          })}
        </div>
      </fieldset>
      <Checkbox checked={straighten} onChange={setStraighten} hint="Turns sideways pages upright and levels crooked scans.">
        Straighten pages
      </Checkbox>
    </ConvertTool>
  );
}
