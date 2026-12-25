import { TRANSLATION_LANGUAGES } from "./translation-languages";

/** Words only one of the two uses. The languages are too alike for statistics to tell. */
const MALAY = /\b(kerana|bahawa|boleh|syarikat|pejabat|wang|ialah|daripada|sehingga|perniagaan|suku|telefon|awak)\b/gi;
const INDONESIAN = /\b(karena|bahwa|bisa|perusahaan|kantor|uang|yaitu|dari|hingga|bisnis|kuartal|telepon|Anda)\b/gi;

const MALAY_FAMILY = new Set(["zlm", "ind", "bjn", "min", "sun", "jav"]);

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

/** The code of the language most of the text is in, if it's one we can translate. */
export async function detectLanguage(text: string): Promise<string | undefined> {
  const { franc } = await import("franc");
  // With little to go on, it only guesses right among a few languages.
  const only = text.length < 300 ? TRANSLATION_LANGUAGES.map(({ detected }) => detected) : [];
  const found = franc(text, { minLength: 3, only });
  // What it takes for a close relative is usually Malay or Indonesian after all.
  const code = MALAY_FAMILY.has(found) ? "ms" : TRANSLATION_LANGUAGES.find(({ detected }) => detected === found)?.code;
  if (code === "ms") return count(text, INDONESIAN) > count(text, MALAY) ? "id" : "ms";
  return code;
}
