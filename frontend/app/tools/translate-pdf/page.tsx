"use client";

import { useState } from "react";
import { ConvertTool } from "@/components/convert-tool";
import { SelectField } from "@/components/fields";
import { AUTO } from "@/lib/translate";
import { languageNamed, TRANSLATION_LANGUAGES } from "@/lib/translation-languages";

const LANGUAGES = TRANSLATION_LANGUAGES.map(({ code, name }) => [code, name] as const);

/** "Page 3" or "pages 1, 4, and 7". */
function pageList(pages: string[]): string {
  return `${pages.length === 1 ? "page" : "pages"} ${new Intl.ListFormat("en").format(pages)}`;
}

function TranslationNotes({ response: { headers } }: { response: Response }) {
  const toCheck = headers.get("x-check-pages")?.split(",").filter(Boolean) ?? [];
  const sideways = Number(headers.get("x-sideways-lines"));
  return (
    <div className="flex max-w-md flex-col gap-2 text-center text-sm text-neutral-500 dark:text-neutral-400">
      <p>Translated from {languageNamed(headers.get("x-translated-from") ?? "")?.name} by a computer. Have a person check anything important.</p>
      {toCheck.length > 0 && <p>Some numbers came out differently on {pageList(toCheck)}. Compare them with the original.</p>}
      {sideways > 0 && <p>{sideways === 1 ? "One line" : `${sideways} lines`} of sideways text stayed as it was.</p>}
    </div>
  );
}

export default function TranslatePdfPage() {
  const [from, setFrom] = useState<string>(AUTO);
  const [to, setTo] = useState("");

  return (
    <ConvertTool
      tool="translate-pdf"
      title="Translate PDF"
      description="Get the same pages in another language, with the layout, tables, and pictures kept."
      runLabel="Translate PDF"
      fallbackFilename="translated.pdf"
      fields={{ from, to }}
      ready={to !== ""}
      renderResultInfo={(response) => <TranslationNotes response={response} />}
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <SelectField
          label="From"
          hint="For scanned pages, choose the language."
          value={from}
          options={[[AUTO, "Detect automatically"], ...LANGUAGES]}
          onChange={setFrom}
        />
        <SelectField label="To" value={to} options={[["", "Choose a language"], ...LANGUAGES]} onChange={setTo} />
      </div>
      <p className="text-xs text-neutral-500 dark:text-neutral-400">
        The translating happens on your device, so your text isn&apos;t sent anywhere. The first time you use a language, your browser downloads
        it: 15 to 40 MB, or two of those between languages other than English. It&apos;s the same translator Firefox has.
      </p>
    </ConvertTool>
  );
}
