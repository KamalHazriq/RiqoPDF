import type { Language } from "./languages";

export interface TranslationLanguage {
  code: string;
  name: string;
  /** What franc calls it (ISO 639-3). */
  detected: string;
  /** How Tesseract knows it, for reading scans. */
  scan: Language;
}

/** There are models between English and each of these. Other pairs go through English. */
export const TRANSLATION_LANGUAGES: TranslationLanguage[] = [
  { code: "ar", name: "Arabic", detected: "arb", scan: "ara" },
  { code: "zh", name: "Chinese (Simplified)", detected: "cmn", scan: "chi_sim" },
  { code: "en", name: "English", detected: "eng", scan: "eng" },
  { code: "fr", name: "French", detected: "fra", scan: "fra" },
  { code: "de", name: "German", detected: "deu", scan: "deu" },
  { code: "hi", name: "Hindi", detected: "hin", scan: "hin" },
  { code: "id", name: "Indonesian", detected: "ind", scan: "ind" },
  { code: "ja", name: "Japanese", detected: "jpn", scan: "jpn" },
  { code: "ko", name: "Korean", detected: "kor", scan: "kor" },
  { code: "ms", name: "Malay", detected: "zlm", scan: "msa" },
  { code: "pt", name: "Portuguese", detected: "por", scan: "por" },
  { code: "es", name: "Spanish", detected: "spa", scan: "spa" },
  { code: "ta", name: "Tamil", detected: "tam", scan: "tam" },
  { code: "vi", name: "Vietnamese", detected: "vie", scan: "vie" },
];

export function languageNamed(code: string): TranslationLanguage | undefined {
  return TRANSLATION_LANGUAGES.find((language) => language.code === code);
}
