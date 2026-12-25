"use client";

import { createContext, Fragment, useContext, useEffect, useState, type ReactNode } from "react";
import { Languages } from "lucide-react";
import { loadLanguage, markLanguageSet, preferredLanguage, rememberLanguage } from "@/lib/i18n/language";
import { INTERFACE_LANGUAGES, type InterfaceLanguage } from "@/lib/i18n/translate";

const LanguageContext = createContext<{ language: InterfaceLanguage; change: (language: InterfaceLanguage) => void }>({
  language: "en",
  change: () => {},
});

/** Shows everything in the visitor's language. The pages arrive in English, and
 *  a new `key` makes React build them again with the other texts. */
export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<InterfaceLanguage | null>(null);

  useEffect(() => {
    const preferred = preferredLanguage();
    // Without its texts, for example offline, English still works.
    loadLanguage(preferred).then(
      () => setLanguage(preferred),
      () => setLanguage("en"),
    );
  }, []);

  useEffect(() => {
    if (!language) return;
    document.documentElement.classList.remove("changing-language");
    markLanguageSet();
  }, [language]);

  function change(next: InterfaceLanguage) {
    rememberLanguage(next);
    loadLanguage(next).then(
      () => setLanguage(next),
      () => {},
    );
  }

  const shown = language ?? "en";
  return (
    <LanguageContext value={{ language: shown, change }}>
      <Fragment key={shown}>{children}</Fragment>
    </LanguageContext>
  );
}

export function LanguagePicker() {
  const { language, change } = useContext(LanguageContext);
  return (
    <label className="relative flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-neutral-500 transition-colors focus-within:ring-2 focus-within:ring-primary hover:text-primary-text dark:text-neutral-400">
      <Languages size={16} className="shrink-0" aria-hidden />
      <select
        aria-label="Language"
        value={language}
        onChange={(e) => change(e.target.value as InterfaceLanguage)}
        className="cursor-pointer bg-transparent focus-visible:outline-none dark:bg-neutral-950"
      >
        {Object.entries(INTERFACE_LANGUAGES).map(([code, name]) => (
          <option key={code} value={code} lang={code} translate="no">
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
