/** Languages the server can read off a scan. Keep in step with backend/app/languages.py. */
export const LANGUAGES = [
  ["eng", "English"],
  ["msa", "Malay"],
  ["chi_sim", "Chinese (Simplified)"],
  ["chi_tra", "Chinese (Traditional)"],
  ["jpn", "Japanese"],
  ["kor", "Korean"],
  ["tam", "Tamil"],
  ["ind", "Indonesian"],
  ["ara", "Arabic"],
  ["hin", "Hindi"],
  ["tha", "Thai"],
  ["vie", "Vietnamese"],
  ["fra", "French"],
  ["deu", "German"],
  ["spa", "Spanish"],
  ["por", "Portuguese"],
  ["ita", "Italian"],
] as const;

export type Language = (typeof LANGUAGES)[number][0];
export const MAX_LANGUAGES = 3;
