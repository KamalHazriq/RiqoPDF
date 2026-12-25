"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { ChevronDown, ChevronUp, Download } from "lucide-react";
import { Choices } from "@/components/fields";
import { PageNavigation, PageStage, PreviewStatus } from "@/components/page-stage";
import { ToolPageShell } from "@/components/tool-page-shell";
import { Uploader } from "@/components/uploader";
import { Button } from "@/components/ui/button";
import { downloadBlob } from "@/lib/api";
import { changeReport, compareWords, describeChange, overlayPages, readWords, type Change, type Word } from "@/lib/compare";
import { usePdfPreview } from "@/lib/use-pdf-preview";
import { cn } from "@/lib/utils";

interface Comparison {
  before: PDFDocumentProxy;
  after: PDFDocumentProxy;
  /** Null when the documents are too different to line up. */
  changes: Change[] | null;
  /** Which sides have no text to compare. */
  scans: string[];
}

export default function ComparePdfPage() {
  const [beforeFiles, setBeforeFiles] = useState<File[]>([]);
  const [afterFiles, setAfterFiles] = useState<File[]>([]);
  const before = usePdfPreview(beforeFiles[0]);
  const after = usePdfPreview(afterFiles[0]);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<"text" | "overlay">("text");

  useEffect(() => {
    if (!before.doc || !after.doc) return;
    const [a, b] = [before.doc, after.doc];
    let cancelled = false;
    (async () => {
      const [words, newWords] = await Promise.all([readWords(a), readWords(b)]);
      if (cancelled) return;
      const scans = [!words.length && "original", !newWords.length && "new version"].filter((side) => side !== false);
      setFailed(false);
      setComparison({ before: a, after: b, changes: compareWords(words, newWords), scans });
      if (scans.length) setView("overlay");
    })().catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [before.doc, after.doc]);

  const current = comparison && comparison.before === before.doc && comparison.after === after.doc ? comparison : null;

  return (
    <ToolPageShell wide title="Compare PDF" description="See what changed between two versions of a document. Both files stay on your device.">
      <div className="grid gap-6 sm:grid-cols-2">
        <section aria-label="Original">
          <h2 className="mb-2 text-sm font-medium">Original</h2>
          <Uploader accept="application/pdf" files={beforeFiles} onFilesChange={setBeforeFiles} label="Add the original PDF" />
          <PreviewStatus opening={before.opening} error={before.error} />
        </section>
        <section aria-label="New version">
          <h2 className="mb-2 text-sm font-medium">New version</h2>
          <Uploader accept="application/pdf" files={afterFiles} onFilesChange={setAfterFiles} label="Add the new version" />
          <PreviewStatus opening={after.opening} error={after.error} />
        </section>
      </div>

      <div role="status">
        {before.doc && after.doc && !current && !failed && <p className="mt-6 text-sm text-neutral-500 dark:text-neutral-400">Comparing…</p>}
        {failed && <p className="mt-6 text-sm text-red-700 dark:text-red-300">Couldn&apos;t read the text in one of these PDFs. Try Repair PDF first.</p>}
      </div>

      {current && (
        <div className="mt-8 flex flex-col gap-6">
          <Choices
            label="View"
            hideLabel
            value={view}
            onChange={setView}
            options={[
              ["text", "Changes in the text"],
              ["overlay", "Pages on top of each other"],
            ]}
          />
          {view === "overlay" ? (
            <Overlay before={current.before} after={current.after} />
          ) : current.scans.length ? (
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              The {current.scans.join(" and the ")} {current.scans.length > 1 ? "have" : "has"} no text to compare, probably because it&apos;s a scan. Run OCR PDF first, or compare how the pages look.
            </p>
          ) : current.changes === null ? (
            <p className="text-sm text-neutral-500 dark:text-neutral-400">These documents have too little in common to compare word by word.</p>
          ) : (
            <TextChanges
              key={`${beforeFiles[0].name}/${afterFiles[0].name}`}
              before={current.before}
              after={current.after}
              changes={current.changes}
              names={[beforeFiles[0].name, afterFiles[0].name]}
            />
          )}
        </div>
      )}
    </ToolPageShell>
  );
}

function TextChanges({ before, after, changes, names }: { before: PDFDocumentProxy; after: PDFDocumentProxy; changes: Change[]; names: [string, string] }) {
  const [active, setActive] = useState(0);
  const [beforePage, setBeforePage] = useState(changes[0]?.beforePage ?? 0);
  const [afterPage, setAfterPage] = useState(changes[0]?.afterPage ?? 0);
  const list = useRef<HTMLOListElement>(null);

  function show(index: number) {
    setActive(index);
    setBeforePage(changes[index].beforePage);
    setAfterPage(changes[index].afterPage);
    list.current?.children[index]?.scrollIntoView({ block: "nearest" });
  }

  if (!changes.length) {
    return (
      <p className="text-sm">
        <strong className="font-medium">The text is the same.</strong>{" "}
        <span className="text-neutral-500 dark:text-neutral-400">Pictures or layout could still differ. Look at the pages on top of each other to check.</span>
      </p>
    );
  }

  return (
    <>
      <section aria-label="Changes" className="rounded-xl border border-neutral-200 dark:border-neutral-800">
        <div className="flex flex-wrap items-center gap-2 border-b border-neutral-200 px-4 py-2 dark:border-neutral-800">
          <p role="status" className="mr-auto text-sm font-medium">
            {changes.length} {changes.length === 1 ? "change" : "changes"}
          </p>
          <Button variant="ghost" size="sm" aria-label="Previous change" disabled={active === 0} onClick={() => show(active - 1)}>
            <ChevronUp size={16} />
          </Button>
          <Button variant="ghost" size="sm" aria-label="Next change" disabled={active === changes.length - 1} onClick={() => show(active + 1)}>
            <ChevronDown size={16} />
          </Button>
          <Button variant="outline" size="sm" onClick={() => downloadBlob(new Blob([changeReport(...names, changes)], { type: "text/plain" }), "changes.txt")}>
            <Download size={14} />
            Save list
          </Button>
        </div>
        <ol ref={list} className="relative max-h-60 overflow-y-auto p-1">
          {changes.map((change, i) => {
            const { before: old, after: now, label } = describeChange(change);
            return (
              <li key={i}>
                <button
                  type="button"
                  aria-current={i === active}
                  onClick={() => show(i)}
                  className="flex w-full items-baseline gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary aria-[current=true]:bg-primary-tint dark:hover:bg-neutral-900"
                >
                  <span className="w-16 shrink-0 text-xs text-neutral-600 dark:text-neutral-400">{label}</span>
                  <span className="line-clamp-2 min-w-0 flex-1 break-words">
                    {old && <del translate="no" className="text-red-700 dark:text-red-300">{old}</del>}
                    {old && now && " "}
                    {now && <ins translate="no" className="text-primary-text">{now}</ins>}
                  </span>
                  <span className="shrink-0 text-xs text-neutral-600 dark:text-neutral-400">p. {(now ? change.afterPage : change.beforePage) + 1}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <PageStage doc={before} page={beforePage} onPageChange={setBeforePage} label="Original">
          {() => <Highlights side="before" changes={changes} active={active} page={beforePage} />}
        </PageStage>
        <PageStage doc={after} page={afterPage} onPageChange={setAfterPage} label="New version">
          {() => <Highlights side="after" changes={changes} active={active} page={afterPage} />}
        </PageStage>
      </div>
    </>
  );
}

function Highlights({ side, changes, active, page }: { side: "before" | "after"; changes: Change[]; active: number; page: number }) {
  return changes.flatMap((change, i) =>
    change[side]
      .filter((word: Word) => word.page === page)
      .map((word: Word, j) => (
        <span
          key={`${i}-${j}`}
          className={cn(
            "pointer-events-none absolute rounded-[1px] mix-blend-multiply",
            side === "before" ? "bg-red-300" : "bg-blue-300",
            i === active && "outline-2 outline-offset-1",
            i === active && (side === "before" ? "outline-red-600" : "outline-blue-700"),
          )}
          style={{ left: `${word.xPct}%`, top: `${word.yPct}%`, width: `${word.wPct}%`, height: `${word.hPct}%` }}
        />
      )),
  );
}

function Overlay({ before, after }: { before: PDFDocumentProxy; after: PDFDocumentProxy }) {
  const [page, setPage] = useState(0);
  const [picture, setPicture] = useState<{ page: number; url: string } | null>(null);
  const count = Math.max(before.numPages, after.numPages);

  useEffect(() => {
    let cancelled = false;
    overlayPages(before, after, page, 1400).then(
      (url) => !cancelled && setPicture({ page, url }),
      () => {}, // A page that can't be drawn stays blank.
    );
    return () => {
      cancelled = true;
    };
  }, [before, after, page]);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-neutral-500 dark:text-neutral-400">
        <span className="font-medium text-red-700 dark:text-red-300">Red</span> is only in the original.{" "}
        <span className="font-medium text-primary-text">Blue</span> is only in the new version. Everything else is the same.
      </p>
      <div className="overflow-hidden rounded-lg border border-neutral-200 bg-white dark:border-neutral-800">
        {picture?.page === page ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={picture.url} alt={`Page ${page + 1} of both versions on top of each other`} className="w-full" />
        ) : (
          <div className="aspect-[210/297] animate-pulse bg-neutral-100 motion-reduce:animate-none" />
        )}
      </div>
      {count > 1 && <PageNavigation page={page} count={count} onChange={setPage} />}
    </div>
  );
}
