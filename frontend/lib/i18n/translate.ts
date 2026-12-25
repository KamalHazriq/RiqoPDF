/**
 * The interface in other languages. The code only has English in it, and each
 * file in languages/ says what that is in one language. jsx-runtime.ts looks
 * up every text on its way to the page, so components don't have to.
 *
 * "{0}" stands for a part that varies, as in "Page {0}".
 */
export const INTERFACE_LANGUAGES = {
  en: "English",
  id: "Bahasa Indonesia",
  ms: "Bahasa Melayu",
  es: "Español",
  fr: "Français",
  zh: "中文（简体）",
} as const;

export type InterfaceLanguage = keyof typeof INTERFACE_LANGUAGES;

interface Pattern {
  matches: RegExp;
  /** Which "{0}" each part in brackets is. */
  parts: string[];
  translation: string;
}

const MAX_REMEMBERED = 1000;
/** A file called "Page 5.pdf" keeps its name in "Download Page 5.pdf". */
const FILE_NAME = /\.[a-z]\w{1,4}$/i;

let texts: Map<string, string> | null = null;
let patterns: Pattern[] = [];
const remembered = new Map<string, string>();

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Start using a language's texts, or go back to English. */
export function setTexts(dictionary: Record<string, string> | null) {
  remembered.clear();
  texts = dictionary && new Map(Object.entries(dictionary));
  patterns = Object.entries(dictionary ?? {})
    .filter(([english]) => /\{\d\}/.test(english))
    // The ones that say the most come first: "Page {0} of {1}" before "Page {0}".
    .sort(([a], [b]) => b.replace(/\{\d\}/g, "").length - a.replace(/\{\d\}/g, "").length)
    .map(([english, translation]) => ({
      matches: new RegExp(`^${english.split(/\{\d\}/).map(escaped).join("([^]+?)")}$`),
      parts: english.match(/\{\d\}/g)!,
      translation,
    }));
}

export const isTranslating = () => texts !== null;

/** What an English text is in the current language. Without a translation it stays English. */
export function translate(text: string): string {
  if (!texts || !/[a-z]/i.test(text)) return text;
  const known = remembered.get(text);
  if (known !== undefined) return known;
  const [, before, words, after] = /^(\s*)([^]*?)(\s*)$/.exec(text)!;
  const key = words.replace(/\s+/g, " ");
  const result = before + (texts.get(key) ?? fromPattern(key) ?? words) + after;
  if (remembered.size >= MAX_REMEMBERED) remembered.clear();
  remembered.set(text, result);
  return result;
}

function fromPattern(text: string): string | undefined {
  for (const { matches, parts, translation } of patterns) {
    const found = matches.exec(text);
    if (!found) continue;
    return translation.replace(/\{\d\}/g, (part) => {
      const varying = found[parts.indexOf(part) + 1] ?? "";
      return FILE_NAME.test(varying) ? varying : translate(varying);
    });
  }
}
