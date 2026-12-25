import type { Metadata } from "next";
import { OfflineSupport } from "@/components/offline-support";
import { LanguageProvider } from "@/components/language";
import { INTERFACE_LANGUAGES } from "@/lib/i18n/translate";
import "./globals.css";

export const metadata: Metadata = {
  title: "RiqoPDF",
  description: "A free, privacy-first PDF toolkit. Convert, edit, compress, organize, and secure PDFs — no account required.",
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("theme");var dark=t==="dark"||(t!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",dark);}catch(e){}})();`;

/** Hides the English page until its texts are there (see globals.css). lib/i18n/language.ts makes the same choice. */
const LANGUAGE_INIT_SCRIPT = `(function(){try{var known=${JSON.stringify(Object.keys(INTERFACE_LANGUAGES))};var l=localStorage.getItem("language")||navigator.languages.map(function(x){return x.split("-")[0]}).find(function(x){return known.includes(x)});if(l&&l!=="en")document.documentElement.classList.add("changing-language");}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <head>
        {/* Runs before paint so the manual theme choice (or system preference) applies with no flash. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT + LANGUAGE_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col bg-white text-neutral-900 dark:bg-neutral-950 dark:text-neutral-50">
        <LanguageProvider>{children}</LanguageProvider>
        <OfflineSupport />
      </body>
    </html>
  );
}
