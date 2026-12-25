import { INTERFACE_LANGUAGES, setTexts, type InterfaceLanguage } from "./translate";

const STORAGE_KEY = "language";

const isKnown = (code: string | null | undefined): code is InterfaceLanguage => !!code && Object.hasOwn(INTERFACE_LANGUAGES, code);

/** The one picked before, or else the first one the browser asks for that we have. */
export function preferredLanguage(): InterfaceLanguage {
  try {
    const picked = localStorage.getItem(STORAGE_KEY);
    if (isKnown(picked)) return picked;
  } catch {
    // Storage can be turned off.
  }
  return navigator.languages.map((code) => code.split("-")[0]).find(isKnown) ?? "en";
}

export function rememberLanguage(language: InterfaceLanguage) {
  try {
    localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // It then lasts until the page is closed.
  }
}

/** Get a language's texts. Nothing changes on the page until it's built again. */
export async function loadLanguage(language: InterfaceLanguage) {
  setTexts(language === "en" ? null : (await import(`./languages/${language}.json`)).default);
  document.documentElement.lang = language;
}

let ready: () => void;
/** Resolves once the page is there in the right language. */
export const languageIsSet = new Promise<void>((resolve) => (ready = resolve));
export const markLanguageSet = () => ready();
