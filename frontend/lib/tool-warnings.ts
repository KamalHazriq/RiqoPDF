import type { PdfFacts } from "./pdf-inspect";
import { getTool } from "./tools-catalog";

const COPIED_PAGES = "Fillable fields keep what's typed in them but can't be edited in the new file.";
const CONVERTED = "Fillable fields won't be fillable in the converted file.";

/** Only the tools that really lose form fields; the others were checked and keep them. */
const FORM_EFFECTS: Record<string, string> = {
  "merge-pdf": COPIED_PAGES,
  "split-pdf": COPIED_PAGES,
  "organize-pdf": "If you delete or repeat pages, fillable fields keep what's typed in them but can't be edited in the new file.",
  "pdf-to-pdfa": "Fillable fields become part of the page: what's typed stays visible but can't be edited.",
  "pdf-to-word": CONVERTED,
  "pdf-to-excel": CONVERTED,
  "pdf-to-powerpoint": CONVERTED,
  "pdf-to-jpg": CONVERTED,
  "pdf-to-html": CONVERTED,
  "pdf-to-markdown": CONVERTED,
};

/** Tools that redraw or rebuild text, where a substituted font becomes permanent. */
const REDRAWS_TEXT = new Set(["compress-pdf", "pdf-to-pdfa", "pdf-to-jpg", "pdf-to-word", "pdf-to-powerpoint", "pdf-to-html"]);

const OFFICE_FONTS =
  "Fonts that aren't installed on the server are swapped for the closest match, which can shift line breaks.";

const FROM_OFFICE = new Set(["word-to-pdf", "excel-to-pdf", "powerpoint-to-pdf"]);

function list(names: string[]): string {
  return names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ");
}

/** What this tool will change about these files that the user may not expect. */
export function toolWarnings(tool: string, facts: PdfFacts[]): string[] {
  if (FROM_OFFICE.has(tool)) return [OFFICE_FONTS];

  const warnings: string[] = [];
  if (tool !== "unlock-pdf" && facts.some((f) => f.encrypted)) {
    warnings.push(
      getTool(tool)?.local
        ? "This PDF is encrypted, so this tool can't open it. Use Unlock PDF first."
        : "This PDF is encrypted. If it needs a password to open, use Unlock PDF first.",
    );
  }
  if (facts.some((f) => f.signed)) {
    warnings.push(
      "This PDF is digitally signed. The new file won't carry a valid signature, because any change breaks it. Keep your original.",
    );
  }
  if (tool in FORM_EFFECTS && facts.some((f) => f.hasFormFields)) warnings.push(FORM_EFFECTS[tool]);

  const missing = [...new Set(facts.flatMap((f) => f.missingFonts))];
  if (REDRAWS_TEXT.has(tool) && missing.length) {
    warnings.push(`This PDF doesn't include the fonts it uses (${list(missing)}), so some text may look different.`);
  }
  return warnings;
}
