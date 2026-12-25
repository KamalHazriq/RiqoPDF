"use client"; // So its texts are in the visitor's language.

const SOURCE_CODE = "https://github.com/KamalHazriq/RiqoPDF";

/** On every page: the AGPL gives everyone who uses the site a right to its source code. */
export function SiteFooter() {
  return (
    <footer className="flex flex-col items-center gap-2 border-t border-neutral-200 px-6 py-8 text-center text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
      <p>RiqoPDF — a free, privacy-first PDF toolkit.</p>
      {/* A new tab, so files that are open here aren't lost. */}
      <a
        href={SOURCE_CODE}
        target="_blank"
        rel="noopener"
        className="rounded-md underline underline-offset-2 transition-colors hover:text-primary-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        Source code (AGPL license)
      </a>
    </footer>
  );
}
