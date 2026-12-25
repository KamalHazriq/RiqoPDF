"use client";

import { useEffect, useRef, useState } from "react";
import { Checkbox, Choices } from "@/components/fields";
import { ToolPageShell } from "@/components/tool-page-shell";
import { Button } from "@/components/ui/button";
import { Uploader } from "@/components/uploader";
import { openWebPage, type WebPage } from "@/lib/web-page";

const LAYOUTS = [
  ["portrait", "Portrait"],
  ["landscape", "Landscape"],
] as const;

const HOW_TO = [
  ["On a computer", "Open the page and press Ctrl+P, or ⌘P on a Mac. Choose “Save as PDF” as the printer."],
  ["On Android", "Open the page in Chrome. In the menu, tap Share, then Print, and choose “Save as PDF”."],
  ["On iPhone and iPad", "Open the page in Safari and tap Share. Tap Options, choose PDF, then save it to Files."],
] as const;

/** iPads say they're Macs, but Macs don't have touch screens. */
const isIPhoneOrIPad = () => /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export default function HtmlToPdfPage() {
  const [files, setFiles] = useState<File[]>([]);
  const [layout, setLayout] = useState<"portrait" | "landscape">("portrait");
  const [allowInternet, setAllowInternet] = useState(false);
  const [page, setPage] = useState<WebPage | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const hasPage = files.some((file) => /\.html?$/i.test(file.name));

  useEffect(() => {
    if (!hasPage) return;
    let cancelled = false;
    openWebPage(files, { allowInternet, landscape: layout === "landscape" }).then((opened) => {
      if (!cancelled) setPage(opened);
    });
    return () => {
      cancelled = true;
    };
  }, [files, hasPage, allowInternet, layout]);

  function print() {
    if (isIPhoneOrIPad()) {
      // These would print this page instead of the one in the frame.
      window.open(URL.createObjectURL(new Blob([page!.html], { type: "text/html" })));
      return;
    }
    const before = document.title;
    document.title = page!.title; // Browsers suggest it as the name of the file.
    frame.current!.contentWindow!.print();
    document.title = before;
  }

  return (
    <ToolPageShell title="Web Page to PDF" description="Save a web page as a PDF with its own text, links, and pictures.">
      <div className="flex flex-col gap-10">
        <section>
          <h2 className="mb-3 font-medium">A page on the web</h2>
          <p className="mb-4 text-sm text-neutral-500 dark:text-neutral-400">
            Your browser does this best, because it sees the page the way you do, even when you&apos;re signed in. No site has to visit it for you.
          </p>
          <dl className="grid gap-4 text-sm sm:grid-cols-3">
            {HOW_TO.map(([device, steps]) => (
              <div key={device} className="rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
                <dt className="font-medium">{device}</dt>
                <dd className="mt-1 text-neutral-500 dark:text-neutral-400">{steps}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="flex flex-col gap-5">
          <div>
            <h2 className="mb-1 font-medium">An HTML file</h2>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">If pictures or styles were saved next to it, add those too.</p>
          </div>
          <Uploader
            accept=".html,.htm,.css,image/*,.woff,.woff2,.ttf"
            multiple
            files={files}
            onFilesChange={setFiles}
            label="Drag & drop an HTML file, or click to upload"
          />
          {files.length > 0 && !hasPage && (
            <p role="status" className="text-sm text-neutral-500 dark:text-neutral-400">
              Now add the HTML file itself.
            </p>
          )}
          {hasPage && page && (
            <>
              <Choices label="Direction" value={layout} options={LAYOUTS} onChange={setLayout} />
              {page.usesInternet && (
                <Checkbox
                  checked={allowInternet}
                  onChange={setAllowInternet}
                  hint="This page gets some of them from other sites, which can then see that you opened it."
                >
                  Load pictures and styles from the internet
                </Checkbox>
              )}
              <iframe
                ref={frame}
                title="Preview"
                // No scripts. The same origin lets this page call print().
                sandbox="allow-same-origin allow-modals"
                srcDoc={page.html}
                className="h-96 w-full rounded-xl border border-neutral-200 bg-white dark:border-neutral-800"
              />
              <Button size="lg" onClick={print}>
                Save as PDF
              </Button>
              <p className="text-center text-xs text-neutral-500 dark:text-neutral-400">
                Your browser&apos;s print window opens. Choose “Save as PDF” as the printer.
              </p>
            </>
          )}
        </section>
      </div>
    </ToolPageShell>
  );
}
